import { syncBackoffMs } from './expenseOutbox.js'
import { isConnectionError, isTransientSyncError, SyncConflictError } from './syncErrors.js'

export const UNDO_WINDOW_MS = 5000
const MAX_SERVER_ERROR_ATTEMPTS = 8
const RECHECK_MS = 3000

export const DELETION_PHASE = Object.freeze({
  WINDOW: 'window', // Undo is on offer. Nothing has been sent.
  CONFIRMING: 'confirming', // The window is over; that fact is being stored.
  WAITING: 'waiting', // Confirmed, not deleted yet: no connection or a retry is due.
  SENDING: 'sending',
  DONE: 'done', // Deleted. Kept in memory so a late list update cannot flash the row back.
})

const EMPTY = Object.freeze([])
const noop = () => {}

export const deletionKey = ({ uid, tripId, expenseId }) => [uid, tripId, expenseId].join('/')

/**
 * Deletions that can be undone for five seconds.
 *
 * The server is not told anything until a request is confirmed, and only one
 * thing confirms it: a running app that counted the whole window without Undo.
 * The stored record says which side of that line a request is on:
 *
 *   "window"    - interrupted requests get a new, full window with Undo.
 *   "confirmed" - safe to send, and to send again: `commit` must be idempotent.
 *
 * Time is measured with a monotonic clock and never stored, so neither a killed
 * app nor a changed device clock can shorten a window. Losing the timer or the
 * record always leaves the expense in place.
 *
 * `acquire(key)` gives one tab sole charge of a request. It resolves to a release
 * function, or null when another tab has it.
 */
