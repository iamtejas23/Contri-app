// The sync transaction against the real Firestore rules, in the local emulator
// with a `demo-` project only.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { after, before, test } from 'node:test'

import { initializeTestEnvironment } from '@firebase/rules-unit-testing'
import {
  collection, deleteDoc, doc, getDoc, getDocs, serverTimestamp, setDoc, updateDoc,
} from 'firebase/firestore'

import { commitOnline } from '../src/lib/onlineWrite.js'
import { syncExpenseEntry } from '../src/services/expenseSync.js'
import { buildCreateSettlementBatch } from '../src/services/settlementWrites.js'

const ADMIN = 'sync-admin'
const MEMBER = 'sync-member'
const OTHER = 'sync-other'
let environment

before(async () => {
  environment = await initializeTestEnvironment({
    projectId: 'demo-contri-expense-sync',
    firestore: { rules: await readFile(new URL('../firestore.rules', import.meta.url), 'utf8') },
  })
})
after(async () => environment?.cleanup())

const token = (uid) => ({ email: `${uid}@example.test`, email_verified: true, firebase: { sign_in_provider: 'google.com' } })
const db = (uid) => environment.authenticatedContext(uid, token(uid)).firestore()
const asServer = async (run) => {
  let result
  await environment.withSecurityRulesDisabled(async (context) => { result = await run(context.firestore()) })
  return result
}

const seedTrip = (tripId, extra = {}) => asServer(async (server) => {
  const memberIds = extra.memberIds || [ADMIN, MEMBER, OTHER]
  await setDoc(doc(server, 'trips', tripId), {
    name: 'Goa', currency: 'INR', createdBy: ADMIN, memberIds, adminIds: [ADMIN],
    members: memberIds.map((uid) => ({ uid, name: uid, role: uid === ADMIN ? 'admin' : 'member' })),
    ...extra,
  })
  await setDoc(doc(server, 'users', MEMBER), { name: 'Member', photoURL: 'https://example.test/current.png' })
})

const entryFor = (tripId, opId, { uid = MEMBER, values = {}, ...overrides } = {}) => ({
  opId,
  uid,
  tripId,
  tripName: 'Old trip name',
  currency: 'INR',
  actor: { uid, name: uid, email: `${uid}@example.test`, photoURL: 'https://example.test/stale.png' },
  values: {
    title: 'Diesel', amount: '900', category: 'Diesel', paidBy: uid, date: '2026-12-10', note: '', receiptURL: '',
    splitMode: 'equal', splitAmong: [ADMIN, MEMBER, OTHER].map((member) => ({ uid: member, value: 1 })), ...values,
  },
  ...overrides,
})
const sync = (entry) => syncExpenseEntry({ database: db(entry.uid), entry })
const tripDocs = (tripId, name) => asServer(async (server) => (await getDocs(collection(server, 'trips', tripId, name))).docs)

test('a queued expense syncs with rules satisfied, using current trip name, photo and members', async () => {
  await seedTrip('fresh')
  assert.equal((await sync(entryFor('fresh', 'op-fresh'))).outcome, 'created')
  const [expense] = await tripDocs('fresh', 'expenses')
  assert.equal(expense.id, 'op-fresh')
  assert.equal(expense.data().amount, 900)
  assert.equal(expense.data().createdBy, MEMBER)
  const notification = await asServer((server) => getDoc(doc(server, 'users', OTHER, 'notifications', 'fresh_op-fresh')))
  assert.equal(notification.data().tripName, 'Goa')
  assert.equal(notification.data().actorPhotoURL, 'https://example.test/current.png')
})

test('syncing the same operation again creates nothing new', async () => {
  await seedTrip('repeat')
  const entry = entryFor('repeat', 'op-repeat')
  await sync(entry)
  assert.deepEqual(await sync(entry), { outcome: 'duplicate', expenseExists: true, activityId: 'op-repeat' })
  assert.equal((await tripDocs('repeat', 'expenses')).length, 1)
  assert.equal((await tripDocs('repeat', 'activity')).length, 1)
})

test('simultaneous syncs of one operation save it once', async () => {
  await seedTrip('race')
  const entry = entryFor('race', 'op-race')
  const results = await Promise.all([sync(entry), sync(entry), sync(entry)])
  assert.equal(results.filter((result) => result.outcome === 'created').length, 1)
  assert.equal((await tripDocs('race', 'expenses')).length, 1)
  assert.equal((await tripDocs('race', 'activity')).length, 1)
})

