// Regressions from the December 2026 reliability audit against the real
// Firestore rules, in the local emulator with a `demo-` project only.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { after, before, test } from 'node:test'

import { initializeTestEnvironment } from '@firebase/rules-unit-testing'
import {
  collection, deleteDoc, doc, getDoc, getDocs, limit, onSnapshot, orderBy, query, runTransaction, serverTimestamp, setDoc, updateDoc, where,
} from 'firebase/firestore'

import { computeBalances } from '../src/lib/balances.js'
import {
  recordTripAdvanceInDatabase, replaceTripAdvanceInDatabase, reverseTripAdvanceInDatabase,
} from '../src/services/advanceWrites.js'
import { commitExpenseUpdate } from '../src/services/expenseUpdate.js'
import { syncTripMemberProfile } from '../src/services/memberProfiles.js'
import { clearNotificationsForTripFromDatabase } from '../src/services/notificationClearing.js'
import { commitCreateSettlement, commitDeleteSettlement, commitUpdateSettlement } from '../src/services/settlementWrites.js'
import { changeMemberRole, createTripDocument, deleteTripDocuments } from '../src/services/tripDocuments.js'

let environment
before(async () => {
  environment = await initializeTestEnvironment({
    projectId: 'demo-contri-reliability',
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
const roster = [['admin', 'admin'], ['second', 'admin'], ['member', 'member']]
const tripData = {
  name: 'Goa', currency: 'INR', createdBy: 'admin', memberIds: roster.map(([uid]) => uid), adminIds: ['admin', 'second'],
  members: roster.map(([uid, role]) => ({ uid, name: uid, email: '', role, upiId: '' })),
}
const expense = {
  title: 'Diesel', amount: 900, category: 'Diesel', paidBy: 'admin', date: '2026-12-10', note: '', splitMode: 'equal',
  splitAmong: [{ uid: 'admin', value: 1 }, { uid: 'member', value: 1 }], receiptURL: '', createdBy: 'admin',
}
const actor = { uid: 'admin', name: 'Admin', email: 'admin@example.test' }
const seed = (tripId, data = tripData) => asServer((server) => setDoc(doc(server, 'trips', tripId), data))
const put = (data, ...path) => asServer((server) => setDoc(doc(server, ...path), data))
const read = (...path) => asServer(async (server) => (await getDoc(doc(server, ...path))).data())
const list = (...path) => asServer(async (server) => (await getDocs(collection(server, ...path))).docs.map((item) => ({ id: item.id, ...item.data() })))

/** What the SDK does when the answer to a commit is lost: it runs the whole transaction again. */
const lostAnswer = async (database, update) => {
  await runTransaction(database, update)
  return runTransaction(database, update)
}
const settlement = { from: 'member', to: 'admin', amount: '450', method: 'upi', settledAt: '2026-12-10', note: '' }

test('settlements saved behind a lost answer succeed once, with one activity entry each', async () => {
  await seed('lost')
  const options = { database: db('admin'), tripId: 'lost', actor, currency: 'INR', run: lostAnswer }
  const { settlementId } = await commitCreateSettlement({ ...options, values: settlement })
  assert.equal((await list('trips', 'lost', 'settlements')).length, 1)
  const balances = computeBalances({ trip: tripData, settlements: await list('trips', 'lost', 'settlements') })
  assert.equal(balances.find((entry) => entry.uid === 'member').net, 450)

  await commitUpdateSettlement({ ...options, settlementId, base: { ...settlement, amount: 450 }, values: { ...settlement, amount: '400' } })
  assert.equal((await read('trips', 'lost', 'settlements', settlementId)).amount, 400)
  await commitDeleteSettlement({ ...options, settlementId })
  assert.deepEqual((await list('trips', 'lost', 'activity')).map((item) => item.type).sort(),
    ['settlement_created', 'settlement_deleted', 'settlement_updated'])
  await assert.rejects(commitDeleteSettlement({ ...options, settlementId }), /already removed/)
})

test('two people deleting one settlement log it once', async () => {
  await seed('both')
  await put({ ...settlement, amount: 450, createdBy: 'admin' }, 'trips', 'both', 'settlements', 's')
  const results = await Promise.allSettled(['admin', 'second'].map((uid) => commitDeleteSettlement({
    database: db(uid), tripId: 'both', settlementId: 's', actor: { uid, name: uid, email: `${uid}@example.test` },
  })))
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1)
  assert.equal((await list('trips', 'both', 'activity')).length, 1)
})

test('trips and advances are created once behind a lost answer', async () => {
  const database = db('admin')
  await createTripDocument({ database, values: { name: 'Once', currency: 'INR', description: '', emoji: '', startDate: '', endDate: '', budget: null }, actor, run: lostAnswer })
  assert.equal((await list('trips')).filter((trip) => trip.name === 'Once').length, 1)

  await seed('adv')
  const advance = { database, tripId: 'adv', actorUid: 'admin', memberIds: tripData.memberIds, currency: 'INR', run: lostAnswer }
  const values = { memberUid: 'member', amount: '500', paymentDate: '2026-12-10' }
  const first = await recordTripAdvanceInDatabase({ ...advance, values })
  assert.equal((await list('trips', 'adv', 'advances')).length, 1)
  const saved = async (id) => (await list('trips', 'adv', 'advances')).find((item) => item.id === id)
  const second = await replaceTripAdvanceInDatabase({ ...advance, advance: await saved(first), values: { ...values, amount: '600' } })
  await reverseTripAdvanceInDatabase({ ...advance, advance: await saved(second) })
  const all = await list('trips', 'adv', 'advances')
  assert.deepEqual(all.map((item) => item.status).sort(), ['reversal', 'reversal', 'reversed', 'reversed'])
})

test('an expense edit never overwrites a newer edit, revives a deleted expense, or drops receipts', async () => {
  await seed('edit')
  const base = { ...expense, receiptFiles: { f: { fileId: 'f' } } }
  await put(base, 'trips', 'edit', 'expenses', 'e')
  const save = (uid, amount, from = base, run) => commitExpenseUpdate({
    database: db(uid), tripId: 'edit', expenseId: 'e', base: from, run, actor: { uid, name: uid, email: `${uid}@example.test` },
    payload: {
      title: 'Diesel', amount, category: 'Diesel', paidBy: 'admin', date: '2026-12-10', note: '', splitMode: 'equal',
      splitAmong: expense.splitAmong, receiptURL: '', updatedAt: serverTimestamp(), updatedBy: uid,
    },
  })
  await save('admin', 1000, base, lostAnswer)
  await assert.rejects(save('second', 500), /Someone else changed this expense/)
  const current = await read('trips', 'edit', 'expenses', 'e')
  assert.equal(current.amount, 1000)
  assert.deepEqual(current.receiptFiles, base.receiptFiles)
  assert.equal((await list('trips', 'edit', 'activity')).length, 1)
  await asServer((server) => deleteDoc(doc(server, 'trips', 'edit', 'expenses', 'e')))
  await assert.rejects(save('second', 500, current), /already deleted/)
  assert.equal(await read('trips', 'edit', 'expenses', 'e'), undefined)
})

test('a settlement edit never overwrites a newer edit', async () => {
  await seed('settle')
  const base = { ...settlement, amount: 450, createdBy: 'admin' }
  await put(base, 'trips', 'settle', 'settlements', 's')
  const save = (amount) => commitUpdateSettlement({
    database: db('admin'), tripId: 'settle', settlementId: 's', base, actor, currency: 'INR', values: { ...settlement, amount },
  })
  await save('300')
  await assert.rejects(save('200'), /Someone else changed this settlement/)
  assert.equal((await read('trips', 'settle', 'settlements', 's')).amount, 300)
})

test('deleting a trip with advances removes everything, or nothing for a guest', async () => {
  const fill = async (tripId, data) => {
    await seed(tripId, data)
    await put(expense, 'trips', tripId, 'expenses', 'e')
    await put({ ...settlement, amount: 450 }, 'trips', tripId, 'settlements', 's')
    await put({ status: 'recorded', amountPaise: 100, memberUid: 'member' }, 'trips', tripId, 'advances', 'v')
    await put({ tripId, read: false }, 'users', 'member', 'notifications', `${tripId}_e`)
  }
  await fill('gone')
  await put({ tripId: 'elsewhere', read: false }, 'users', 'member', 'notifications', 'other')
  await assert.rejects(deleteTripDocuments({ database: db('member'), tripId: 'gone', uid: 'member' }))
  assert.equal((await list('trips', 'gone', 'expenses')).length, 1)
  await deleteTripDocuments({ database: db('admin'), tripId: 'gone', uid: 'admin' })
  assert.equal(await read('trips', 'gone'), undefined)
  for (const name of ['expenses', 'settlements', 'activity', 'advances']) assert.equal((await list('trips', 'gone', name)).length, 0, name)
  assert.deepEqual((await list('users', 'member', 'notifications')).map((item) => item.id), ['other'])

  await fill('guest', { ...tripData, createdBy: 'visitor', memberIds: ['visitor', 'member'], adminIds: ['visitor'] })
  await assert.rejects(deleteTripDocuments({ database: db('visitor', 'anonymous'), tripId: 'guest', uid: 'visitor', isGuest: true }), /signed in with Google/)
  assert.equal((await list('trips', 'guest', 'expenses')).length, 1, 'refused before anything was deleted')
})

test('a role change uses the current roster and keeps one admin', async () => {
  await seed('roles')
  const joined = { uid: 'late', name: 'Late', role: 'member' }
  await asServer((server) => updateDoc(doc(server, 'trips', 'roles'), { memberIds: [...tripData.memberIds, 'late'], members: [...tripData.members, joined] }))
  const change = (memberId, role) => changeMemberRole({ database: db('admin'), tripId: 'roles', memberId, role })
  await change('member', 'admin')
  const trip = await read('trips', 'roles')
  assert.deepEqual(trip.adminIds, ['admin', 'second', 'member'])
  assert.ok(trip.members.some((member) => member.uid === 'late'))
  await change('member', 'member')
  await change('second', 'member')
  await assert.rejects(change('admin', 'member'), /at least one admin/)
})

test('a profile change reaches every trip even when one refuses', async () => {
  await seed('busy', { ...tripData, memberIds: ['solo'], members: [{ uid: 'solo', name: 'Old', email: '', role: 'member', upiId: '', extra: 1 }] })
  await seed('open', { ...tripData, memberIds: ['solo'], members: [{ uid: 'solo', name: 'Old', email: '', role: 'member', upiId: '' }] })
  // "busy" has a field the rules do not let a member drop, so its update is refused.
  await assert.rejects(syncTripMemberProfile({ database: db('solo'), uid: 'solo', name: 'New', photoURL: '', upiId: '' }))
  assert.equal((await read('trips', 'open')).members[0].name, 'New')
  assert.equal((await read('trips', 'busy')).members[0].name, 'Old')
})

test('clearing notifications reaches both live queries before the answer, so nothing needs subtracting', async () => {
  for (const [id, tripId] of [['1', 'x'], ['2', 'x'], ['3', 'y']]) {
    await put({ tripId, read: false, createdAt: new Date(Number(id)) }, 'users', 'reader', 'notifications', id)
  }
  const database = db('reader')
  const ref = collection(database, 'users', 'reader', 'notifications')
  const seen = { list: null, unread: null }
  const ready = (target, name) => new Promise((resolve) => { stops.push(onSnapshot(target, (snapshot) => { seen[name] = snapshot.size; resolve() })) })
  const stops = []
  await Promise.all([ready(query(ref, orderBy('createdAt', 'desc'), limit(40)), 'list'), ready(query(ref, where('read', '==', false)), 'unread')])
  await clearNotificationsForTripFromDatabase({ uid: 'reader', tripId: 'x', database })
  assert.deepEqual(seen, { list: 1, unread: 1 })
  stops.forEach((stop) => stop())
})
