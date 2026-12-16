// The offline queue on its own: no Firebase, a fake clock and a fake server.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createExpenseOutbox, SYNCED_VISIBLE_MS, syncBackoffMs } from '../src/lib/expenseOutbox.js'
import { createMemoryOutboxStorage } from '../src/lib/outboxStorage.js'
import { describeSyncError, isTransientSyncError, SyncConflictError } from '../src/lib/syncErrors.js'

const flush = async () => { for (let i = 0; i < 60; i += 1) await Promise.resolve() }
const coded = (code) => Object.assign(new Error(code), { code })

const createClock = () => {
  let time = 1_000_000
  let serial = 0
  const timers = new Map()
  return {
    now: () => time,
    setTimer: (run, delay) => { serial += 1; timers.set(serial, { at: time + delay, run }); return serial },
    clearTimer: (id) => timers.delete(id),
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

/** An idempotent server, like the real sync transaction. */
const createServer = () => {
  const saved = new Map()
  return {
    saved,
    calls: 0,
    respond: null,
    async sync(entry) {
      this.calls += 1
      if (this.respond) {
        const result = await this.respond(entry)
        if (result) return result
      }
      if (saved.has(entry.opId)) return { outcome: 'duplicate', expenseExists: true }
      saved.set(entry.opId, entry.values)
      return { outcome: 'created', expenseExists: true }
    },
  }
}

const setup = async ({ records = new Map(), server = createServer(), online = true, clock = createClock(), storage, ...options } = {}) => {
  const network = { online }
  const session = { uid: 'asha' }
  let serial = records.size
  const outbox = createExpenseOutbox({
    storage: storage || createMemoryOutboxStorage(records),
    sync: (entry) => server.sync(entry),
    createId: () => `op-${serial += 1}`,
    getSessionUid: () => session.uid,
    isOnline: () => network.online,
    random: () => 1,
    ...clock,
    ...options,
  })
  await outbox.setUser('asha')
  return { outbox, server, records, network, session, clock }
}

const dinner = (title = 'Dinner') => ({
  tripId: 'trip-1', tripName: 'Goa', currency: 'INR', actor: { uid: 'asha', name: 'Asha' },
  values: { title, amount: '900', paidBy: 'asha', splitAmong: [{ uid: 'asha', value: 1 }] },
})
const statuses = (outbox) => outbox.getSnapshot().map((entry) => entry.status)

test('an offline expense is stored, stays pending and makes no request', async () => {
  const { outbox, server, records } = await setup({ online: false })
  const entry = await outbox.enqueue(dinner())
  await flush()
  assert.deepEqual(statuses(outbox), ['pending'])
  assert.equal(records.get(entry.opId).status, 'pending')
  assert.equal(server.calls, 0)
})

test('reconnecting syncs queued expenses oldest first, through syncing to synced', async () => {
  const { outbox, server, network, clock } = await setup({ online: false })
  await outbox.enqueue(dinner('First'))
  await clock.advance(5)
  await outbox.enqueue(dinner('Second'))
  const seen = []
  outbox.subscribe(() => seen.push(statuses(outbox).join()))
  network.online = true
  await outbox.syncNow()
  assert.deepEqual([...server.saved.values()].map((values) => values.title), ['First', 'Second'])
  assert.ok(seen.includes('pending,syncing'))
  assert.deepEqual(statuses(outbox), ['synced', 'synced'])
})

test('a queued expense survives an app restart and syncs under the same ID', async () => {
  const first = await setup({ online: false })
  const { opId } = await first.outbox.enqueue(dinner())
  const second = await setup({ records: first.records, online: true })
  await flush()
  assert.deepEqual([...second.server.saved.keys()], [opId])
})

test('an app killed mid-sync restarts as pending and does not duplicate', async () => {
  const server = createServer()
  // The server saves it, but the answer never arrives.
  server.respond = async (entry) => { server.saved.set(entry.opId, entry.values); return new Promise(() => {}) }
  const first = await setup({ server })
  await first.outbox.enqueue(dinner())
  await flush()
  assert.deepEqual(statuses(first.outbox), ['syncing'])
  assert.equal([...first.records.values()][0].status, 'pending')

  server.respond = null
  const second = await setup({ records: first.records, server })
  await flush()
  assert.equal(server.saved.size, 1)
  assert.deepEqual(statuses(second.outbox), ['synced'])
})

test('a request with no answer times out, backs off and retries without duplicating', async () => {
  const server = createServer()
  server.respond = async (entry) => { server.saved.set(entry.opId, entry.values); return new Promise(() => {}) }
  const { outbox, clock } = await setup({ server })
  await outbox.enqueue(dinner())
  await clock.advance(30_000)
  assert.deepEqual(statuses(outbox), ['pending'])
  assert.equal(server.calls, 1)
  server.respond = null
  await clock.advance(1_999)
  assert.equal(server.calls, 1)
  await clock.advance(1)
  assert.equal(server.saved.size, 1)
  assert.deepEqual(statuses(outbox), ['synced'])
})

test('overlapping triggers send each expense once', async () => {
  const { outbox, server, network } = await setup({ online: false })
  await outbox.enqueue(dinner())
  network.online = true
  await Promise.all([outbox.syncNow(), outbox.syncNow(), outbox.syncNow()])
  assert.equal(server.calls, 1)
})

test('two tabs sharing one device queue do not send a finished expense again', async () => {
  const offline = await setup({ online: false })
  await offline.outbox.enqueue(dinner())
  const other = await setup({ records: offline.records, server: offline.server })
  await flush()
  assert.equal(offline.server.calls, 1)
  offline.network.online = true
  await offline.outbox.syncNow()
  assert.equal(offline.server.calls, 1)
  assert.deepEqual(statuses(offline.outbox), ['synced'])
  assert.deepEqual(statuses(other.outbox), ['synced'])
})

test('connection errors never become permanent failures', async () => {
  const server = createServer()
  server.respond = async () => { throw coded('unavailable') }
  const { outbox, clock } = await setup({ server })
  await outbox.enqueue(dinner())
  await clock.advance(60 * 60 * 1000)
  assert.ok(server.calls > 10)
  assert.deepEqual(statuses(outbox), ['pending'])
})

test('one unreachable server does not get hammered by the rest of the queue', async () => {
  const server = createServer()
  server.respond = async () => { throw coded('unavailable') }
  const { outbox, network } = await setup({ server, online: false })
  for (const title of ['A', 'B', 'C']) await outbox.enqueue(dinner(title))
  network.online = true
  await outbox.syncNow()
  assert.equal(server.calls, 1)
})

test('repeated server errors eventually surface as failed instead of looping', async () => {
  const server = createServer()
  server.respond = async () => { throw coded('internal') }
  const { outbox, clock } = await setup({ server })
  await outbox.enqueue(dinner())
  await clock.advance(60 * 60 * 1000)
  assert.equal(server.calls, 8)
  assert.deepEqual(statuses(outbox), ['failed'])
})

test('a rejection is permanent, does not block others, and can be retried', async () => {
  const server = createServer()
  server.respond = async (entry) => {
    if (entry.values.title === 'Bad') throw new SyncConflictError('payer-left', 'The payer left.')
  }
  const { outbox, network, clock } = await setup({ server, online: false })
  const bad = await outbox.enqueue(dinner('Bad'))
  await clock.advance(1)
  await outbox.enqueue(dinner('Good'))
  network.online = true
  await outbox.syncNow()
  assert.deepEqual(statuses(outbox), ['synced', 'failed'])
  assert.equal(outbox.getSnapshot()[1].error.message, 'The payer left.')
  await clock.advance(5 * 60 * 1000)
  assert.equal(server.calls, 2)

  server.respond = null
  await outbox.retry(bad.opId)
  assert.ok(server.saved.has(bad.opId))
})

test('a failed expense can be edited and keeps its operation ID', async () => {
  const server = createServer()
  server.respond = async () => { throw coded('permission-denied') }
  const { outbox } = await setup({ server })
  const { opId } = await outbox.enqueue(dinner())
  await flush()
  server.respond = null
  await outbox.revise(opId, dinner('Corrected').values)
  await flush()
  assert.deepEqual([...server.saved], [[opId, dinner('Corrected').values]])
})

test('an edited retry reports when the original had already been saved', async () => {
  const server = createServer()
  server.respond = async () => { throw coded('permission-denied') }
  const { outbox } = await setup({ server })
  const { opId } = await outbox.enqueue(dinner())
  await flush()
  server.respond = null
  server.saved.set(opId, dinner().values)
  await outbox.revise(opId, dinner('Corrected').values)
  await flush()
  assert.equal(outbox.getSnapshot()[0].error.code, 'original-already-saved')
  assert.equal(server.saved.get(opId).title, 'Dinner')
})

test('a pending expense cannot be edited, and a syncing one cannot be discarded', async () => {
  const offline = await setup({ online: false })
  const pending = await offline.outbox.enqueue(dinner())
  await assert.rejects(offline.outbox.revise(pending.opId, dinner().values), /Only an expense that failed/)
  await offline.outbox.discard(pending.opId)
  assert.equal(offline.records.size, 0)

  const server = createServer()
  server.respond = () => new Promise(() => {})
  const busy = await setup({ server })
  const syncing = await busy.outbox.enqueue(dinner())
  await flush()
  await assert.rejects(busy.outbox.discard(syncing.opId), /syncing right now/)
})

test('another account never sees or sends someone else’s queue', async () => {
  const { outbox, server, network, session } = await setup({ online: false })
  await outbox.enqueue(dinner())
  session.uid = 'ravi'
  await outbox.setUser('ravi')
  network.online = true
  await outbox.syncNow()
  assert.deepEqual(outbox.getSnapshot(), [])
  assert.equal(server.calls, 0)
  session.uid = 'asha'
  await outbox.setUser('asha')
  await flush()
  assert.equal(server.saved.size, 1)
})

test('a rejection caused by signing out mid-request keeps the expense pending', async () => {
  const server = createServer()
  const { outbox, session, records } = await setup({ server })
  server.respond = async () => { session.uid = null; throw coded('permission-denied') }
  await outbox.enqueue(dinner())
  await flush()
  assert.equal([...records.values()][0].status, 'pending')
})

test('synced entries are confirmed by the live list and later forgotten', async () => {
  const { outbox, records, clock } = await setup()
  const { opId } = await outbox.enqueue(dinner())
  await flush()
  assert.equal(outbox.getSnapshot()[0].confirmed, false)
  outbox.confirm([opId])
  assert.equal(outbox.getSnapshot()[0].confirmed, true)
  await clock.advance(SYNCED_VISIBLE_MS)
  assert.deepEqual(outbox.getSnapshot(), [])
  assert.equal(records.size, 0)
})

test('an expense deleted on the server after a lost answer is not shown as synced', async () => {
  const server = createServer()
  server.respond = async () => ({ outcome: 'duplicate', expenseExists: false })
  const { outbox } = await setup({ server })
  await outbox.enqueue(dinner())
  await flush()
  assert.equal(outbox.getSnapshot()[0].confirmed, true)
})

test('when device storage fails, offline saves are refused and online saves still work', async () => {
  const broken = { ...createMemoryOutboxStorage(), put: async () => { throw new Error('quota') } }
  const offline = await setup({ storage: broken, online: false })
  await assert.rejects(offline.outbox.enqueue(dinner()), /was not saved/)
  assert.deepEqual(offline.outbox.getSnapshot(), [])
  const online = await setup({ storage: broken })
  const entry = await online.outbox.enqueue(dinner())
  assert.equal(entry.durable, false)
  await flush()
  assert.equal(online.server.saved.size, 1)
})

test('waitForResult reports synced, failed, or pending at the first answer', async () => {
  const ok = await setup()
  const saved = await ok.outbox.enqueue(dinner())
  assert.equal((await ok.outbox.waitForResult(saved.opId, 8000)).status, 'synced')

  const server = createServer()
  server.respond = async () => { throw coded('unavailable') }
  const down = await setup({ server })
  const waiting = await down.outbox.enqueue(dinner())
  assert.equal((await down.outbox.waitForResult(waiting.opId, 8000)).status, 'pending')

  server.respond = async () => { throw coded('permission-denied') }
  const denied = await setup({ server })
  const refused = await denied.outbox.enqueue(dinner())
  assert.equal((await denied.outbox.waitForResult(refused.opId, 8000)).status, 'failed')
})

test('backoff grows and is capped at five minutes', () => {
  assert.deepEqual([1, 2, 3].map((attempt) => syncBackoffMs(attempt, () => 1)), [2000, 4000, 8000])
  assert.equal(syncBackoffMs(50, () => 1), 300_000)
})

test('errors are classified as retryable or final', () => {
  for (const code of ['unavailable', 'deadline-exceeded', 'aborted', 'resource-exhausted', 'unauthenticated']) assert.ok(isTransientSyncError(coded(code)), code)
  for (const code of ['permission-denied', 'invalid-argument']) assert.ok(!isTransientSyncError(coded(code)), code)
  assert.ok(!isTransientSyncError(new Error('Expense title is required.')))
  assert.equal(describeSyncError(new Error('Expense title is required.')).message, 'Expense title is required.')
})

test('an expense this device could not store survives a change in another tab', async () => {
  const records = new Map()
  const storage = { ...createMemoryOutboxStorage(records), put: async () => { throw new Error('quota') } }
  const server = createServer()
  server.respond = async () => { throw coded('unavailable') }
  const { outbox, clock } = await setup({ records, storage, server })
  const { opId, durable } = await outbox.enqueue(dinner())
  await flush()
  assert.equal(durable, false)
  await outbox.refresh()
  assert.deepEqual(outbox.getSnapshot().map((entry) => entry.opId), [opId])
  server.respond = null
  await clock.advance(5000)
  assert.deepEqual([...server.saved.keys()], [opId])
})

test('a correction made in another tab is what gets synced', async () => {
  const records = new Map()
  const server = createServer()
  const { outbox, network, clock } = await setup({ records, server, online: false })
  const { opId } = await outbox.enqueue(dinner())
  // The other tab saved a corrected version; its message has not arrived yet.
  records.set(opId, { ...records.get(opId), revision: 1, values: { ...dinner().values, amount: '450' } })
  network.online = true
  await outbox.syncNow()
  await clock.advance(1)
  assert.equal(server.saved.get(opId).amount, '450')
})