test('a retry does not bring back an expense an admin has deleted', async () => {
  await seedTrip('deleted')
  const entry = entryFor('deleted', 'op-deleted')
  await sync(entry)
  await asServer((server) => deleteDoc(doc(server, 'trips', 'deleted', 'expenses', 'op-deleted')))
  assert.deepEqual(await sync(entry), { outcome: 'duplicate', expenseExists: false, activityId: 'op-deleted' })
  assert.equal((await tripDocs('deleted', 'expenses')).length, 0)
})

test('every split mode syncs', async () => {
  await seedTrip('splits')
  const split = (...values) => [ADMIN, MEMBER, OTHER].map((uid, index) => ({ uid, value: values[index] }))
  await sync(entryFor('splits', 'op-exact', { values: { splitMode: 'exact', splitAmong: split(100, 300, 500) } }))
  await sync(entryFor('splits', 'op-percent', { values: { splitMode: 'percentage', splitAmong: split(20, 30, 50) } }))
  await sync(entryFor('splits', 'op-shares', { values: { splitMode: 'shares', splitAmong: split(1, 2, 3) } }))
  assert.equal((await tripDocs('splits', 'expenses')).length, 3)
})

test('trip changes made while offline are reported as specific conflicts', async () => {
  const rejects = async (tripId, code, entry) => {
    await assert.rejects(sync(entry), (error) => error.code === code)
    assert.equal((await tripDocs(tripId, 'expenses')).length, 0)
  }
  await seedTrip('removed', { memberIds: [ADMIN, OTHER] })
  await rejects('removed', 'trip-unavailable', entryFor('removed', 'op'))
  await rejects('missing', 'trip-unavailable', entryFor('missing', 'op'))
  await seedTrip('currency', { currency: 'USD' })
  await rejects('currency', 'currency-changed', entryFor('currency', 'op'))
  await seedTrip('split-left', { memberIds: [ADMIN, MEMBER] })
  await rejects('split-left', 'split-member-left', entryFor('split-left', 'op'))
  await rejects('split-left', 'payer-left', entryFor('split-left', 'op', { uid: ADMIN, values: { paidBy: OTHER } }))
})

test('payer permission is checked against current admin rights', async () => {
  await seedTrip('payer')
  await assert.rejects(sync(entryFor('payer', 'op-member', { values: { paidBy: ADMIN } })), (error) => error.code === 'payer-not-allowed')
  await sync(entryFor('payer', 'op-admin', { uid: ADMIN, values: { paidBy: MEMBER } }))
  assert.equal((await tripDocs('payer', 'expenses'))[0].data().paidBy, MEMBER)
})

test('an expense waits while an admin clears the trip', async () => {
  await seedTrip('clearing', { clearOperation: { ownerUid: ADMIN, operationId: 'x', lockedAt: new Date() } })
  await assert.rejects(sync(entryFor('clearing', 'op')), (error) => error.code === 'trip-clearing' && error.transient)
  await asServer(async (server) => {
    const { deleteField } = await import('firebase/firestore')
    await updateDoc(doc(server, 'trips', 'clearing'), { clearOperation: deleteField() })
  })
  assert.equal((await sync(entryFor('clearing', 'op'))).outcome, 'created')
})

test('online-only writes commit once and pass the builder result through', async () => {
  await seedTrip('settle')
  const database = db(ADMIN)
  const { settlementId } = await commitOnline(database, (writer) => buildCreateSettlementBatch({
    database, tripId: 'settle', actor: { uid: ADMIN, name: 'Admin', email: '' }, writer,
    values: { from: MEMBER, to: ADMIN, amount: '50', method: 'cash', settledAt: '2026-12-10', note: '' },
  }))
  const settlements = await tripDocs('settle', 'settlements')
  assert.deepEqual(settlements.map((item) => item.id), [settlementId])
})

test('online-only writes are refused while offline instead of being queued', async (t) => {
  t.mock.getter(globalThis, 'navigator', () => ({ onLine: false }))
  let built = false
  await assert.rejects(commitOnline(db(ADMIN), (writer) => {
    built = true
    writer.set(doc(db(ADMIN), 'trips', 'never'), { updatedAt: serverTimestamp() })
  }), (error) => error.code === 'offline')
  assert.equal(built, false)
})
