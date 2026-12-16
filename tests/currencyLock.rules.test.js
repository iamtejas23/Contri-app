// A saved trip keeps its currency. Checked against the real Firestore rules in
// the local emulator, with a `demo-` project only.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { after, before, test } from 'node:test'

import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing'
import {
  deleteField, disableNetwork, doc, enableNetwork, getDoc, serverTimestamp, setDoc, updateDoc,
} from 'firebase/firestore'

import { recordTripAdvanceInDatabase, reverseTripAdvanceInDatabase } from '../src/services/advanceWrites.js'
import { clearTripDataFromDatabase } from '../src/services/clearTripData.js'
import { buildCreateExpenseBatch } from '../src/services/expenseWrites.js'
import { commitCreateSettlement } from '../src/services/settlementWrites.js'
import { changeMemberRole, createTripDocument } from '../src/services/tripDocuments.js'

let environment
before(async () => {
  environment = await initializeTestEnvironment({
    projectId: 'demo-contri-currency-lock',
    firestore: { rules: await readFile(new URL('../firestore.rules', import.meta.url), 'utf8') },
  })
})
after(async () => environment?.cleanup())

const db = (uid, provider = 'google.com') => environment.authenticatedContext(uid, {
  email: `${uid}@example.test`, email_verified: true, firebase: { sign_in_provider: provider },
}).firestore()
const asServer = async (run) => {
  let result
  await environment.withSecurityRulesDisabled(async (context) => { result = await run(context.firestore()) })
  return result
}
const details = { name: 'Goa', description: '', emoji: '🏝️', startDate: '2026-12-01', endDate: '2026-12-31', budget: null }
const trip = {
  ...details, currency: 'INR', createdBy: 'owner', memberIds: ['owner', 'admin', 'member'], adminIds: ['owner', 'admin'],
  members: [['owner', 'admin'], ['admin', 'admin'], ['member', 'member']].map(([uid, role]) => ({ uid, name: uid, email: '', role, upiId: '' })),
}
const without = (data, ...keys) => Object.fromEntries(Object.entries(data).filter(([key]) => !keys.includes(key)))
const seed = (tripId, data = trip) => asServer((server) => setDoc(doc(server, 'trips', tripId), data))
const put = (data, ...path) => asServer((server) => setDoc(doc(server, ...path), data))
const readTrip = (tripId) => asServer(async (server) => (await getDoc(doc(server, 'trips', tripId))).data())
/** The exact write every released app makes when the trip form is saved: all fields, changed or not. */
const saveForm = (database, tripId, values) => updateDoc(doc(database, 'trips', tripId), {
  ...details, currency: 'INR', ...values, updatedAt: serverTimestamp(),
})
const actor = (uid) => ({ uid, name: uid, email: `${uid}@example.test` })
const expenseBatch = (database, uid, tripId) => buildCreateExpenseBatch({
  database, tripId, tripName: 'Goa', memberIds: trip.memberIds, currency: 'INR', actor: actor(uid),
  values: { title: 'Diesel', amount: '900', category: 'Diesel', paidBy: uid, date: '2026-12-10', note: '', splitMode: 'equal', splitAmong: [{ uid, value: 1 }], receiptURL: '' },
}).batch
const addExpense = (uid, tripId) => expenseBatch(db(uid), uid, tripId).commit()
const addSettlement = (tripId) => commitCreateSettlement({
  database: db('admin'), tripId, currency: 'INR', actor: actor('admin'),
  values: { from: 'member', to: 'owner', amount: '50', method: 'upi', settledAt: '2026-12-10', note: '' },
})
const addAdvance = (tripId) => recordTripAdvanceInDatabase({
  database: db('admin'), tripId, actorUid: 'admin', memberIds: trip.memberIds, currency: 'INR', values: { memberUid: 'member', amount: '500', paymentDate: '2026-12-10' },
})

test('no admin can change the currency once an expense, a settlement or an advance exists', async () => {
  const kinds = { expense: (id) => addExpense('member', id), settlement: addSettlement, advance: addAdvance }
  for (const [kind, add] of Object.entries(kinds)) {
    const tripId = `has-${kind}`
    await seed(tripId)
    await assertSucceeds(add(tripId))
    for (const uid of ['owner', 'admin']) await assertFails(saveForm(db(uid), tripId, { currency: 'JPY' }))
    assert.equal((await readTrip(tripId)).currency, 'INR', kind)
  }
})

