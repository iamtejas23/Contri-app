import { describeSyncError, isConnectionError, isTransientSyncError } from './syncErrors.js'

export const OUTBOX_STATUS = Object.freeze({
  PENDING: 'pending',
  SYNCING: 'syncing',
  SYNCED: 'synced',
  FAILED: 'failed',
})

export const SYNCED_VISIBLE_MS = 10 * 60 * 1000
const CONFIRM_GRACE_MS = 15 * 1000
const ATTEMPT_TIMEOUT_MS = 30 * 1000
const MAX_SERVER_ERROR_ATTEMPTS = 8
const BACKOFF_BASE_MS = 2000
const BACKOFF_MAX_MS = 5 * 60 * 1000

export const syncBackoffMs = (attempts, random = Math.random) => {
  const ceiling = Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * (2 ** Math.max(0, attempts - 1)))
  return Math.round(ceiling * (0.75 + random() * 0.25))
}

const EMPTY = Object.freeze([])

/**
 * Durable queue of new expenses, one per signed-in account.
 *
 * Every entry owns a stable operation ID that is also its expense document ID.
 * `sync(entry)` must be idempotent for that ID, so an attempt whose answer was
 * lost can always be repeated without creating a second expense.
 *
 * "Syncing" lives only in memory. If the app dies mid-attempt the stored entry
 * is still pending and is simply tried again.
 */
