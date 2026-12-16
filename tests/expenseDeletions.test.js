// The undo window on its own: no Firebase, a fake clock and a fake server.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { createExpenseDeletions, deletionKey, UNDO_WINDOW_MS } from '../src/lib/expenseDeletions.js'
import { expenseFingerprint } from '../src/lib/expenseFingerprint.js'
import { createMemoryOutboxStorage } from '../src/lib/outboxStorage.js'
import { SyncConflictError } from '../src/lib/syncErrors.js'

const flush = async () => { for (let i = 0; i < 80; i += 1) await Promise.resolve() }
const coded = (code) => Object.assign(new Error(code), { code })
const deferred = () => { let resolve; const promise = new Promise((done) => { resolve = done }); return { promise, resolve } }

const createClock = () => {
  let time = 1000
  let serial = 0
  const timers = new Map()
  return {
    monotonicNow: () => time,
    setTimer: (run, delay) => { serial += 1; timers.set(serial, { at: time + delay, run }); return serial },
    clearTimer: (id) => { timers.delete(id) },
    /** Time passes but no timer fires, as in a suspended app. */
    sleep(ms) { time += ms },
    async advance(ms) {
      await flush()
      const end = time + ms
      for (;;) {
        const next = [...timers.entries()].filter(([, timer]) => timer.at <= end).sort((a, b) => a[1].at - b[1].at)[0]
        if (!next) break
        timers.delete(next[0])
        time = Math.max(time, next[1].at)
        next[1].run()
        await flush()
      }
      time = end
    },
  }
}

/** Web Locks for several tabs sharing one device. */
const createLocks = () => {
  const held = new Set()
  return async (key) => {
    if (held.has(key)) return null
    held.add(key)
    return () => held.delete(key)
  }
}

/** A device whose app can be opened, killed and opened again. */
const createDevice = ({ records = new Map(), storage = createMemoryOutboxStorage(records), ...options } = {}) => {
  const device = {
    records,
    storage,
    commits: [],
    outcomes: [],
    online: true,
    visible: true,
    session: 'asha',
    respond: async () => ({ outcome: 'deleted' }),
    /** A fresh process: no timers, locks or memory survive, only `records`. */
    async open({ acquire = createLocks(), clock = createClock() } = {}) {
      let serial = device.commits.length + records.size
      let alive = true
      const queue = createExpenseDeletions({
        storage,
        commit: async (record) => {
          device.commits.push(structuredClone(record))
          return device.respond(record)
        },
        createId: () => `activity-${serial += 1}`,
        getSessionUid: () => device.session,
        isOnline: () => device.online,
        isVisible: () => device.visible,
        onOutcome: (outcome) => device.outcomes.push(outcome),
        acquire,
        random: () => 1,
        ...clock,
        setTimer: (run, delay) => clock.setTimer(() => { if (alive) run() }, delay),
        ...options,
      })
      await queue.setUser(device.session)
      return { queue, clock, kill: () => { alive = false } }
    },
  }
  return device
}

const diesel = (patch = {}) => ({
  tripId: 'trip-1', expenseId: 'diesel', title: 'Diesel', amount: 900, currency: 'INR', fingerprint: 'v1',
  actor: { uid: 'asha', name: 'Asha', email: 'asha@example.test' }, ...patch,
})
const KEY = deletionKey({ uid: 'asha', tripId: 'trip-1', expenseId: 'diesel' })
const phases = (queue) => queue.getSnapshot().map((item) => item.phase)

// ── The window ────────────────────────────────────────────────
test('the window is exactly five seconds, and nothing is sent or confirmed before it ends', async () => {
  assert.equal(UNDO_WINDOW_MS, 5000)
  const device = createDevice()
  const { queue, clock } = await device.open()
  assert.deepEqual(await queue.request(diesel()), { started: true, durable: true })
  await clock.advance(4999)
  assert.equal(device.commits.length, 0)
  assert.equal(device.records.get(KEY).state, 'window')
  assert.deepEqual(phases(queue), ['window'])
  await clock.advance(1)
  assert.equal(device.commits.length, 1)
  assert.equal(device.commits[0].state, 'window', 'the request is sent as it was made')
  assert.deepEqual(phases(queue), ['done'])
  assert.equal(device.records.size, 0)
  assert.equal(device.outcomes[0].type, 'deleted')
})