test('reversed advances and legacy records without modern fields lock it too', async () => {
  await seed('reversed')
  const id = await addAdvance('reversed')
  const saved = await asServer(async (server) => (await getDoc(doc(server, 'trips', 'reversed', 'advances', id))).data())
  await reverseTripAdvanceInDatabase({ database: db('admin'), tripId: 'reversed', actorUid: 'admin', advance: { id, ...saved } })
  await assertFails(saveForm(db('owner'), 'reversed', { currency: 'USD' }))

  for (const [name, data] of [['expenses', { title: 'Old', amount: 10 }], ['settlements', { from: 'a', to: 'b', amount: 5 }], ['advances', { amountPaise: 100 }]]) {
    await seed(`old-${name}`)
    await put(data, 'trips', `old-${name}`, name, 'legacy')
    await assertFails(saveForm(db('owner'), `old-${name}`, { currency: 'USD' }))
  }
})

test('the lock also covers empty and cleared trips, because rules cannot see whether records exist', async () => {
  await seed('empty')
  await assertFails(saveForm(db('owner'), 'empty', { currency: 'USD' }))
  await addExpense('owner', 'empty')
  await clearTripDataFromDatabase({ database: db('owner'), tripId: 'empty', uid: 'owner' })
  await assertFails(saveForm(db('owner'), 'empty', { currency: 'USD' }))
  assert.equal((await readTrip('empty')).currency, 'INR')
})

test('every other trip edit keeps working, for Google and guest admins, with records present', async () => {
  await seed('edit')
  await addExpense('member', 'edit')
  await assertSucceeds(saveForm(db('admin'), 'edit', { name: 'Goa 2', description: 'Beach', budget: 5000, endDate: '2027-01-02' }))
  await assertSucceeds(updateDoc(doc(db('owner'), 'trips', 'edit'), { name: 'Goa 3', updatedAt: serverTimestamp() }))
  const saved = await readTrip('edit')
  assert.deepEqual([saved.name, saved.description, saved.budget, saved.currency], ['Goa 3', 'Beach', 5000, 'INR'])

  await seed('guest', { ...trip, createdBy: 'guest', memberIds: ['guest'], adminIds: ['guest'], members: [{ uid: 'guest', name: 'G', role: 'admin', isGuest: true }] })
  const guest = db('guest', 'anonymous')
  await assertSucceeds(saveForm(guest, 'guest', { name: 'Guest trip' }))
  await assertFails(saveForm(guest, 'guest', { currency: 'USD' }))
})

test('members and outsiders still cannot edit trip details, and roles and the clear lock still work', async () => {
  await seed('access')
  for (const uid of ['member', 'stranger']) {
    await assertFails(saveForm(db(uid), 'access', { name: 'Mine' }))
    await assertFails(saveForm(db(uid), 'access', { currency: 'USD' }))
  }
  await assertSucceeds(getDoc(doc(db('member'), 'trips', 'access')))
  await assertFails(getDoc(doc(db('stranger'), 'trips', 'access')))
  await assertSucceeds(changeMemberRole({ database: db('owner'), tripId: 'access', memberId: 'member', role: 'admin' }))
})

test('trips can be created in any supported currency', async () => {
  for (const currency of ['INR', 'USD', 'EUR', 'GBP', 'JPY', 'AED']) {
    const id = await assertSucceeds(createTripDocument({ database: db('owner'), values: { ...details, currency }, actor: actor('owner') }))
    assert.equal((await readTrip(id)).currency, currency)
  }
})

test('legacy trips without a currency count as INR, as they do in the app', async () => {
  for (const [name, data] of [['missing', without(trip, 'currency')], ['null', { ...trip, currency: null }], ['blank', { ...trip, currency: '' }]]) {
    await seed(name, data)
    await put({ title: 'Old', amount: 10 }, 'trips', name, 'expenses', 'legacy')
    await assertFails(saveForm(db('owner'), name, { currency: 'USD' }))
    await assertSucceeds(saveForm(db('owner'), name, { name: 'Renamed' }))
    assert.deepEqual([(await readTrip(name)).name, (await readTrip(name)).currency], ['Renamed', 'INR'])
    await assertFails(saveForm(db('owner'), name, { currency: 'USD' }))
  }
  await seed('usd', { ...trip, currency: 'USD' })
  await assertSucceeds(saveForm(db('owner'), 'usd', { currency: 'USD', name: 'NYC' }))
  await assertFails(saveForm(db('owner'), 'usd', { currency: 'INR' }))
})

