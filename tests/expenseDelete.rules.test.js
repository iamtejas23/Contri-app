// The delete transaction against the real Firestore rules, in the local emulator
// with a `demo-` project only.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { after, before, test } from 'node:test'

import { initializeTestEnvironment } from '@firebase/rules-unit-testing'
import { collection, deleteDoc, doc, getDoc, getDocs, setDoc, Timestamp, updateDoc } from 'firebase/firestore'

import { buildDashboardMetrics } from '../src/lib/balances.js'
import { createExpenseDeletions } from '../src/lib/expenseDeletions.js'
import { expenseFingerprint } from '../src/lib/expenseFingerprint.js'
import { createMemoryOutboxStorage } from '../src/lib/outboxStorage.js'
import { commitExpenseDeletion } from '../src/services/expenseDelete.js'

const ADMIN = 'del-admin'
const MEMBER = 'del-member'
let environment

before(async () => {
  environment = await initializeTestEnvironment({
    projectId: 'demo-contri-expense-delete',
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
const receipt = { provider: 'supabase', bucket: 'receipts', fileId: 'file-1', path: 'trips/x/file-1.jpg' }
const expenseData = (title, amount) => ({
  title, amount, category: 'Diesel', paidBy: ADMIN, createdBy: MEMBER, date: '2026-12-10',
  splitAmong: [{ uid: ADMIN, amount: amount / 2 }, { uid: MEMBER, amount: amount / 2 }],
  receiptFiles: { 'file-1': { ...receipt, uploadedAt: Timestamp.fromMillis(1_700_000_000_123) } },
  createdAt: Timestamp.fromMillis(1_700_000_000_000), updatedAt: Timestamp.fromMillis(1_700_000_000_000),
})
const tripData = { name: 'Goa', currency: 'INR', createdBy: ADMIN, memberIds: [ADMIN, MEMBER], adminIds: [ADMIN],
  members: [{ uid: ADMIN, name: 'Admin', role: 'admin' }, { uid: MEMBER, name: 'Member', role: 'member' }] }
const seed = (tripId) => asServer(async (server) => {
  await setDoc(doc(server, 'trips', tripId), tripData)
  await setDoc(doc(server, 'trips', tripId, 'expenses', 'diesel'), expenseData('Diesel', 900))
  await setDoc(doc(server, 'trips', tripId, 'expenses', 'toll'), expenseData('Toll', 100))
  await setDoc(doc(server, 'trips', tripId, 'activity', 'old'), { type: 'expense_created', message: 'kept' })
  await setDoc(doc(server, 'users', MEMBER, 'notifications', `${tripId}_diesel`), { expenseId: 'diesel' })
})
const list = (tripId, name) => asServer(async (server) => (await getDocs(collection(server, 'trips', tripId, name))).docs)
const readExpense = (tripId, id = 'diesel') => asServer(async (server) => (await getDoc(doc(server, 'trips', tripId, 'expenses', id))).data())
const deletions = async (tripId) => (await list(tripId, 'activity')).filter((item) => item.data().type === 'expense_deleted')

/** Built from what the admin's own client reads, like the app does. */
const recordFor = async (tripId, uid = ADMIN) => {
  const data = (await getDoc(doc(db(uid), 'trips', tripId, 'expenses', 'diesel'))).data()
  return { opId: `${uid}/${tripId}/diesel`, uid, tripId, expenseId: 'diesel', title: data.title, amount: data.amount, currency: 'INR',
    fingerprint: expenseFingerprint({ id: 'diesel', ...data }), actor: { uid, name: uid, email: `${uid}@example.test` }, activityId: `act-${tripId}` }
}
const commit = (record) => commitExpenseDeletion({ database: db(record.uid), record })

test('an admin deletion removes only that expense, logs it once, and leaves the rest alone', async () => {
  await seed('plain')
  const record = await recordFor('plain')
  const toll = expenseFingerprint(await readExpense('plain', 'toll'))
  assert.deepEqual(await commit(record), { outcome: 'deleted' })
  assert.equal(await readExpense('plain'), undefined)
  assert.equal(expenseFingerprint(await readExpense('plain', 'toll')), toll)
  const [entry] = await deletions('plain')
  assert.equal(entry.id, 'act-plain')
  assert.equal(entry.data().message, '{actor} deleted {title}.')
  assert.deepEqual(entry.data().meta, { title: 'Diesel', amount: 900, expenseId: 'diesel' })
  assert.equal((await list('plain', 'activity')).length, 2, 'earlier activity stays')
  assert.ok(await asServer(async (server) => (await getDoc(doc(server, 'users', MEMBER, 'notifications', 'plain_diesel'))).exists()))
  const left = (await list('plain', 'expenses')).map((item) => ({ id: item.id, ...item.data() }))
  assert.equal(buildDashboardMetrics({ trip: tripData, expenses: left, settlements: [], advances: [], currentUserId: ADMIN }).totalSpent, 100)
})

test('repeating or racing a deletion logs it once', async () => {
  await seed('repeat')
  const record = await recordFor('repeat')
  const results = await Promise.all([commit(record), commit(record)])
  assert.deepEqual(results.map((result) => result.outcome).sort(), ['deleted', 'gone'])
  assert.deepEqual(await commit(record), { outcome: 'gone' })
  assert.equal((await deletions('repeat')).length, 1)
})

test('members and demoted admins cannot delete, and nothing changes', async () => {
  await seed('roles')
  const before = expenseFingerprint(await readExpense('roles'))
  await assert.rejects(commit(await recordFor('roles', MEMBER)), { code: 'not-admin' })
  const record = await recordFor('roles')
  await asServer((server) => updateDoc(doc(server, 'trips', 'roles'), { createdBy: MEMBER, adminIds: [MEMBER], members: tripData.members.map((member) => ({ ...member, role: member.uid === MEMBER ? 'admin' : 'member' })) }))
  await assert.rejects(commit(record), { code: 'not-admin' })
  await asServer((server) => updateDoc(doc(server, 'trips', 'roles'), { memberIds: [MEMBER] }))
  await assert.rejects(commit(record), { code: 'trip-unavailable' })
  assert.equal(expenseFingerprint(await readExpense('roles')), before)
  assert.equal((await deletions('roles')).length, 0)
})

test('the rules themselves still refuse a member who skips the app', async () => {
  await seed('direct')
  await assert.rejects(deleteDoc(doc(db(MEMBER), 'trips', 'direct', 'expenses', 'diesel')), { code: 'permission-denied' })
  assert.ok(await readExpense('direct'))
})

test('an expense edited or given a receipt during the window is kept', async () => {
  for (const [tripId, change] of [
    ['edited', { amount: 950 }],
    ['receipt', { 'receiptFiles.file-2': { ...receipt, fileId: 'file-2' }, receiptAppendId: 'file-2' }],
  ]) {
    await seed(tripId)
    const record = await recordFor(tripId)
    await asServer((server) => updateDoc(doc(server, 'trips', tripId, 'expenses', 'diesel'), change))
    await assert.rejects(commit(record), { code: 'changed' })
    assert.ok(await readExpense(tripId))
    assert.equal((await deletions(tripId)).length, 0)
  }
})

test('a trip being cleared is retried later, and a deleted trip needs nothing more', async () => {
  await seed('clearing')
  const record = await recordFor('clearing')
  await asServer((server) => updateDoc(doc(server, 'trips', 'clearing'), { clearOperation: { ownerUid: MEMBER } }))
  await assert.rejects(commit(record), (error) => error.code === 'trip-clearing' && error.transient)
  assert.ok(await readExpense('clearing'))
  await asServer((server) => deleteDoc(doc(server, 'trips', 'clearing')))
  assert.deepEqual(await commit(record), { outcome: 'gone' })
})

test('the stored expense and its receipts are untouched through the window and after undo', async () => {
  await seed('undo')
  const before = await readExpense('undo')
  let commits = 0
  const queue = createExpenseDeletions({
    storage: createMemoryOutboxStorage(), createId: () => 'act-undo', getSessionUid: () => ADMIN, isOnline: () => true, isVisible: () => true,
    commit: (record) => { commits += 1; return commit(record) }, windowMs: 150,
  })
  await queue.setUser(ADMIN)
  const { opId, ...request } = await recordFor('undo')
  await queue.request(request)
  assert.deepEqual(await readExpense('undo'), before)
  assert.equal(queue.undo(opId), true)
  await new Promise((resolve) => { setTimeout(resolve, 400) })
  assert.equal(commits, 0)
  assert.deepEqual(await readExpense('undo'), before)
  assert.deepEqual(before.receiptFiles['file-1'].path, receipt.path)
  assert.equal((await deletions('undo')).length, 0)

  // The same request left alone does go through.
  await queue.request(request)
  for (let i = 0; i < 100 && queue.getSnapshot()[0]?.phase !== 'done'; i += 1) await new Promise((resolve) => { setTimeout(resolve, 50) })
  assert.equal(await readExpense('undo'), undefined)
  assert.equal((await deletions('undo')).length, 1)
})