test('the confirmation is stored before anything is sent', async () => {
  const device = createDevice()
  let stateWhenSent
  device.respond = async () => { stateWhenSent = device.records.get(KEY).state; return { outcome: 'deleted' } }
  const { queue, clock } = await device.open()
  await queue.request(diesel())
  await clock.advance(5000)
  assert.equal(stateWhenSent, 'confirmed')
})

test('a timer that fires early does not end the window early', async () => {
  const device = createDevice()
  const clock = createClock()
  const { queue } = await device.open({ clock: { ...clock, setTimer: (run, delay) => clock.setTimer(run, delay / 2) } })
  await queue.request(diesel())
  await clock.advance(4900)
  assert.equal(device.commits.length, 0)
  assert.equal(queue.undo(KEY), true)
})

// ── Undo ──────────────────────────────────────────────────────
test('undo brings the expense back at once and nothing is ever sent', async () => {
  const device = createDevice()
  const { queue, clock } = await device.open()
  await queue.request(diesel())
  await clock.advance(4999)
  assert.equal(queue.undo(KEY), true)
  assert.deepEqual(queue.getSnapshot(), [], 'restored in the same tick')
  await clock.advance(60_000)
  assert.equal(device.commits.length, 0)
  assert.equal(device.records.size, 0)
  assert.equal(queue.undo(KEY), false)
})

test('undo tapped before the request is even stored still cancels it', async () => {
  const gate = deferred()
  const records = new Map()
  const memory = createMemoryOutboxStorage(records)
  const device = createDevice({ records, storage: { ...memory, put: async (record) => { await gate.promise; return memory.put(record) } } })
  const { queue, clock } = await device.open()
  const request = queue.request(diesel())
  await flush()
  assert.equal(queue.undo(KEY), true)
  gate.resolve()
  await request
  await clock.advance(60_000)
  assert.equal(records.size, 0)
  assert.equal(device.commits.length, 0)
})

test('undo is refused from the moment the window ends', async () => {
  const gate = deferred()
  const records = new Map()
  const memory = createMemoryOutboxStorage(records)
  const device = createDevice({ records, storage: { ...memory, update: async (...args) => { await gate.promise; return memory.update(...args) } } })
  const { queue, clock } = await device.open()
  await queue.request(diesel())
  await clock.advance(5000)
  assert.deepEqual(phases(queue), ['confirming'])
  assert.equal(queue.undo(KEY), false)
  gate.resolve()
  await flush()
  assert.equal(device.commits.length, 1)
})

test('if undo cannot be stored, this session never sends it and a restart offers undo again', async () => {
  const records = new Map()
  const memory = createMemoryOutboxStorage(records)
  const device = createDevice({ records, storage: { ...memory, remove: async () => { throw new Error('disk') } } })
  const first = await device.open()
  await first.queue.request(diesel())
  assert.equal(first.queue.undo(KEY), true)
  await first.clock.advance(60_000)
  await first.queue.resume()
  await first.clock.advance(60_000)
  assert.equal(device.commits.length, 0)
  assert.deepEqual(first.queue.getSnapshot(), [])
  first.kill()
  const second = await device.open()
  assert.deepEqual(phases(second.queue), ['window'])
  assert.equal(device.commits.length, 0)
})

test('an undone expense can be deleted again, with a full window', async () => {
  const device = createDevice()
  const { queue, clock } = await device.open()
  await queue.request(diesel())
  await clock.advance(4000)
  queue.undo(KEY)
  await flush()
  assert.equal((await queue.request(diesel())).started, true)
  await clock.advance(4999)
  assert.equal(device.commits.length, 0)
  await clock.advance(1)
  assert.equal(device.commits.length, 1)
})

// ── Duplicates and races ──────────────────────────────────────
test('repeated requests share one window and one commit', async () => {
  const device = createDevice()
  const { queue, clock } = await device.open()
  const results = await Promise.all([queue.request(diesel()), queue.request(diesel()), queue.request(diesel())])
  assert.deepEqual(results.map((result) => result.started), [true, false, false])
  await clock.advance(3000)
  assert.equal((await queue.request(diesel())).started, false, 'a repeat does not restart the clock')
  await clock.advance(2000)
  assert.equal(device.commits.length, 1)
  assert.equal((await queue.request(diesel())).started, false, 'nor does one after deletion')
  await clock.advance(60_000)
  assert.equal(device.commits.length, 1)
})

