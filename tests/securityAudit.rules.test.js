// Firestore rules security regression suite (production-readiness audit).
// Runs only against the local emulator with a `demo-` project ID; it cannot
// reach production data. Every test seeds disposable documents.
import { readFile } from 'node:fs/promises'
import { after, before, test } from 'node:test'

import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing'
import {
  arrayUnion, collection, deleteDoc, doc, getDoc, getDocs, limit, query, serverTimestamp, setDoc, updateDoc, where,
} from 'firebase/firestore'

let environment

before(async () => {
  environment = await initializeTestEnvironment({
    projectId: 'demo-contri-security-audit',
    firestore: { rules: await readFile(new URL('../firestore.rules', import.meta.url), 'utf8') },
  })
})

after(async () => environment?.cleanup())

const ADMIN = 'audit-admin'
const MEMBER = 'audit-member'
const OUTSIDER = 'audit-outsider'

const googleToken = (email) => ({ email, email_verified: true, firebase: { sign_in_provider: 'google.com' } })
const guestToken = { firebase: { sign_in_provider: 'anonymous' } }

const db = (uid, token = googleToken(`${uid}@example.test`)) => environment.authenticatedContext(uid, token).firestore()
const anonDb = (uid) => environment.authenticatedContext(uid, guestToken).firestore()
const unauthDb = () => environment.unauthenticatedContext().firestore()

const memberEntry = (uid, role = 'member') => ({ uid, name: uid, email: `${uid}@example.test`, photoURL: '', role, upiId: '' })

const seedTrip = async (tripId, extra = {}) => {
  await environment.withSecurityRulesDisabled(async (context) => {
    const firestore = context.firestore()
    await setDoc(doc(firestore, 'trips', tripId), {
      name: 'Audit trip',
      currency: 'INR',
      createdBy: ADMIN,
      members: [memberEntry(ADMIN, 'admin'), memberEntry(MEMBER)],
      memberIds: [ADMIN, MEMBER],
      adminIds: [ADMIN],
      ...extra,
    })
    await setDoc(doc(firestore, 'trips', tripId, 'expenses', 'e1'), {
      title: 'Dinner', amount: 900, paidBy: ADMIN, createdBy: ADMIN, splitMode: 'equal',
      splitAmong: [{ uid: ADMIN, value: 1 }, { uid: MEMBER, value: 1 }],
    })
    await setDoc(doc(firestore, 'trips', tripId, 'settlements', 's1'), {
      from: MEMBER, to: ADMIN, amount: 450, method: 'cash', createdBy: ADMIN,
    })
    await setDoc(doc(firestore, 'trips', tripId, 'advances', 'a1'), {
      tripId, memberUid: MEMBER, amountPaise: 50000, recordedBy: ADMIN, paymentDate: '2026-01-01',
      reference: '', note: '', status: 'recorded', reversalOf: '', createdAt: new Date(),
    })
  })
}

const joinPayload = (uid, extra = {}) => ({
  members: arrayUnion(memberEntry(uid)),
  memberIds: arrayUnion(uid),
  updatedAt: serverTimestamp(),
  ...extra,
})

// ---------------------------------------------------------------- self-join

test('a legitimate self-join (invite link) still succeeds', async () => {
  await seedTrip('join-ok')
  await assertSucceeds(updateDoc(doc(db(OUTSIDER), 'trips', 'join-ok'), joinPayload(OUTSIDER)))
})

test('self-join cannot add settlementManagerIds (settlement privilege escalation)', async () => {
  await seedTrip('join-escalate-settlement')
  await assertFails(updateDoc(doc(db(OUTSIDER), 'trips', 'join-escalate-settlement'), joinPayload(OUTSIDER, {
    settlementManagerIds: [OUTSIDER],
  })))
})

test('self-join cannot grant itself receipt viewing or uploads', async () => {
  await seedTrip('join-escalate-receipts')
  const ref = doc(db(OUTSIDER), 'trips', 'join-escalate-receipts')
  await assertFails(updateDoc(ref, joinPayload(OUTSIDER, { receiptViewerIds: [OUTSIDER] })))
  await assertFails(updateDoc(ref, joinPayload(OUTSIDER, { allowMemberReceiptUploads: true })))
})