export const createExpenseOutbox = ({
  storage,
  sync,
  createId,
  getSessionUid,
  isOnline = () => globalThis.navigator?.onLine !== false,
  withLock = (run) => run(),
  notifyPeers = () => {},
  onSynced = () => {},
  now = Date.now,
  setTimer = (run, delay) => setTimeout(run, delay),
  clearTimer = (timer) => clearTimeout(timer),
  random = Math.random,
  attemptTimeoutMs = ATTEMPT_TIMEOUT_MS,
}) => {
  const listeners = new Set()
  const syncing = new Set()
  let entries = new Map()
  let uid = null
  let snapshot = EMPTY
  let loading = Promise.resolve()
  let draining = null
  let drainAgain = false
  let pausedUntil = 0
  let retryTimer = null
  let cleanupTimer = null

  const emit = () => {
    snapshot = [...entries.values()]
      .sort((first, second) => second.queuedAt - first.queuedAt || first.opId.localeCompare(second.opId))
      .map((entry) => (syncing.has(entry.opId) ? { ...entry, status: OUTBOX_STATUS.SYNCING } : entry))
    listeners.forEach((listener) => listener())
  }

  // A failed status write is safe to ignore: the stored entry stays pending and
  // the idempotent sync settles it again after a restart.
  const persist = async (entry) => {
    if (entry.uid === uid && entries.has(entry.opId)) entries.set(entry.opId, entry)
    try {
      await storage.put(entry)
      notifyPeers()
    } catch { /* retried on the next attempt */ }
  }

  const tidySynced = () => {
    clearTimer(cleanupTimer)
    cleanupTimer = null
    const time = now()
    let nextCheck = Infinity
    for (const entry of entries.values()) {
      if (entry.status !== OUTBOX_STATUS.SYNCED) continue
      const age = time - entry.syncedAt
      if (age >= SYNCED_VISIBLE_MS) {
        entries.delete(entry.opId)
        storage.remove(entry.opId).catch(() => {})
        continue
      }
      if (!entry.confirmed && age >= CONFIRM_GRACE_MS) void persist({ ...entry, confirmed: true })
      nextCheck = Math.min(nextCheck, (!entry.confirmed && age < CONFIRM_GRACE_MS ? CONFIRM_GRACE_MS : SYNCED_VISIBLE_MS) - age)
    }
    if (Number.isFinite(nextCheck)) cleanupTimer = setTimer(() => { tidySynced(); emit() }, nextCheck)
  }

  const load = async () => {
    const owner = uid
    if (!owner) return
    let stored
    try {
      stored = await storage.list(owner)
    } catch {
      return // Nothing readable: keep whatever is already in memory.
    }
    if (owner !== uid) return
    // Entries this device could not store exist only here. Losing them would lose the expense.
    const unstored = [...entries.values()].filter((entry) => !entry.durable)
    entries = new Map([...stored, ...unstored].map((entry) => [entry.opId, entry]))
    tidySynced()
    emit()
  }

  const scheduleRetry = () => {
    clearTimer(retryTimer)
    retryTimer = null
    const due = [...entries.values()]
      .filter((entry) => entry.status === OUTBOX_STATUS.PENDING)
      .map((entry) => Math.max(entry.nextAttemptAt, pausedUntil))
    if (!due.length || !isOnline()) return
    retryTimer = setTimer(() => { void drain() }, Math.max(0, Math.min(...due) - now()))
  }

  const runAttempt = (entry) => {
    let timer
    const timeout = new Promise((_resolve, reject) => {
      timer = setTimer(() => reject(Object.assign(new Error('Sync timed out.'), { code: 'sync-timeout' })), attemptTimeoutMs)
    })
    return Promise.race([Promise.resolve().then(() => sync(entry)), timeout]).finally(() => clearTimer(timer))
  }

  const attempt = async (entry) => {
    syncing.add(entry.opId)
    emit()
    let next
    let reachedServer = true
    try {
      const result = await runAttempt(entry)
      if (result?.outcome === 'duplicate' && entry.revision > 0) {
        next = {
          ...entry,
          status: OUTBOX_STATUS.FAILED,
          error: {
            code: 'original-already-saved',
            message: 'The first version of this expense had already reached the trip, so this edited copy was not added.',
          },
        }
      } else {
        next = {
          ...entry,
          status: OUTBOX_STATUS.SYNCED,
          syncedAt: now(),
          // Already removed by an admin: there is nothing left to show.
          confirmed: result?.expenseExists === false,
          error: null,
        }
        onSynced(next, result)
      }
    } catch (cause) {
      // Signing out or switching account mid-request makes the server refuse a
      // perfectly good expense. Keep it for its owner.
      const error = getSessionUid() === entry.uid
        ? cause
        : Object.assign(new Error('Session changed.'), { code: 'session-changed' })
      const offline = isConnectionError(error)
      reachedServer = !offline
      const attempts = entry.attempts + 1
      const keepTrying = offline || (isTransientSyncError(error) && attempts < MAX_SERVER_ERROR_ATTEMPTS)
      next = {
        ...entry,
        attempts,
        error: describeSyncError(error),
        status: keepTrying ? OUTBOX_STATUS.PENDING : OUTBOX_STATUS.FAILED,
        nextAttemptAt: keepTrying ? now() + syncBackoffMs(attempts, random) : 0,
      }
      if (offline) pausedUntil = next.nextAttemptAt
    }
    await persist(next)
    syncing.delete(entry.opId)
    tidySynced()
    emit()
    return reachedServer
  }

  const drainOnce = () => withLock(async () => {
    const owner = uid
    const tried = new Set()
    while (owner && owner === uid && getSessionUid() === owner && isOnline() && now() >= pausedUntil) {
      const due = [...entries.values()]
        .filter((entry) => entry.status === OUTBOX_STATUS.PENDING && entry.nextAttemptAt <= now() && !tried.has(entry.opId))
        .sort((first, second) => first.queuedAt - second.queuedAt)[0]
      if (!due) return
      tried.add(due.opId)
      // Another tab may have finished or discarded it while we waited.
      const stored = due.durable ? await storage.get(due.opId).catch(() => due) : due
      if (!entries.has(due.opId)) continue
      if (!stored) {
        entries.delete(due.opId)
        emit()
        continue
      }
      if (stored.status !== OUTBOX_STATUS.PENDING) {
        entries.set(stored.opId, stored)
        tidySynced()
        emit()
        continue
      }
      // Another tab may have corrected the expense since this one loaded it.
      if (!(await attempt(stored.revision === due.revision ? due : stored))) return
    }
  })

  const drain = () => {
    if (draining) {
      drainAgain = true
      return draining
    }
    draining = (async () => {
      await loading
      do {
        drainAgain = false
        await drainOnce()
      } while (drainAgain)
    })().finally(() => {
      draining = null
      scheduleRetry()
    })
    return draining
  }

  /** Connectivity returned, or the user asked: ignore any remaining backoff. */
  const syncNow = () => {
    pausedUntil = 0
    for (const entry of entries.values()) {
      if (entry.status === OUTBOX_STATUS.PENDING && entry.nextAttemptAt) entries.set(entry.opId, { ...entry, nextAttemptAt: 0 })
    }
    return drain()
  }

  const requireIdle = (opId) => {
    const entry = entries.get(opId)
    if (!entry) throw new Error('This expense is no longer waiting to sync.')
    if (syncing.has(opId)) throw new Error('This expense is syncing right now. Try again in a moment.')
    return entry
  }

  return {
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
    getSnapshot: () => snapshot,

    setUser(nextUid) {
      if ((nextUid || null) === uid) return loading
      uid = nextUid || null
      entries = new Map()
      pausedUntil = 0
      clearTimer(retryTimer)
      clearTimer(cleanupTimer)
      emit()
      loading = load()
      void loading.then(drain)
      return loading
    },

    /** Another tab changed the stored queue. */
    async refresh() {
      await load()
      scheduleRetry()
    },

    /** Resolves once the expense is safely queued. Check `durable` for whether it survives a restart. */
    async enqueue({ tripId, tripName, currency, values, actor }) {
      await loading
      if (!actor?.uid || actor.uid !== uid) throw new Error('Sign in again before adding an expense.')
      const entry = {
        opId: createId(),
        uid,
        tripId,
        tripName: tripName || '',
        currency,
        values,
        actor,
        queuedAt: now(),
        status: OUTBOX_STATUS.PENDING,
        attempts: 0,
        nextAttemptAt: 0,
        revision: 0,
        error: null,
        syncedAt: 0,
        confirmed: false,
        durable: true,
      }
      try {
        await storage.put(entry)
      } catch (error) {
        // Some browsers block device storage. With a connection the expense can
        // still go straight to the server; without one it would simply be lost.
        if (!isOnline()) throw new Error('This device could not store the expense, so it was not saved. Free some space or restart Contri, then try again.', { cause: error })
        entry.durable = false
      }
      entries.set(entry.opId, entry)
      emit()
      notifyPeers()
      void drain()
      return entry
    },

    /** Waits briefly for a first answer; a still-pending entry keeps syncing on its own. */
    waitForResult(opId, timeoutMs) {
      const current = () => entries.get(opId)
      const settled = (entry) => !entry || entry.status !== OUTBOX_STATUS.PENDING || entry.attempts > 0
      if (settled(current()) || !isOnline()) return Promise.resolve(current())
      return new Promise((resolve) => {
        const finish = () => {
          clearTimer(timer)
          listeners.delete(check)
          resolve(current())
        }
        const check = () => { if (!syncing.has(opId) && settled(current())) finish() }
        const timer = setTimer(finish, timeoutMs)
        listeners.add(check)
      })
    },

    syncNow,

    async retry(opId) {
      const entry = requireIdle(opId)
      if (entry.status === OUTBOX_STATUS.SYNCED) return
      await persist({ ...entry, status: OUTBOX_STATUS.PENDING, attempts: 0, nextAttemptAt: 0, error: null })
      emit()
      await syncNow()
    },

    /** Only a definite rejection can be edited: an unanswered attempt may already be saved. */
    async revise(opId, values) {
      const entry = requireIdle(opId)
      if (entry.status !== OUTBOX_STATUS.FAILED) throw new Error('Only an expense that failed to sync can be edited here.')
      const next = {
        ...entry, values, revision: entry.revision + 1, status: OUTBOX_STATUS.PENDING, attempts: 0, nextAttemptAt: 0, error: null,
      }
      await storage.put(next)
      entries.set(opId, next)
      emit()
      notifyPeers()
      void syncNow()
      return next
    },

    async discard(opId) {
      if (!entries.has(opId)) return
      requireIdle(opId)
      await storage.remove(opId)
      entries.delete(opId)
      emit()
      notifyPeers()
    },

    /** The live trip listener now contains these expenses. */
    confirm(expenseIds) {
      let changed = false
      for (const id of expenseIds) {
        const entry = entries.get(id)
        if (entry?.status !== OUTBOX_STATUS.SYNCED || entry.confirmed) continue
        void persist({ ...entry, confirmed: true })
        changed = true
      }
      if (changed) emit()
    },

    async clearUser(ownerUid) {
      const stored = await storage.list(ownerUid).catch(() => [])
      await Promise.all(stored.map((entry) => storage.remove(entry.opId).catch(() => {})))
      if (ownerUid === uid) {
        entries = new Map()
        emit()
      }
    },
  }
}