test('several expenses run separate windows', async () => {
  const device = createDevice()
  const { queue, clock } = await device.open()
  await queue.request(diesel())
  await clock.advance(2000)
  await queue.request(diesel({ expenseId: 'toll', title: 'Toll' }))
  queue.undo(KEY)
  await clock.advance(4999)
  assert.equal(device.commits.length, 0)
  await clock.advance(1)
  assert.deepEqual(device.commits.map((record) => record.expenseId), ['toll'])
})

test('a second tab neither repeats nor takes over a live window, but recovers it if the first dies', async () => {
  const device = createDevice()
  const held = new Map()
  const tab = (name) => async (key) => {
    if (held.has(key)) return null
    held.set(key, name)
    return () => { if (held.get(key) === name) held.delete(key) }
  }
  const clock = createClock()
  const first = await device.open({ acquire: tab('one'), clock })
  await first.queue.request(diesel())
  const second = await device.open({ acquire: tab('two'), clock })
  assert.deepEqual(second.queue.getSnapshot(), [])
  assert.deepEqual(await second.queue.request(diesel()), { started: false, durable: true })
  assert.deepEqual(second.queue.getSnapshot(), [])
  await clock.advance(2000)
  first.kill()
  held.clear() // The browser frees a dead tab's locks.
  await second.queue.resume()
  assert.deepEqual(phases(second.queue), ['window'])
  await clock.advance(4999)
  assert.equal(device.commits.length, 0)
  await clock.advance(1)
  assert.equal(device.commits.length, 1)
})

test('without tab locks, undo in one tab still stops the other tab from sending', async () => {
  const device = createDevice({ acquire: async () => () => {} })
  const clock = createClock()
  const first = await device.open({ clock })
  await first.queue.request(diesel())
  const second = await device.open({ clock })
  assert.deepEqual(phases(second.queue), ['window'])
  second.queue.undo(KEY)
  await clock.advance(10_000)
  assert.equal(device.commits.length, 0)
  assert.deepEqual(first.queue.getSnapshot(), [])
})

// ── Backgrounding and restarts ────────────────────────────────
test('an app suspended through the deadline finishes on resume', async () => {
  const device = createDevice()
  const { queue, clock } = await device.open()
  await queue.request(diesel())
  clock.sleep(2000)
  await queue.resume()
  assert.equal(device.commits.length, 0, 'resuming early changes nothing')
  clock.sleep(60_000)
  await queue.resume()
  await flush()
  assert.equal(device.commits.length, 1)
})

test('an app killed during the window offers a new full window, however long it was closed', async () => {
  const device = createDevice()
  const first = await device.open()
  await first.queue.request(diesel())
  await first.clock.advance(4999)
  first.kill()
  const second = await device.open()
  assert.equal(device.commits.length, 0)
  const [item] = second.queue.getSnapshot()
  assert.equal(item.resumed, true)
  assert.equal(item.title, 'Diesel')
  await second.clock.advance(4999)
  assert.equal(device.commits.length, 0)
  assert.equal(second.queue.undo(KEY), true)
  await flush()
  second.kill()
  const third = await device.open()
  assert.deepEqual(third.queue.getSnapshot(), [])
  await third.clock.advance(60_000)
  assert.equal(device.commits.length, 0)
})

test('a recovered window waits until the app is on screen', async () => {
  const device = createDevice()
  const first = await device.open()
  await first.queue.request(diesel())
  first.kill()
  device.visible = false
  const second = await device.open()
  await second.clock.advance(60_000)
  assert.equal(device.commits.length, 0)
  assert.equal(device.records.size, 1)
  device.visible = true
  await second.queue.resume()
  assert.deepEqual(phases(second.queue), ['window'])
})

test('a confirmed deletion is finished after a restart, with the same activity ID', async () => {
  const device = createDevice()
  device.respond = async () => { throw coded('unavailable') }
  const first = await device.open()
  await first.queue.request(diesel())
  await first.clock.advance(5000)
  first.kill()
  const sent = device.commits.length
  device.respond = async () => ({ outcome: 'deleted' })
  const second = await device.open()
  await flush()
  assert.equal(device.commits.length, sent + 1)
  assert.equal(device.commits.at(-1).activityId, device.commits[0].activityId)
  assert.equal(device.records.size, 0)
  assert.deepEqual(phases(second.queue), ['done'])
})