test('self-join cannot plant a clear-trip lock (denial of service on all writes)', async () => {
  await seedTrip('join-escalate-lock')
  await assertFails(updateDoc(doc(db(OUTSIDER), 'trips', 'join-escalate-lock'), joinPayload(OUTSIDER, {
    clearOperation: { ownerUid: OUTSIDER, operationId: 'x', lockedAt: serverTimestamp() },
  })))
})

test('self-join cannot join as admin or rewrite admin lists', async () => {
  await seedTrip('join-as-admin')
  const ref = doc(db(OUTSIDER), 'trips', 'join-as-admin')
  await assertFails(updateDoc(ref, {
    members: arrayUnion(memberEntry(OUTSIDER, 'admin')), memberIds: arrayUnion(OUTSIDER), updatedAt: serverTimestamp(),
  }))
  await assertFails(updateDoc(ref, joinPayload(OUTSIDER, { adminIds: [ADMIN, OUTSIDER] })))
})

test('a user cannot add someone else to a trip by self-join', async () => {
  await seedTrip('join-other')
  await assertFails(updateDoc(doc(db(OUTSIDER), 'trips', 'join-other'), joinPayload('victim')))
})

// ---------------------------------------------------------- user profiles

test('registered users cannot bulk-list every user profile', async () => {
  await environment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'users', 'profile-a'), { name: 'A', email: 'a@example.test', upiId: 'a@upi' })
    await setDoc(doc(context.firestore(), 'users', 'profile-b'), { name: 'B', email: 'b@example.test', upiId: 'b@upi' })
  })
  await assertFails(getDocs(collection(db(OUTSIDER), 'users')))
  await assertFails(getDocs(query(collection(db(OUTSIDER), 'users'), limit(50))))
})

test('registered users cannot query or read other user profiles at all', async () => {
  await environment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'users', 'lookup-target'), { name: 'T', email: 'target@example.test', upiId: 't@upi' })
  })
  // The former single-result email query is closed too; invites use /userLookup.
  await assertFails(getDocs(query(collection(db(OUTSIDER), 'users'), where('email', '==', 'target@example.test'), limit(1))))
  await assertFails(getDoc(doc(db(OUTSIDER), 'users', 'lookup-target')))
  await assertSucceeds(getDoc(doc(db('lookup-target'), 'users', 'lookup-target')))
})

test('guests and signed-out users cannot read other profiles', async () => {
  await environment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'users', 'private-profile'), { name: 'P', email: 'p@example.test' })
  })
  await assertFails(getDoc(doc(anonDb('guest-1'), 'users', 'private-profile')))
  await assertFails(getDoc(doc(unauthDb(), 'users', 'private-profile')))
  await assertFails(getDocs(query(collection(anonDb('guest-1'), 'users'), limit(1))))
})

test('users cannot write another user profile, notifications or device tokens', async () => {
  const attacker = db(OUTSIDER)
  await environment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'users', 'victim'), { name: 'V', email: 'v@example.test' })
    await setDoc(doc(context.firestore(), 'users', 'victim', 'notifications', 'n1'), { read: false, tripId: 'none' })
  })
  await assertFails(setDoc(doc(attacker, 'users', 'victim'), { name: 'pwned' }, { merge: true }))
  await assertFails(getDoc(doc(attacker, 'users', 'victim', 'notifications', 'n1')))
  await assertFails(updateDoc(doc(attacker, 'users', 'victim', 'notifications', 'n1'), { read: true }))
  await assertFails(deleteDoc(doc(attacker, 'users', 'victim', 'notifications', 'n1')))
  await assertFails(setDoc(doc(attacker, 'users', 'victim', 'deviceTokens', 't1'), {
    token: 'x'.repeat(40), platform: 'android', updatedAt: serverTimestamp(),
  }))
  await assertFails(getDocs(collection(attacker, 'users', 'victim', 'deviceTokens')))
  // Owners may list their own tokens (needed to remove them on account deletion).
  await assertSucceeds(getDocs(collection(db('victim'), 'users', 'victim', 'deviceTokens')))
})

test('users can delete only their own profile document', async () => {
  await environment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'users', 'registered-self'), { name: 'R' })
  })
  await assertFails(deleteDoc(doc(db(OUTSIDER), 'users', 'registered-self')))
  await assertSucceeds(deleteDoc(doc(db('registered-self'), 'users', 'registered-self')))
})