test('no other way of writing the trip changes or removes the currency', async () => {
  await seed('paths')
  const database = db('owner')
  const ref = doc(database, 'trips', 'paths')
  const at = { updatedAt: serverTimestamp() }
  const clearOperation = { ownerUid: 'owner', operationId: 'op', lockedAt: serverTimestamp() }
  for (const write of [
    { currency: 'USD', ...at },
    { currency: 'inr', ...at },
    { currency: 5, ...at },
    { currency: deleteField(), ...at },
    { currency: 'USD', allowMemberReceiptUploads: true, ...at },
    { currency: 'USD', settlementManagerIds: ['member'], ...at },
    { currency: 'USD', receiptViewerIds: ['member'], ...at },
    { currency: 'USD', clearOperation },
    { currency: 'USD', members: trip.members.map((member) => (member.uid === 'owner' ? { ...member, name: 'New' } : member)), ...at },
  ]) await assertFails(updateDoc(ref, write))
  await assertFails(setDoc(ref, { currency: 'USD', ...at }, { merge: true }))
  await assertFails(setDoc(ref, { ...trip, currency: 'USD', ...at }))

  // In one commit with the first record, or while the trip is locked for clearing.
  const batch = expenseBatch(database, 'owner', 'paths')
  batch.update(ref, { currency: 'USD', ...at })
  await assertFails(batch.commit())
  await assertSucceeds(updateDoc(ref, { clearOperation }))
  await assertFails(saveForm(db('owner'), 'paths', { currency: 'USD' }))
  assert.equal((await readTrip('paths')).currency, 'INR')
})

test('a currency change racing the first record never wins, and the record can always be saved', async () => {
  const adders = [(id) => addExpense('member', id), addSettlement, addAdvance]
  for (let round = 0; round < 15; round += 1) {
    const tripId = `race-${round}`
    await seed(tripId)
    const attempts = [() => saveForm(db('owner'), tripId, { currency: 'JPY' }), () => adders[round % 3](tripId)]
    if (round % 2) attempts.reverse()
    const results = await Promise.allSettled(attempts.map((attempt) => attempt()))
    const [change, record] = round % 2 ? results.reverse() : results
    assert.equal(change.reason?.code, 'permission-denied')
    // While any refused trip edit is in flight, the emulator may fail the rules' own
    // read of the trip and refuse the record too. The rules before the currency lock
    // do the same. Any other refusal is a bug, and a retry must succeed.
    if (record.status === 'rejected') {
      assert.match(String(record.reason), /Service call error\. Function: \[get\]/)
      await assertSucceeds(adders[round % 3](tripId))
    }
    assert.equal((await readTrip(tripId)).currency, 'INR')
  }
})

test('two admins racing, or an allowed edit racing an expense, behave as expected', async () => {
  await seed('admins')
  const results = await Promise.allSettled([saveForm(db('owner'), 'admins', { currency: 'USD' }), saveForm(db('admin'), 'admins', { currency: 'EUR' })])
  assert.deepEqual(results.map((result) => result.status), ['rejected', 'rejected'])
  await assertSucceeds(Promise.all([saveForm(db('owner'), 'admins', { description: 'Beach' }), addExpense('member', 'admins')]))
  assert.deepEqual([(await readTrip('admins')).description, (await readTrip('admins')).currency], ['Beach', 'INR'])
})

test('a change queued offline by an old app is refused when it finally arrives', async () => {
  await seed('queued')
  const phone = db('owner')
  await getDoc(doc(phone, 'trips', 'queued'))
  await disableNetwork(phone)
  const queued = saveForm(phone, 'queued', { currency: 'USD' }).then(() => 'saved', (error) => error.code)
  await addExpense('member', 'queued')
  await enableNetwork(phone)
  assert.equal(await queued, 'permission-denied')
  assert.equal((await readTrip('queued')).currency, 'INR')
})