// ── Network ───────────────────────────────────────────────────
test('offline requests are refused and leave no trace', async () => {
  const device = createDevice()
  device.online = false
  const { queue } = await device.open()
  await assert.rejects(queue.request(diesel()), { code: 'offline' })
  assert.deepEqual(queue.getSnapshot(), [])
  assert.equal(device.records.size, 0)
})

test('a connection lost during the window waits, then finishes once', async () => {
  const device = createDevice()
  const { queue, clock } = await device.open()
  await queue.request(diesel())
  device.online = false
  await clock.advance(600_000)
  assert.equal(device.commits.length, 0)
  assert.deepEqual(phases(queue), ['waiting'])
  assert.equal(device.records.get(KEY).state, 'confirmed')
  device.online = true
  await Promise.all([queue.resume(), queue.resume(), queue.resume()])
  await flush()
  assert.equal(device.commits.length, 1)
})

test('a waiting deletion can be cancelled, but not while it is being sent', async () => {
  const device = createDevice()
  const { queue, clock } = await device.open()
  await queue.request(diesel())
  device.online = false
  await clock.advance(5000)
  assert.equal(await queue.keep(KEY), true)
  assert.deepEqual(queue.getSnapshot(), [])
  assert.equal(device.records.size, 0)

  device.online = true
  const answer = deferred()
  device.respond = () => answer.promise
  await queue.request(diesel())
  await clock.advance(5000)
  assert.deepEqual(phases(queue), ['sending'])
  assert.equal(await queue.keep(KEY), false)
  answer.resolve({ outcome: 'deleted' })
  await flush()
  assert.deepEqual(phases(queue), ['done'])
})

test('connection errors retry without limit; server errors give up without claiming the expense was kept', async () => {
  const device = createDevice()
  device.respond = async () => { throw coded('unavailable') }
  const { queue, clock } = await device.open()
  await queue.request(diesel())
  await clock.advance(24 * 60 * 60 * 1000)
  assert.ok(device.commits.length > 8)
  assert.equal(device.outcomes.length, 0)
  assert.equal(queue.getSnapshot().length, 1)

  const flaky = createDevice()
  flaky.respond = async () => { throw coded('internal') }
  const other = await flaky.open()
  await other.queue.request(diesel())
  await other.clock.advance(24 * 60 * 60 * 1000)
  assert.equal(flaky.commits.length, 8)
  assert.deepEqual(other.queue.getSnapshot(), [])
  assert.equal(flaky.records.size, 0)
  assert.equal(flaky.outcomes[0].type, 'unconfirmed')
})

test('a refusal brings the expense back with the reason and is not retried', async () => {
  for (const [error, message] of [
    [new SyncConflictError('not-admin', 'You are no longer a trip admin.'), /no longer a trip admin/],
    [coded('permission-denied'), /trip refused it/],
  ]) {
    const device = createDevice()
    device.respond = async () => { throw error }
    const { queue, clock } = await device.open()
    await queue.request(diesel())
    await clock.advance(600_000)
    assert.equal(device.commits.length, 1)
    assert.deepEqual(queue.getSnapshot(), [])
    assert.equal(device.records.size, 0)
    assert.equal(device.outcomes[0].type, 'kept')
    assert.match(device.outcomes[0].message, message)
  }
})

// ── Storage and accounts ──────────────────────────────────────
test('with storage blocked the window still works, and closing the app keeps the expense', async () => {
  const fail = async () => { throw new Error('blocked') }
  const device = createDevice({ storage: { list: fail, get: fail, put: fail, update: fail, remove: fail } })
  const first = await device.open()
  assert.deepEqual(await first.queue.request(diesel()), { started: true, durable: false })
  first.kill()
  await first.clock.advance(60_000)
  assert.equal(device.commits.length, 0)
  const second = await device.open()
  assert.deepEqual(second.queue.getSnapshot(), [])
  await second.queue.request(diesel())
  await second.clock.advance(5000)
  assert.equal(device.commits.length, 1)
})