// ---------------------------------------------------------- trip isolation

test('outsiders cannot read a trip or any of its financial subcollections', async () => {
  await seedTrip('isolation')
  const outsider = db(OUTSIDER)
  await assertFails(getDoc(doc(outsider, 'trips', 'isolation')))
  for (const sub of ['expenses', 'settlements', 'advances', 'activity']) {
    await assertFails(getDocs(collection(outsider, 'trips', 'isolation', sub)))
  }
  await assertFails(getDoc(doc(outsider, 'trips', 'isolation', 'expenses', 'e1')))
  await assertFails(getDocs(collection(unauthDb(), 'trips')))
})

test('members cannot list trips they do not belong to', async () => {
  await seedTrip('isolation-list')
  await assertFails(getDocs(collection(db(OUTSIDER), 'trips')))
  await assertSucceeds(getDocs(query(collection(db(MEMBER), 'trips'), where('memberIds', 'array-contains', MEMBER))))
})

test('members cannot promote themselves or edit other members', async () => {
  await seedTrip('member-escalation')
  const ref = doc(db(MEMBER), 'trips', 'member-escalation')
  await assertFails(updateDoc(ref, { adminIds: [ADMIN, MEMBER], updatedAt: serverTimestamp() }))
  await assertFails(updateDoc(ref, {
    members: [memberEntry(ADMIN, 'admin'), memberEntry(MEMBER, 'admin')], updatedAt: serverTimestamp(),
  }))
  await assertFails(updateDoc(ref, {
    members: [{ ...memberEntry(ADMIN, 'admin'), upiId: 'attacker@upi' }, memberEntry(MEMBER)], updatedAt: serverTimestamp(),
  }))
  await assertFails(updateDoc(ref, { settlementManagerIds: [MEMBER], updatedAt: serverTimestamp() }))
  await assertFails(updateDoc(ref, { receiptViewerIds: [MEMBER], updatedAt: serverTimestamp() }))
  await assertFails(deleteDoc(ref))
})

test('trip creation cannot impersonate another creator', async () => {
  const attacker = db(OUTSIDER)
  await assertFails(setDoc(doc(attacker, 'trips', 'forged-trip'), {
    name: 'x', currency: 'INR', createdBy: 'victim', members: [memberEntry('victim', 'admin')],
    memberIds: ['victim'], adminIds: ['victim'], createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  }))
})

// ---------------------------------------------------------- financial records

test('members cannot edit or delete expenses, and cannot forge expense authorship', async () => {
  await seedTrip('expense-integrity')
  const member = db(MEMBER)
  await assertFails(updateDoc(doc(member, 'trips', 'expense-integrity', 'expenses', 'e1'), { amount: 1 }))
  await assertFails(deleteDoc(doc(member, 'trips', 'expense-integrity', 'expenses', 'e1')))
  await assertFails(setDoc(doc(member, 'trips', 'expense-integrity', 'expenses', 'forged'), {
    title: 'x', amount: 10, paidBy: ADMIN, createdBy: ADMIN, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  }))
  await assertFails(setDoc(doc(member, 'trips', 'expense-integrity', 'expenses', 'neg'), {
    title: 'x', amount: -10, paidBy: MEMBER, createdBy: MEMBER, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  }))
  await assertFails(setDoc(doc(member, 'trips', 'expense-integrity', 'expenses', 'outsider-payer'), {
    title: 'x', amount: 10, paidBy: OUTSIDER, createdBy: MEMBER, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  }))
  await assertFails(setDoc(doc(member, 'trips', 'expense-integrity', 'expenses', 'str-amount'), {
    title: 'x', amount: '10', paidBy: MEMBER, createdBy: MEMBER, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  }))
})

test('ordinary members cannot create, edit or delete settlements', async () => {
  await seedTrip('settlement-integrity')
  const member = db(MEMBER)
  await assertFails(setDoc(doc(member, 'trips', 'settlement-integrity', 'settlements', 'x'), {
    from: MEMBER, to: ADMIN, amount: 450, method: 'cash', createdBy: MEMBER, createdAt: serverTimestamp(),
  }))
  await assertFails(updateDoc(doc(member, 'trips', 'settlement-integrity', 'settlements', 's1'), {
    amount: 1, updatedAt: serverTimestamp(), updatedBy: MEMBER,
  }))
  await assertFails(deleteDoc(doc(member, 'trips', 'settlement-integrity', 'settlements', 's1')))
})

