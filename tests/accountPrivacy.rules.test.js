// Emulator-only (`demo-` project) tests for the invite lookup index, Google
// account deletion, creator-based receipt authorization and activity/expense
// hardening. Disposable data only; no production project is reachable.
import { readFile } from 'node:fs/promises'
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'

import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing'
import { collection, deleteDoc, doc, getDoc, getDocs, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore'

import { findUserByLookupEmail, publishUserLookup, removeUserLookup } from '../src/lib/userLookup.js'
import {
  anonymizeMemberEntries, deleteRegisteredAccountData, DELETED_MEMBER_NAME, findAdminHandoverBlockers,
} from '../src/lib/accountDeletion.js'
import { canUploadTripReceipts, isVerifiedTripCreator } from '../src/lib/receiptPermissions.js'
import { assertCanUploadReceipt, assertAuthorizedCreator } from '../api/_lib/firebase.js'

let environment

before(async () => {
  environment = await initializeTestEnvironment({
    projectId: 'demo-contri-account-privacy',
    firestore: { rules: await readFile(new URL('../firestore.rules', import.meta.url), 'utf8') },
  })
})

after(async () => environment?.cleanup())

const google = (email, verified = true) => ({ email, email_verified: verified, firebase: { sign_in_provider: 'google.com' } })
const guest = { firebase: { sign_in_provider: 'anonymous' } }
const db = (uid, token) => environment.authenticatedContext(uid, token).firestore()
const userObject = (uid, email, extra = {}) => ({ uid, email, emailVerified: true, isAnonymous: false, displayName: uid, ...extra })
const entry = (uid, role = 'member') => ({ uid, name: `${uid} name`, email: `${uid}@example.test`, photoURL: 'https://x/p.png', role, upiId: `${uid}@upi` })

const seed = async (path, data) => environment.withSecurityRulesDisabled(async (context) => {
  await setDoc(doc(context.firestore(), ...path), data)
})
const read = async (path) => {
  let value
  await environment.withSecurityRulesDisabled(async (context) => {
    const snapshot = await getDoc(doc(context.firestore(), ...path))
    value = snapshot.exists() ? snapshot.data() : null
  })
  return value
}

// ------------------------------------------------------------ lookup index

test('a verified user can publish their own lookup entry and others can find it by exact email', async () => {
  const ownerDb = db('lk-owner', google('Owner@Example.test'))
  assert.equal(await publishUserLookup({ database: ownerDb, user: userObject('lk-owner', 'Owner@Example.test'), name: 'Owner' }), true)
  const stored = await read(['userLookup', 'owner@example.test'])
  assert.deepEqual(Object.keys(stored).sort(), ['name', 'photoURL', 'uid', 'updatedAt'])
  assert.equal(stored.uid, 'lk-owner')

  const finderDb = db('lk-finder', google('finder@example.test'))
  const found = await findUserByLookupEmail({ database: finderDb, email: '  OWNER@example.test ' })
  assert.deepEqual(found, { uid: 'lk-owner', name: 'Owner', email: 'owner@example.test' })
  assert.equal(await findUserByLookupEmail({ database: finderDb, email: 'nobody@example.test' }), null)
})

test('lookup entries cannot be listed, hijacked, spoofed or read by guests', async () => {
  await seed(['userLookup', 'victim@example.test'], { uid: 'lk-victim', name: 'Victim', photoURL: '', updatedAt: new Date() })
  const attacker = db('lk-attacker', google('attacker@example.test'))
  await assertFails(getDocs(collection(attacker, 'userLookup')))
  // Cannot claim someone else's email key or point an entry at another uid.
  await assertFails(setDoc(doc(attacker, 'userLookup', 'victim@example.test'), { uid: 'lk-attacker', name: 'x', photoURL: '', updatedAt: serverTimestamp() }))
  await assertFails(setDoc(doc(attacker, 'userLookup', 'attacker@example.test'), { uid: 'lk-victim', name: 'x', photoURL: '', updatedAt: serverTimestamp() }))
  await assertFails(deleteDoc(doc(attacker, 'userLookup', 'victim@example.test')))
  // No UPI ID or extra fields may be stored in the index.
  await assertFails(setDoc(doc(attacker, 'userLookup', 'attacker@example.test'), { uid: 'lk-attacker', name: 'x', photoURL: '', upiId: 'a@upi', updatedAt: serverTimestamp() }))
  // Unverified emails and guests cannot publish; guests cannot read.
  await assertFails(setDoc(doc(db('lk-unverified', google('unv@example.test', false)), 'userLookup', 'unv@example.test'), { uid: 'lk-unverified', name: 'x', photoURL: '', updatedAt: serverTimestamp() }))
  await assertFails(getDoc(doc(db('lk-guest', guest), 'userLookup', 'victim@example.test')))
  assert.equal(await publishUserLookup({ database: db('lk-guest', guest), user: { uid: 'lk-guest', isAnonymous: true } }), false)
})

test('a user can remove only their own lookup entry', async () => {
  const ownerDb = db('lk-remove', google('remove@example.test'))
  await publishUserLookup({ database: ownerDb, user: userObject('lk-remove', 'remove@example.test'), name: 'R' })
  assert.equal(await removeUserLookup({ database: ownerDb, user: userObject('lk-remove', 'remove@example.test') }), true)
  assert.equal(await read(['userLookup', 'remove@example.test']), null)
})

// ------------------------------------------------------- account deletion

const deletionTrip = (id, extra) => ({
  name: id, currency: 'INR', createdBy: 'del-admin',
  members: [entry('del-admin', 'admin'), entry('del-user'), entry('del-other')],
  memberIds: ['del-admin', 'del-user', 'del-other'], adminIds: ['del-admin'], ...extra,
})

test('admin handover blockers: sole admins with other members are blocked', () => {
  const trips = [
    { id: 'solo-admin', name: 'A', createdBy: 'u', memberIds: ['u', 'x'], adminIds: ['u'] },
    { id: 'co-admin', name: 'B', createdBy: 'u', memberIds: ['u', 'x'], adminIds: ['u', 'x'] },
    { id: 'creator-remains', name: 'C', createdBy: 'x', memberIds: ['u', 'x'], adminIds: ['u'] },
    { id: 'alone', name: 'D', createdBy: 'u', memberIds: ['u'], adminIds: ['u'] },
    { id: 'plain-member', name: 'E', createdBy: 'x', memberIds: ['u', 'x'], adminIds: ['x'] },
  ]
  assert.deepEqual(findAdminHandoverBlockers(trips, 'u'), [{ id: 'solo-admin', name: 'A' }])
})

test('anonymizing changes only the deleting member entry', () => {
  const members = [entry('a', 'admin'), entry('b')]
  const result = anonymizeMemberEntries(members, 'b')
  assert.deepEqual(result[0], members[0])
  assert.deepEqual(result[1], { uid: 'b', name: DELETED_MEMBER_NAME, email: '', role: 'member', upiId: '' })
})

test('Google account deletion removes personal data and preserves shared financial records', async () => {
  await seed(['trips', 'del-trip'], deletionTrip('del-trip'))
  await seed(['trips', 'del-trip', 'expenses', 'e1'], { title: 'Hotel', amount: 3000, paidBy: 'del-user', createdBy: 'del-user' })
  await seed(['trips', 'del-trip', 'settlements', 's1'], { from: 'del-user', to: 'del-admin', amount: 1000, method: 'upi', createdBy: 'del-admin' })
  await seed(['trips', 'del-trip', 'advances', 'a1'], { tripId: 'del-trip', memberUid: 'del-user', amountPaise: 50000, status: 'recorded' })
  await seed(['users', 'del-user'], { name: 'Del', email: 'del-user@example.test', upiId: 'del@upi' })
  await seed(['users', 'del-user', 'notifications', 'n1'], { read: false })
  await seed(['users', 'del-user', 'deviceTokens', 't1'], { token: 'x'.repeat(40), platform: 'android' })
  await seed(['users', 'del-other'], { name: 'Other', email: 'del-other@example.test' })
  await seed(['users', 'del-other', 'notifications', 'n1'], { read: false })
  await seed(['userLookup', 'del-user@example.test'], { uid: 'del-user', name: 'Del', photoURL: '', updatedAt: new Date() })

  const userDb = db('del-user', google('del-user@example.test'))
  const result = await deleteRegisteredAccountData({ database: userDb, user: userObject('del-user', 'del-user@example.test') })
  assert.equal(result.tripsAnonymized, 1)
  assert.equal(result.notificationsDeleted, 1)
  assert.equal(result.deviceTokensDeleted, 1)
  assert.equal(result.lookupDeleted, true)

  // Personal data gone
  assert.equal(await read(['users', 'del-user']), null)
  assert.equal(await read(['users', 'del-user', 'notifications', 'n1']), null)
  assert.equal(await read(['users', 'del-user', 'deviceTokens', 't1']), null)
  assert.equal(await read(['userLookup', 'del-user@example.test']), null)

  // Trip roster anonymised, membership and other members untouched
  const trip = await read(['trips', 'del-trip'])
  assert.deepEqual(trip.memberIds, ['del-admin', 'del-user', 'del-other'])
  assert.deepEqual(trip.adminIds, ['del-admin'])
  assert.deepEqual(trip.members[0], entry('del-admin', 'admin'))
  assert.deepEqual(trip.members[2], entry('del-other'))
  assert.deepEqual(trip.members[1], { uid: 'del-user', name: DELETED_MEMBER_NAME, email: '', role: 'member', upiId: '' })

  // Shared financial history and other users preserved
  assert.equal((await read(['trips', 'del-trip', 'expenses', 'e1'])).amount, 3000)
  assert.equal((await read(['trips', 'del-trip', 'settlements', 's1'])).amount, 1000)
  assert.equal((await read(['trips', 'del-trip', 'advances', 'a1'])).amountPaise, 50000)
  assert.ok(await read(['users', 'del-other']))
  assert.ok(await read(['users', 'del-other', 'notifications', 'n1']))

  // Idempotent retry
  const retry = await deleteRegisteredAccountData({ database: userDb, user: userObject('del-user', 'del-user@example.test') })
  assert.equal(retry.tripsAnonymized, 0)
})

test('account deletion refuses when it would leave a shared trip without an admin', async () => {
  await seed(['trips', 'del-sole-admin'], deletionTrip('del-sole-admin', { createdBy: 'sole', memberIds: ['sole', 'friend'], adminIds: ['sole'], members: [entry('sole', 'admin'), entry('friend')] }))
  await seed(['users', 'sole'], { name: 'Sole' })
  const soleDb = db('sole', google('sole@example.test'))
  await assert.rejects(
    deleteRegisteredAccountData({ database: soleDb, user: userObject('sole', 'sole@example.test') }),
    (error) => error.code === 'ACCOUNT_DELETION_ADMIN_HANDOVER_REQUIRED' && error.blockers[0].id === 'del-sole-admin',
  )
  assert.ok(await read(['users', 'sole']), 'nothing deleted when blocked')
  assert.equal((await read(['trips', 'del-sole-admin'])).members[0].name, 'sole name')
})

test('guests are routed to guest deletion, not the Google flow', async () => {
  await assert.rejects(deleteRegisteredAccountData({ database: db('g', guest), user: { uid: 'g', isAnonymous: true } }))
})

test('a member may clear but never replace their roster email, and cannot edit others', async () => {
  await seed(['trips', 'email-change'], deletionTrip('email-change'))
  const memberDb = db('del-user', google('del-user@example.test'))
  const base = (await read(['trips', 'email-change'])).members
  const withEmail = (email) => base.map((member) => (member.uid === 'del-user' ? { ...member, email } : member))
  await assertFails(updateDoc(doc(memberDb, 'trips', 'email-change'), { members: withEmail('spoof@example.test'), updatedAt: serverTimestamp() }))
  await assertFails(updateDoc(doc(memberDb, 'trips', 'email-change'), {
    members: anonymizeMemberEntries(base, 'del-other'), updatedAt: serverTimestamp(),
  }))
  await assertSucceeds(updateDoc(doc(memberDb, 'trips', 'email-change'), { members: withEmail(''), updatedAt: serverTimestamp() }))
})

// --------------------------------------------- receipt creator authorization

const receiptTrip = (createdBy) => ({
  name: 'R', currency: 'INR', createdBy, members: [entry(createdBy, 'admin'), entry('r-admin2', 'admin'), entry('r-member')],
  memberIds: [createdBy, 'r-admin2', 'r-member'], adminIds: [createdBy, 'r-admin2'],
})

test('any verified trip creator (not a hard-coded account) controls member receipt uploads', async () => {
  await seed(['trips', 'receipt-perm'], receiptTrip('r-creator'))
  const toggle = (firestore) => updateDoc(doc(firestore, 'trips', 'receipt-perm'), { allowMemberReceiptUploads: true, updatedAt: serverTimestamp() })
  await assertFails(toggle(db('r-creator', google('r-creator@example.test', false))))
  await assertFails(toggle(db('r-creator', guest)))
  await assertFails(toggle(db('r-admin2', google('r-admin2@example.test'))))
  await assertFails(toggle(db('r-member', google('r-member@example.test'))))
  await assertSucceeds(toggle(db('r-creator', google('r-creator@example.test'))))
})

test('server and client receipt checks use the verified-creator rule', () => {
  const trip = { createdBy: 'c', memberIds: ['c', 'm'], adminIds: ['c'], allowMemberReceiptUploads: false }
  const creator = { uid: 'c', email: 'anyone@example.test', emailVerified: true, isAnonymous: false }
  assert.equal(isVerifiedTripCreator(trip, creator), true)
  assert.equal(isVerifiedTripCreator(trip, { ...creator, emailVerified: false }), false)
  assert.equal(isVerifiedTripCreator(trip, { ...creator, isAnonymous: true }), false)
  assert.equal(canUploadTripReceipts(trip, creator), true)
  assert.equal(canUploadTripReceipts(trip, { uid: 'm', emailVerified: true, isAnonymous: false }), false)
  assert.doesNotThrow(() => assertCanUploadReceipt(trip, creator))
  assert.doesNotThrow(() => assertAuthorizedCreator(trip, creator))
  assert.throws(() => assertCanUploadReceipt(trip, { uid: 'm', emailVerified: true, isAnonymous: false }), /limited to the verified trip creator/)
  assert.throws(() => assertAuthorizedCreator(trip, { ...creator, emailVerified: false }))
  assert.throws(() => assertCanUploadReceipt(trip, { ...creator, isAnonymous: true }))
})

// ------------------------------------------------ activity & expense hardening

const activity = (uid, type, message, extra = {}) => ({
  type, actorUid: uid, actorName: uid, actorEmail: '', message, meta: {}, timestamp: serverTimestamp(), ...extra,
})

test('members cannot forge activity text, types or other members\' actions', async () => {
  await seed(['trips', 'act'], receiptTrip('act-admin'))
  const member = db('r-member', google('r-member@example.test'))
  const ref = (id) => doc(member, 'trips', 'act', 'activity', id)
  await assertSucceeds(setDoc(ref('ok'), activity('r-member', 'expense_created', '{actor} added {title} for {amount}.')))
  await assertFails(setDoc(ref('free-text'), activity('r-member', 'expense_created', 'Admin paid you ₹50,000.')))
  await assertFails(setDoc(ref('bad-type'), activity('r-member', 'admin_note', '{actor} joined the trip.')))
  await assertFails(setDoc(ref('member-settlement'), activity('r-member', 'settlement_created', '{actor} recorded a settlement from {from} to {to} for {amount}.')))
  await assertFails(setDoc(ref('member-delete'), activity('r-member', 'expense_deleted', '{actor} deleted {title}.')))
  await assertFails(setDoc(ref('spoof-actor'), activity('act-admin', 'expense_created', '{actor} added {title} for {amount}.')))
  await assertFails(setDoc(ref('old-time'), activity('r-member', 'expense_created', '{actor} added {title} for {amount}.', { timestamp: new Date(0) })))
  await assertFails(setDoc(ref('extra'), activity('r-member', 'expense_created', '{actor} added {title} for {amount}.', { injected: true })))
  const admin = db('act-admin', google('act-admin@example.test'))
  await assertSucceeds(setDoc(doc(admin, 'trips', 'act', 'activity', 'admin-settle'), activity('act-admin', 'settlement_created', '{actor} recorded a settlement from {from} to {to} for {amount}.')))
})

test('expense creation rejects absurd amounts and oversized payloads', async () => {
  await seed(['trips', 'exp-bounds'], receiptTrip('exp-admin'))
  const member = db('r-member', google('r-member@example.test'))
  const expense = (extra) => ({ title: 'x', amount: 10, category: 'Food', paidBy: 'r-member', splitMode: 'equal', splitAmong: [{ uid: 'r-member', value: 1 }], createdBy: 'r-member', createdAt: serverTimestamp(), updatedAt: serverTimestamp(), ...extra })
  const ref = (id) => doc(member, 'trips', 'exp-bounds', 'expenses', id)
  await assertSucceeds(setDoc(ref('ok'), expense({ amount: 1234.56, splitAmong: [{ uid: 'r-member', value: 1 }] })))
  await assertFails(setDoc(ref('huge'), expense({ amount: 1e300 })))
  await assertFails(setDoc(ref('title'), expense({ title: 'x'.repeat(501) })))
  await assertFails(setDoc(ref('split'), expense({ splitAmong: 'everyone' })))
})