export const createExpenseDeletions = ({
  storage,
  commit,
  createId,
  getSessionUid,
  isOnline = () => globalThis.navigator?.onLine !== false,
  isVisible = () => globalThis.document?.visibilityState !== 'hidden',
  acquire = async () => noop,
  notifyPeers = noop,
  onOutcome = noop,
  monotonicNow = () => performance.now(),
  setTimer = (run, delay) => setTimeout(run, delay),
  clearTimer = (timer) => clearTimeout(timer),
  random = Math.random,
  windowMs = UNDO_WINDOW_MS,
}) => {
  const listeners = new Set()
  const items = new Map()
  // Undone requests whose stored record could not be removed yet.
  const undone = new Set()
  let uid = null
  let snapshot = EMPTY
  let recovering = null
  let recoverAgain = false
  let recheckTimer = null

  const emit = () => {
    snapshot = [...items.values()].map(({ record, phase, startedAt, resumed, attempts, unsure }) => ({
      key: record.opId,
      tripId: record.tripId,
      expenseId: record.expenseId,
      title: record.title,
      amount: record.amount,
      currency: record.currency,
      phase,
      startedAt,
      resumed,
      attempts,
      unsure,
    }))
    listeners.forEach((listener) => listener())
  }

  const isCurrent = (item) => items.get(item.record.opId) === item
  const setPhase = (item, phase) => { item.phase = phase; emit() }

  const drop = (item) => {
    clearTimer(item.timer)
    if (isCurrent(item)) items.delete(item.record.opId)
    emit()
  }

  const release = (item) => {
    item.release?.()
    item.release = null
  }

  /** Removes the stored record, then lets other tabs near it. */
  const forget = async (item) => {
    try {
      await storage.remove(item.record.opId)
      undone.delete(item.record.activityId)
    } finally {
      release(item)
      notifyPeers()
    }
  }

  const send = async (item) => {
    if (!isCurrent(item) || item.phase !== DELETION_PHASE.WAITING) return
    if (!isOnline() || getSessionUid() !== item.record.uid) return
    clearTimer(item.timer)
    setPhase(item, DELETION_PHASE.SENDING)

    let result
    let failure
    try {
      result = await commit(item.record)
    } catch (error) {
      failure = error
    }

    if (!failure) {
      if (isCurrent(item)) setPhase(item, DELETION_PHASE.DONE)
      await forget(item).catch(noop)
      onOutcome({ type: result?.outcome === 'deleted' ? 'deleted' : 'gone', record: item.record })
      return
    }
    // Without a definite answer the expense may be gone already. Only a later
    // answer about the expense itself settles that.
    if (isTransientSyncError(failure) && !(failure instanceof SyncConflictError)) item.unsure = true
    // Signed out or switched account mid-request: the record stays for its owner.
    if (!isCurrent(item) || getSessionUid() !== item.record.uid) {
      if (isCurrent(item)) setPhase(item, DELETION_PHASE.WAITING)
      else release(item)
      return
    }

    const attempts = item.attempts + 1
    item.attempts = attempts
    const keepTrying = isConnectionError(failure)
      || (failure instanceof SyncConflictError && failure.transient)
      || (isTransientSyncError(failure) && attempts < MAX_SERVER_ERROR_ATTEMPTS)
    if (keepTrying) {
      setPhase(item, DELETION_PHASE.WAITING)
      item.timer = setTimer(() => { void send(item) }, syncBackoffMs(attempts, random))
      return
    }
    // Give the expense back only once the request can no longer be repeated.
    try {
      await forget(item)
    } catch {
      undone.add(item.record.activityId)
    }
    drop(item)
    if (item.unsure && failure?.code !== 'changed') {
      onOutcome({ type: 'unconfirmed', record: item.record })
      return
    }
    onOutcome({
      type: 'kept',
      record: item.record,
      message: failure instanceof SyncConflictError
        ? failure.message
        : failure?.code === 'permission-denied'
          ? 'It was not deleted, because the trip refused it. Your access may have changed.'
          : 'The server could not delete it. Try again later.',
    })
  }

  const finishWindow = async (item) => {
    if (!isCurrent(item) || item.phase !== DELETION_PHASE.WINDOW) return
    const left = item.startedAt + windowMs - monotonicNow()
    if (left > 0) {
      item.timer = setTimer(() => { void finishWindow(item) }, left)
      return
    }
    // From here Undo is refused. This line and undo() run without interruption,
    // so exactly one of them wins.
    setPhase(item, DELETION_PHASE.CONFIRMING)
    const stored = await item.stored
    if (!isCurrent(item)) return
    if (stored) {
      try {
        const confirmed = await storage.update(item.record.opId, (current) => (
          current?.activityId === item.record.activityId ? { ...current, state: 'confirmed' } : null
        ))
        if (!confirmed) { // Undone or replaced from another tab.
          release(item)
          drop(item)
          return
        }
      } catch { /* The window did run in full. Worst case, a restart offers Undo again. */ }
    }
    if (!isCurrent(item)) return
    setPhase(item, DELETION_PHASE.WAITING)
    await send(item)
  }

  const openWindow = (item) => {
    item.startedAt = monotonicNow()
    item.timer = setTimer(() => { void finishWindow(item) }, windowMs)
  }

  const createItem = (record, extra) => ({
    record, phase: DELETION_PHASE.WINDOW, startedAt: 0, timer: null, release: null, attempts: 0, resumed: false, unsure: false, stored: Promise.resolve(true), ...extra,
  })

  /** Picks up requests left by a closed app or tab. Never shortens a window. */
  const recoverOnce = async () => {
    const owner = uid
    if (!owner) return
    const records = await storage.list(owner).catch(() => [])
    let busy = false
    for (const { opId } of records) {
      if (owner !== uid) return
      if (items.has(opId)) continue
      const free = await acquire(opId)
      if (!free) { busy = true; continue }
      const record = await storage.get(opId).catch(() => null)
      const usable = record && owner === uid && !items.has(opId)
      if (usable && undone.has(record.activityId)) {
        await storage.remove(opId).then(() => undone.delete(record.activityId), noop)
        free()
        continue
      }
      // Undo has to be seen: wait for the app to be on screen before counting.
      if (!usable || (record.state !== 'confirmed' && !isVisible())) { free(); continue }
      const item = createItem(record, {
        release: free,
        resumed: true,
        // A confirmed request may have been sent just before the app was closed.
        unsure: record.state === 'confirmed',
      })
      items.set(opId, item)
      if (record.state === 'confirmed') {
        item.phase = DELETION_PHASE.WAITING
        emit()
        void send(item)
      } else {
        openWindow(item)
        emit()
      }
    }
    clearTimer(recheckTimer)
    if (busy) recheckTimer = setTimer(() => { void recover() }, RECHECK_MS)
  }

  const recover = () => {
    if (recovering) {
      recoverAgain = true
      return recovering
    }
    recovering = (async () => {
      do {
        recoverAgain = false
        await recoverOnce()
      } while (recoverAgain)
    })().finally(() => { recovering = null })
    return recovering
  }

  return {
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
    getSnapshot: () => snapshot,

    setUser(nextUid) {
      if ((nextUid || null) === uid) return recovering || Promise.resolve()
      for (const item of items.values()) {
        clearTimer(item.timer)
        // A request already on its way keeps its claim until the answer arrives.
        if (item.phase !== DELETION_PHASE.SENDING) void item.stored.finally(() => release(item))
      }
      items.clear()
      clearTimer(recheckTimer)
      uid = nextUid || null
      emit()
      return recover()
    },

    /**
     * Starts the undo window. Repeating it for the same expense changes nothing.
     * Resolves to { started, durable } once the request is stored.
     */
    async request({ tripId, expenseId, title, amount, currency, fingerprint, actor }) {
      if (!actor?.uid || actor.uid !== uid) throw new Error('Sign in again before deleting an expense.')
      const opId = deletionKey({ uid, tripId, expenseId })
      if (items.has(opId)) return { started: false, durable: true }
      if (!isOnline()) {
        throw Object.assign(new Error('You’re offline. Deleting an expense needs a connection.'), { code: 'offline' })
      }
      const record = {
        opId, uid, tripId, expenseId, title, amount, currency, fingerprint, actor, activityId: createId(), state: 'window',
      }
      const item = createItem(record)
      items.set(opId, item)
      openWindow(item)
      let elsewhere = false
      item.stored = (async () => {
        const free = await acquire(opId)
        if (!free) { elsewhere = true; return false }
        item.release = free
        try {
          await storage.put(record)
          return true
        } catch {
          // Storage is blocked. The window still works; closing the app cancels.
          return false
        }
      })()
      emit()
      const durable = await item.stored
      if (elsewhere) {
        drop(item)
        return { started: false, durable: true }
      }
      if (durable) notifyPeers()
      return { started: true, durable }
    },

    /** Cancels during the window. Returns false once it is over. */
    undo(key) {
      const item = items.get(key)
      if (item?.phase !== DELETION_PHASE.WINDOW) return false
      undone.add(item.record.activityId)
      drop(item)
      // Until this is stored, a killed app would only offer Undo again.
      void item.stored.then(() => forget(item)).catch(noop)
      return true
    },

    /** Stops a confirmed deletion. If an earlier attempt went unanswered, the expense may be gone anyway. */
    async keep(key) {
      const item = items.get(key)
      if (item?.phase !== DELETION_PHASE.WAITING) return false
      clearTimer(item.timer)
      setPhase(item, DELETION_PHASE.CONFIRMING) // Nothing may send it meanwhile.
      try {
        await storage.remove(key)
      } catch (cause) {
        setPhase(item, DELETION_PHASE.WAITING)
        throw new Error('This device could not save that change, so the deletion is still waiting. Try again.', { cause })
      }
      release(item)
      drop(item)
      notifyPeers()
      if (item.unsure) onOutcome({ type: 'unconfirmed', record: item.record })
      return true
    },

    /** The app came back, the connection returned, or another tab changed something. */
    resume() {
      for (const item of [...items.values()]) {
        if (item.phase === DELETION_PHASE.WINDOW && monotonicNow() >= item.startedAt + windowMs) {
          clearTimer(item.timer)
          void finishWindow(item)
        } else if (item.phase === DELETION_PHASE.WAITING) void send(item)
      }
      return recover()
    },

    async clearUser(ownerUid) {
      const records = await storage.list(ownerUid).catch(() => [])
      await Promise.all(records.map((record) => storage.remove(record.opId).catch(noop)))
      if (ownerUid !== uid) return
      for (const item of [...items.values()]) { release(item); drop(item) }
    },
  }
}