test('settlement managers cannot use a self-settlement or invalid method', async () => {
  await seedTrip('settlement-validation')
  const admin = db(ADMIN)
  await assertFails(setDoc(doc(admin, 'trips', 'settlement-validation', 'settlements', 'self'), {
    from: ADMIN, to: ADMIN, amount: 1, method: 'cash', createdBy: ADMIN, createdAt: serverTimestamp(),
  }))
  await assertFails(setDoc(doc(admin, 'trips', 'settlement-validation', 'settlements', 'method'), {
    from: MEMBER, to: ADMIN, amount: 1, method: 'crypto', createdBy: ADMIN, createdAt: serverTimestamp(),
  }))
})

test('members and guest admins cannot record advances', async () => {
  await seedTrip('advance-create')
  const advance = (uid) => ({
    tripId: 'advance-create', memberUid: MEMBER, amountPaise: 100, recordedBy: uid, paymentDate: '2026-01-01',
    createdAt: serverTimestamp(), reference: '', note: '', status: 'recorded', reversalOf: '',
  })
  await assertFails(setDoc(doc(db(MEMBER), 'trips', 'advance-create', 'advances', 'm'), advance(MEMBER)))
  await assertFails(setDoc(doc(anonDb(ADMIN), 'trips', 'advance-create', 'advances', 'g'), advance(ADMIN)))
  await assertFails(setDoc(doc(db(ADMIN), 'trips', 'advance-create', 'advances', 'float'), { ...advance(ADMIN), amountPaise: 1.5 }))
})

test('advances cannot be hard-deleted outside the clear-trip workflow', async () => {
  await seedTrip('advance-delete')
  await assertFails(deleteDoc(doc(db(MEMBER), 'trips', 'advance-delete', 'advances', 'a1')))
  // Advances are corrected through reversal records, not deletion.
  await assertFails(deleteDoc(doc(db(ADMIN), 'trips', 'advance-delete', 'advances', 'a1')))
})

test('the clear-trip lock owner can still delete advances', async () => {
  await seedTrip('advance-delete-clear', {
    clearOperation: { ownerUid: ADMIN, operationId: 'op-1', lockedAt: new Date() },
  })
  await assertSucceeds(deleteDoc(doc(db(ADMIN), 'trips', 'advance-delete-clear', 'advances', 'a1')))
})

test('a recorded advance cannot be silently edited', async () => {
  await seedTrip('advance-edit')
  await assertFails(updateDoc(doc(db(ADMIN), 'trips', 'advance-edit', 'advances', 'a1'), { amountPaise: 1 }))
})

// ---------------------------------------------------------- notifications

test('expense notifications cannot be forged for an expense the caller did not create', async () => {
  await seedTrip('notify-forge')
  await assertFails(setDoc(doc(db(MEMBER), 'users', ADMIN, 'notifications', 'notify-forge_e1'), {
    type: 'expense_created', tripId: 'notify-forge', tripName: 'Audit trip', expenseId: 'e1',
    recipientUid: ADMIN, actorUid: MEMBER, actorName: 'm', expenseTitle: 'Dinner', amount: 900,
    currency: 'INR', read: false, createdAt: serverTimestamp(),
  }))
  await assertFails(setDoc(doc(db(OUTSIDER), 'users', MEMBER, 'notifications', 'spam'), {
    type: 'expense_created', tripId: 'notify-forge', expenseId: 'e1', recipientUid: MEMBER, actorUid: OUTSIDER,
    read: false, createdAt: serverTimestamp(),
  }))
})

// ---------------------------------------------------------- server-only data

test('push delivery ledger is not readable or writable by clients', async () => {
  await assertFails(getDocs(collection(db(ADMIN), 'pushDeliveryEvents')))
  await assertFails(setDoc(doc(db(ADMIN), 'pushDeliveryEvents', 'x'), { status: 'completed' }))
})