test('signing out stops the window; only the same account gets it back, in full', async () => {
  const device = createDevice()
  const { queue, clock } = await device.open()
  await queue.request(diesel())
  await clock.advance(4000)
  device.session = null
  await queue.setUser(null)
  await clock.advance(60_000)
  device.session = 'ravi'
  await queue.setUser('ravi')
  await clock.advance(60_000)
  assert.equal(device.commits.length, 0)
  assert.deepEqual(queue.getSnapshot(), [])
  await assert.rejects(queue.request(diesel()), /Sign in again/)
  device.session = 'asha'
  await queue.setUser('asha')
  await clock.advance(4999)
  assert.equal(device.commits.length, 0)
  await clock.advance(1)
  assert.equal(device.commits.length, 1)
})

test('deleting the account removes its requests and no others', async () => {
  const device = createDevice()
  const { queue, clock } = await device.open()
  await queue.request(diesel())
  device.records.set('ravi/trip-1/toll', { opId: 'ravi/trip-1/toll', uid: 'ravi', state: 'window' })
  await queue.clearUser('asha')
  await clock.advance(60_000)
  assert.equal(device.commits.length, 0)
  assert.deepEqual([...device.records.keys()], ['ravi/trip-1/toll'])
})

// ── Fingerprint and wiring ────────────────────────────────────
test('the fingerprint ignores key order and the ID, and sees edits and new receipts', () => {
  const at = (seconds) => ({ seconds, nanoseconds: 5, toDate: () => new Date(seconds * 1000) })
  const base = { title: 'Diesel', amount: 900, createdAt: at(10), receiptFiles: { a: { path: 'x' } } }
  const same = { id: 'diesel', receiptFiles: { a: { path: 'x' } }, createdAt: { seconds: 10, nanoseconds: 5 }, amount: 900, title: 'Diesel' }
  assert.equal(expenseFingerprint(base), expenseFingerprint(same))
  assert.notEqual(expenseFingerprint(base), expenseFingerprint({ ...base, amount: 901 }))
  assert.notEqual(expenseFingerprint(base), expenseFingerprint({ ...base, createdAt: at(11) }))
  assert.notEqual(expenseFingerprint(base), expenseFingerprint({ ...base, receiptFiles: { ...base.receiptFiles, b: { path: 'y' } } }))
})

test('the trip page has no way to delete an expense without the undo window', () => {
  const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')
  assert.match(read('pages/TripPage.jsx'), /requestExpenseDeletion\(/)
  assert.doesNotMatch(read('services/expenses.js'), /\.delete\(/)
  // Offline expenses stay matched while a deletion can still be undone.
  assert.match(read('pages/TripPage.jsx'), /useTripOutbox\(tripId, savedExpenses\)/)
})

test('after an unanswered attempt, no outcome claims the expense was restored', async () => {
  // Refused later: the lost attempt may have deleted it.
  const device = createDevice()
  device.respond = async () => { throw coded(device.commits.length === 1 ? 'unavailable' : 'permission-denied') }
  const { queue, clock } = await device.open()
  await queue.request(diesel())
  await clock.advance(600_000)
  assert.equal(device.commits.length, 2)
  assert.deepEqual(device.outcomes.map((outcome) => outcome.type), ['unconfirmed'])

  // "Keep expense" after the answer was lost.
  const kept = createDevice()
  kept.respond = async () => { throw coded('deadline-exceeded') }
  const second = await kept.open()
  await second.queue.request(diesel())
  await second.clock.advance(5000)
  assert.equal(second.queue.getSnapshot()[0].unsure, true)
  assert.equal(await second.queue.keep(KEY), true)
  assert.deepEqual(kept.outcomes.map((outcome) => outcome.type), ['unconfirmed'])

  // The server saw the expense itself, changed: it certainly still exists.
  const changed = createDevice()
  changed.respond = async () => { throw changed.commits.length === 1 ? coded('unavailable') : new SyncConflictError('changed', 'It changed.') }
  const third = await changed.open()
  await third.queue.request(diesel())
  await third.clock.advance(600_000)
  assert.deepEqual(changed.outcomes.map((outcome) => outcome.type), ['kept'])
})

test('keeping an expense that was never sent makes no doubtful claim', async () => {
  const device = createDevice()
  const { queue, clock } = await device.open()
  await queue.request(diesel())
  device.online = false
  await clock.advance(5000)
  assert.equal(await queue.keep(KEY), true)
  assert.equal(device.commits.length, 0)
  assert.deepEqual(device.outcomes, [])
})
