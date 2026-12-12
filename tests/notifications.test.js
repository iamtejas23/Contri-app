import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { after, before, beforeEach, test } from 'node:test'
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing'
import { deleteApp, initializeApp } from 'firebase/app'
import {
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  getAuth,
  signInWithEmailAndPassword,
  signOut,
} from 'firebase/auth'
import {
  arrayUnion,
  collection,
  connectFirestoreEmulator,
  deleteDoc,
  doc,
  FieldPath,
  getDoc,
  getDocs,
  getFirestore,
  writeBatch,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore'

import { countUnreadNotifications, expenseNotificationId } from '../src/lib/notifications.js'
import { createNotificationArrivalDetector } from '../src/lib/notificationSound.js'
import { buildTripInviteLink, getTripIdFromInvite } from '../src/lib/invites.js'
import { getGooglePhotoURL, hasGoogleProvider } from '../src/lib/googleProfile.js'
import { addMemberToTrip } from '../src/lib/joinTrip.js'
import { computeBalances } from '../src/lib/balances.js'
import { sortRecordsByDate } from '../src/lib/date.js'
import { createGuestSession } from '../src/lib/guestAuth.js'
import { buildCreateExpenseBatch } from '../src/services/expenseWrites.js'
import {
  buildCreateSettlementBatch,
  buildDeleteSettlementBatch,
  buildUpdateSettlementBatch,
} from '../src/services/settlementWrites.js'
import {
  clearAllNotificationsFromDatabase as clearAllNotifications,
  clearNotificationsForTripFromDatabase as clearNotificationsForTrip,
  getConfirmedNotificationClearAction,
  getNotificationTrips,
} from '../src/services/notificationClearing.js'
import { createTripDocument, deleteTripDocuments } from '../src/services/tripDocuments.js'
import {
  recordTripAdvanceInDatabase,
  replaceTripAdvanceInDatabase,
  reverseTripAdvanceInDatabase,
} from '../src/services/advanceWrites.js'
import {
  acquireTripClearLock,
  clearTripDataFromDatabase,
  releaseTripClearLock,
} from '../src/services/clearTripData.js'
import { syncTripMemberProfile } from '../src/services/memberProfiles.js'
import {
  buildTripInvitationPreview,
  loadTripInvitationPreview,
  publishTripInvitationPreview,
} from '../src/services/tripInvitationPreview.js'

const projectId = 'demo-contri-notifications'
let environment

const actor = { uid: 'member-a', name: 'A Traveler', email: 'a@example.test' }
const tripId = 'trip-alpha'
const trip = {
  name: 'Coast weekend',
  currency: 'INR',
  memberIds: ['member-a', 'member-b', 'member-c'],
  members: [
    { uid: 'member-a', name: 'A Traveler', email: 'a@example.test', role: 'admin', upiId: '' },
    { uid: 'member-b', name: 'B Traveler', email: 'b@example.test', role: 'member', upiId: '' },
    { uid: 'member-c', name: 'C Traveler', email: 'c@example.test', role: 'member', upiId: '' },
  ],
  adminIds: ['member-a'],
  createdBy: 'member-a',
}
const expenseValues = {
  title: 'Lunch',
  amount: '1250.50',
  category: 'Food',
  paidBy: 'member-a',
  date: '2026-06-02',
  note: '',
  splitMode: 'equal',
  splitAmong: [{ uid: 'member-a', value: 1 }, { uid: 'member-b', value: 1 }],
  receiptURL: '',
}
const tripValues = {
  name: 'New weekend',
  description: '',
  emoji: '🏝️',
  startDate: '2026-06-02',
  endDate: '2026-06-04',
  currency: 'INR',
  budget: null,
}

before(async () => {
  environment = await initializeTestEnvironment({
    projectId,
    firestore: { rules: await readFile(new URL('../firestore.rules', import.meta.url), 'utf8') },
  })
})

after(async () => {
  await environment?.cleanup()
})

beforeEach(async () => {
  await environment.clearFirestore()
  await environment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'trips', tripId), trip)
  })
})

const createExpenseAsActor = async (extraWrite, memberIds = trip.memberIds) => {
  const database = environment.authenticatedContext(actor.uid, {
    name: actor.name,
    email: actor.email,
  }).firestore()
  const pending = buildCreateExpenseBatch({
    database,
    tripId,
    tripName: trip.name,
    memberIds,
    currency: trip.currency,
    values: expenseValues,
    actor,
  })
  extraWrite?.(pending, database)
  await assertSucceeds(pending.batch.commit())
  return { ...pending, database }
}

test('an authenticated account can create its own trip but cannot create for another owner', async () => {
  const database = environment.authenticatedContext(actor.uid, {
    name: actor.name,
    email: actor.email,
    firebase: { sign_in_provider: 'google.com' },
  }).firestore()

  const tripIdCreated = await assertSucceeds(createTripDocument({
    database,
    values: tripValues,
    actor,
  }))
  const createdTrip = await getDoc(doc(database, 'trips', tripIdCreated))
  assert.equal(createdTrip.data().createdBy, actor.uid)
  assert.deepEqual(createdTrip.data().memberIds, [actor.uid])
  assert.deepEqual(createdTrip.data().adminIds, [actor.uid])

  await assertFails(createTripDocument({
    database,
    values: tripValues,
    actor: { ...actor, uid: 'someone-else' },
  }))
})

test('trip admins can remove all trip subcollection documents and the parent trip', async () => {
  await environment.withSecurityRulesDisabled(async (context) => {
    const database = context.firestore()
    await setDoc(doc(database, 'trips', tripId, 'expenses', 'expense-old'), {
      title: 'Old expense', amount: 10, createdBy: actor.uid,
    })
    await setDoc(doc(database, 'trips', tripId, 'settlements', 'settlement-old'), {
      from: 'member-a', to: 'member-b', amount: 10, createdBy: actor.uid,
    })
    await setDoc(doc(database, 'trips', tripId, 'activity', 'activity-old'), {
      actorUid: actor.uid, message: 'Old activity',
    })
  })

  const memberDb = environment.authenticatedContext('member-c').firestore()
  await assertFails(deleteTripDocuments({ database: memberDb, tripId }))
  const adminDb = environment.authenticatedContext(actor.uid).firestore()
  await assertSucceeds(deleteTripDocuments({ database: adminDb, tripId }))
  assert.equal((await getDoc(doc(adminDb, 'trips', tripId))).exists(), false)
})

test('trip owner can clear only scoped trip records and notifications while preserving trip and membership', async () => {
  const database = environment.authenticatedContext(actor.uid).firestore()
  const otherTripId = 'trip-that-must-remain'
  await environment.withSecurityRulesDisabled(async (context) => {
    const adminDb = context.firestore()
    await Promise.all([
      setDoc(doc(adminDb, 'trips', tripId, 'expenses', 'expense-clear'), { title: 'Dinner', amount: 500, createdBy: actor.uid }),
      setDoc(doc(adminDb, 'trips', tripId, 'settlements', 'settlement-clear'), { from: 'member-a', to: 'member-b', amount: 100 }),
      setDoc(doc(adminDb, 'trips', tripId, 'activity', 'activity-clear'), { actorUid: actor.uid, type: 'expense_created' }),
      setDoc(doc(adminDb, 'trips', tripId, 'advances', 'advance-recorded'), {
        tripId, memberUid: 'member-b', amountPaise: 50000, recordedBy: actor.uid,
        paymentDate: '2026-06-01', status: 'recorded', reversalOf: '',
      }),
      setDoc(doc(adminDb, 'trips', tripId, 'advances', 'advance-reversed'), {
        tripId, memberUid: 'member-b', amountPaise: 10000, recordedBy: actor.uid,
        paymentDate: '2026-06-01', status: 'reversed', reversalOf: '', reversalId: 'advance-reversal',
      }),
      setDoc(doc(adminDb, 'trips', tripId, 'advances', 'advance-reversal'), {
        tripId, memberUid: 'member-b', amountPaise: 10000, recordedBy: actor.uid,
        paymentDate: '2026-06-01', status: 'reversal', reversalOf: 'advance-reversed',
      }),
      setDoc(doc(adminDb, 'trips', tripId, 'advances', 'advance-corrected'), {
        tripId, memberUid: 'member-c', amountPaise: 20000, recordedBy: actor.uid,
        paymentDate: '2026-06-02', status: 'recorded', reversalOf: '', replaces: 'advance-reversed',
      }),
      setDoc(doc(adminDb, 'trips', tripId, 'invitationPreview', 'current'), {
        tripId, tripName: trip.name, description: '', emoji: '🧳', startDate: '', endDate: '', memberCount: 3,
      }),
      updateDoc(doc(adminDb, 'trips', tripId), {
        receiptViewerIds: ['member-b'],
        settlementManagerIds: ['member-c'],
        allowMemberReceiptUploads: true,
      }),
      setDoc(doc(adminDb, 'trips', otherTripId, 'advances', 'keep-advance'), {
        tripId: otherTripId, memberUid: actor.uid, amountPaise: 1000, status: 'recorded', reversalOf: '',
      }),
      setDoc(doc(adminDb, 'users', 'member-a', 'notifications', 'same-trip-owner'), { tripId, tripName: trip.name }),
      setDoc(doc(adminDb, 'users', 'member-b', 'notifications', 'same-trip-member'), { tripId, tripName: trip.name }),
      setDoc(doc(adminDb, 'users', 'member-c', 'notifications', 'other-trip-user'), { tripId: otherTripId, tripName: 'Other' }),
      setDoc(doc(adminDb, 'users', 'member-a', 'notifications', 'legacy-no-trip-id'), { tripName: trip.name }),
      setDoc(doc(adminDb, 'trips', otherTripId), { ...trip, name: 'Other trip', memberIds: [actor.uid], members: [trip.members[0]] }),
      setDoc(doc(adminDb, 'trips', otherTripId, 'expenses', 'keep-expense'), { title: 'Other dinner', amount: 20 }),
      setDoc(doc(adminDb, 'trips', otherTripId, 'settlements', 'keep-settlement'), { from: actor.uid, to: 'member-b', amount: 10 }),
      setDoc(doc(adminDb, 'trips', otherTripId, 'activity', 'keep-activity'), { actorUid: actor.uid }),
    ])
  })

  const beforeTrip = await getDoc(doc(database, 'trips', tripId))
  const beforeData = beforeTrip.data()
  const result = await assertSucceeds(clearTripDataFromDatabase({ database, tripId, uid: actor.uid, operationId: 'clear-owner-run' }))
  assert.equal(result.deletedCount, 9)

  const afterTrip = await getDoc(doc(database, 'trips', tripId))
  assert.deepEqual(afterTrip.data(), beforeData)
  assert.deepEqual(afterTrip.data().memberIds, trip.memberIds)
  assert.deepEqual(afterTrip.data().adminIds, trip.adminIds)
  assert.deepEqual(afterTrip.data().members, trip.members)
  for (const collectionName of ['expenses', 'settlements', 'activity', 'advances']) {
    assert.equal((await getDocs(collection(database, 'trips', tripId, collectionName))).size, 0)
  }
  assert.equal(afterTrip.data().receiptViewerIds[0], 'member-b')
  assert.equal(afterTrip.data().settlementManagerIds[0], 'member-c')
  assert.equal(afterTrip.data().allowMemberReceiptUploads, true)
  assert.equal((await getDoc(doc(database, 'trips', tripId, 'invitationPreview', 'current'))).exists(), true)
  assert.equal((await getDoc(doc(database, 'trips', otherTripId, 'advances', 'keep-advance'))).exists(), true)
  assert.equal((await getDocs(query(collection(database, 'users', 'member-b', 'notifications'), where('tripId', '==', tripId)))).size, 0)
  assert.equal((await getDoc(doc(database, 'users', 'member-a', 'notifications', 'legacy-no-trip-id'))).exists(), true)
  let otherTripNotification
  await environment.withSecurityRulesDisabled(async (context) => {
    otherTripNotification = await getDoc(doc(context.firestore(), 'users', 'member-c', 'notifications', 'other-trip-user'))
  })
  assert.equal(otherTripNotification.exists(), true)
  assert.equal((await getDoc(doc(database, 'trips', otherTripId, 'expenses', 'keep-expense'))).exists(), true)
  assert.equal((await getDoc(doc(database, 'trips', otherTripId, 'settlements', 'keep-settlement'))).exists(), true)
  assert.equal((await getDoc(doc(database, 'trips', otherTripId, 'activity', 'keep-activity'))).exists(), true)
  assert.equal((await getDoc(doc(database, 'trips', otherTripId, 'advances', 'keep-advance'))).exists(), true)

  const repeatedClear = await assertSucceeds(clearTripDataFromDatabase({
    database,
    tripId,
    uid: actor.uid,
    operationId: 'clear-owner-repeat',
  }))
  assert.equal(repeatedClear.deletedCount, 0)

  const recreateExpense = buildCreateExpenseBatch({
    database,
    tripId,
    tripName: trip.name,
    memberIds: trip.memberIds,
    currency: trip.currency,
    values: expenseValues,
    actor,
  })
  await assertSucceeds(recreateExpense.batch.commit())
})

test('an explicitly listed trip admin can clear trip data', async () => {
  const secondAdminId = 'member-b'
  await environment.withSecurityRulesDisabled(async (context) => {
    await updateDoc(doc(context.firestore(), 'trips', tripId), {
      adminIds: ['member-a', secondAdminId],
      members: trip.members.map((member) => member.uid === secondAdminId ? { ...member, role: 'admin' } : member),
    })
    await setDoc(doc(context.firestore(), 'trips', tripId, 'expenses', 'admin-clear'), { title: 'Snack', amount: 5 })
  })
  const database = environment.authenticatedContext(secondAdminId).firestore()
  await assertSucceeds(clearTripDataFromDatabase({ database, tripId, uid: secondAdminId, operationId: 'clear-admin-run' }))
  const remainingTrip = await getDoc(doc(database, 'trips', tripId))
  assert.equal(remainingTrip.exists(), true)
  assert.ok(remainingTrip.data().memberIds.includes(secondAdminId))
  assert.ok(remainingTrip.data().adminIds.includes(secondAdminId))
})

test('members, guests, unauthenticated users and outsiders cannot start a trip clear', async () => {
  await environment.withSecurityRulesDisabled(async (context) => {
    await updateDoc(doc(context.firestore(), 'trips', tripId), {
      adminIds: ['member-a', 'unlisted-admin'],
      members: trip.members.map((member) => member.uid === 'member-c' ? { ...member, isGuest: true } : member),
    })
    await setDoc(doc(context.firestore(), 'trips', tripId, 'expenses', 'protected-expense'), {
      title: 'Protected', amount: 25, createdBy: actor.uid,
    })
  })
  const memberDb = environment.authenticatedContext('member-b').firestore()
  const guestDb = environment.authenticatedContext('member-c', {
    firebase: { sign_in_provider: 'anonymous' },
  }).firestore()
  const outsiderDb = environment.authenticatedContext('outside-trip').firestore()
  const unlistedAdminDb = environment.authenticatedContext('unlisted-admin').firestore()
  const unauthenticatedDb = environment.unauthenticatedContext().firestore()

  for (const [database, uid] of [
    [memberDb, 'member-b'],
    [guestDb, 'member-c'],
    [outsiderDb, 'outside-trip'],
    [unlistedAdminDb, 'unlisted-admin'],
    [unauthenticatedDb, 'outside-trip'],
  ]) {
    await assertFails(clearTripDataFromDatabase({ database, tripId, uid, operationId: `denied-${Math.random()}` }))
    await assertFails(deleteDoc(doc(database, 'trips', tripId, 'expenses', 'protected-expense')))
  }
  assert.equal((await getDoc(doc(memberDb, 'trips', tripId))).exists(), true)
})

test('clear lock prevents concurrent admin operations and financial writes until release', async () => {
  const secondAdminId = 'member-b'
  await environment.withSecurityRulesDisabled(async (context) => {
    await updateDoc(doc(context.firestore(), 'trips', tripId), {
      adminIds: ['member-a', secondAdminId],
      members: trip.members.map((member) => member.uid === secondAdminId ? { ...member, role: 'admin' } : member),
    })
  })
  const ownerDb = environment.authenticatedContext(actor.uid).firestore()
  const secondAdminDb = environment.authenticatedContext(secondAdminId).firestore()
  const lock = await assertSucceeds(acquireTripClearLock({ database: ownerDb, tripId, uid: actor.uid, operationId: 'active-clear' }))
  await assert.rejects(
    acquireTripClearLock({ database: secondAdminDb, tripId, uid: secondAdminId, operationId: 'parallel-clear' }),
    /already clearing this trip/,
  )
  await assertFails(updateDoc(doc(secondAdminDb, 'trips', tripId), {
    clearOperation: { ownerUid: secondAdminId, operationId: 'forged-parallel', lockedAt: serverTimestamp() },
  }))

  const expenseWrite = buildCreateExpenseBatch({
    database: ownerDb,
    tripId,
    tripName: trip.name,
    memberIds: trip.memberIds,
    currency: trip.currency,
    values: expenseValues,
    actor,
  })
  await assertFails(expenseWrite.batch.commit())
  await assertSucceeds(releaseTripClearLock({ database: ownerDb, tripRef: doc(ownerDb, 'trips', tripId), uid: actor.uid, operationId: lock.operationId }))
  const retryWrite = buildCreateExpenseBatch({
    database: ownerDb,
    tripId,
    tripName: trip.name,
    memberIds: trip.memberIds,
    currency: trip.currency,
    values: expenseValues,
    actor,
  })
  await assertSucceeds(retryWrite.batch.commit())
})

test('failed unauthorized clear never reports success or changes trip records', async () => {
  await environment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'trips', tripId, 'expenses', 'still-here'), { title: 'Safe', amount: 1 })
  })
  const memberDb = environment.authenticatedContext('member-b').firestore()
  await assertFails(clearTripDataFromDatabase({ database: memberDb, tripId, uid: 'member-b', operationId: 'member-cannot-clear' }))
  assert.equal((await getDoc(doc(memberDb, 'trips', tripId, 'expenses', 'still-here'))).exists(), true)
  assert.equal((await getDoc(doc(memberDb, 'trips', tripId))).data().clearOperation, undefined)
})

test('partial batch failure is reported, leaves members intact, and a retry safely finishes', async () => {
  await environment.withSecurityRulesDisabled(async (context) => {
    const database = context.firestore()
    const writes = Array.from({ length: 401 }, (_, index) => setDoc(
      doc(database, 'trips', tripId, 'expenses', `partial-${index}`),
      { title: `Expense ${index}`, amount: 1, createdBy: actor.uid },
    ))
    await Promise.all(writes)
  })
  const database = environment.authenticatedContext(actor.uid).firestore()
  let commitCount = 0
  await assert.rejects(
    clearTripDataFromDatabase({
      database,
      tripId,
      uid: actor.uid,
      operationId: 'clear-with-failure',
      commitBatch: async (batch) => {
        commitCount += 1
        if (commitCount === 2) throw new Error('Simulated temporary network failure.')
        await batch.commit()
      },
    }),
    /Simulated temporary network failure/,
  )
  assert.equal((await getDocs(collection(database, 'trips', tripId, 'expenses'))).size, 1)
  assert.equal((await getDoc(doc(database, 'trips', tripId))).exists(), true)
  assert.equal((await getDoc(doc(database, 'trips', tripId))).data().clearOperation, undefined)
  assert.equal((await getDoc(doc(database, 'trips', tripId))).data().memberIds.length, trip.memberIds.length)

  const retry = await assertSucceeds(clearTripDataFromDatabase({
    database,
    tripId,
    uid: actor.uid,
    operationId: 'clear-retry',
  }))
  assert.equal(retry.deletedCount, 1)
  assert.equal((await getDocs(collection(database, 'trips', tripId, 'expenses'))).size, 0)
})

test('legacy owner trips and child records without optional metadata remain readable and count toward balances', async () => {
  const legacyTripId = 'legacy-owner-trip'
  const legacyTrip = {
    name: 'Older coast weekend',
    currency: 'INR',
    createdBy: actor.uid,
    members: [
      { uid: actor.uid, name: actor.name, role: 'admin' },
      { uid: 'member-b', name: 'B Traveler', role: 'member' },
    ],
  }

  await environment.withSecurityRulesDisabled(async (context) => {
    const database = context.firestore()
    await setDoc(doc(database, 'trips', legacyTripId), legacyTrip)
    await setDoc(doc(database, 'trips', legacyTripId, 'expenses', 'expense-without-metadata'), {
      title: 'Old dinner',
      amount: 120,
      paidBy: actor.uid,
      splitMode: 'equal',
      splitAmong: [{ uid: actor.uid, value: 1 }, { uid: 'member-b', value: 1 }],
    })
    await setDoc(doc(database, 'trips', legacyTripId, 'settlements', 'settlement-without-metadata'), {
      from: 'member-b',
      to: actor.uid,
      amount: 60,
      method: 'upi',
    })
  })

  const database = environment.authenticatedContext(actor.uid).firestore()
  const storedTrip = await assertSucceeds(getDoc(doc(database, 'trips', legacyTripId)))
  assert.equal(storedTrip.data().members[0].isGuest, undefined)
  const ownedTrips = await assertSucceeds(getDocs(query(
    collection(database, 'trips'),
    where('createdBy', '==', actor.uid),
  )))
  assert.ok(ownedTrips.docs.some((item) => item.id === legacyTripId))

  const expenses = await assertSucceeds(getDocs(collection(database, 'trips', legacyTripId, 'expenses')))
  const settlements = await assertSucceeds(getDocs(collection(database, 'trips', legacyTripId, 'settlements')))
  assert.equal(expenses.size, 1)
  assert.equal(settlements.size, 1)
  assert.deepEqual(sortRecordsByDate(expenses.docs.map((item) => ({ id: item.id, ...item.data() })), ['date', 'createdAt']).map((item) => item.id), ['expense-without-metadata'])

  const balances = computeBalances({
    trip: storedTrip.data(),
    expenses: expenses.docs.map((item) => ({ id: item.id, ...item.data() })),
    settlements: settlements.docs.map((item) => ({ id: item.id, ...item.data() })),
  })
  assert.equal(balances.find((item) => item.uid === actor.uid).net, 0)
  assert.equal(balances.find((item) => item.uid === 'member-b').net, 0)
})

test('legacy guest ownership remains scoped to the authenticated guest UID', async () => {
  const legacyTripId = 'legacy-guest-trip'
  const guestUid = 'guest-owner'
  await environment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'trips', legacyTripId), {
      name: 'Guest legacy trip',
      currency: 'INR',
      createdBy: guestUid,
      members: [{ uid: guestUid, name: 'Guest owner', role: 'admin' }],
    })
  })

  const guestDb = environment.authenticatedContext(guestUid, {
    firebase: { sign_in_provider: 'anonymous' },
  }).firestore()
  await assertSucceeds(getDoc(doc(guestDb, 'trips', legacyTripId)))
  const outsiderDb = environment.authenticatedContext('unrelated-guest', {
    firebase: { sign_in_provider: 'anonymous' },
  }).firestore()
  await assertFails(getDoc(doc(outsiderDb, 'trips', legacyTripId)))
})

test('a joined member remains in trip queries after sign-out, sign-in, and fresh app sessions', async () => {
  const email = `membership-${Date.now()}-${Math.random().toString(36).slice(2)}@example.test`
  const password = 'EmulatorOnly123!'
  const apps = []
  let sessionNumber = 0
  const createSession = () => {
    const app = initializeApp({
      apiKey: 'demo-api-key',
      authDomain: `${projectId}.firebaseapp.com`,
      projectId,
      appId: `demo-${Date.now()}`,
    }, `membership-session-${Date.now()}-${sessionNumber++}`)
    apps.push(app)
    const auth = getAuth(app)
    const database = getFirestore(app)
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true })
    connectFirestoreEmulator(database, '127.0.0.1', 8080)
    return { app, auth, database }
  }

  try {
    const firstSession = createSession()
    const account = await createUserWithEmailAndPassword(firstSession.auth, email, password)
    const uid = account.user.uid
    const joinedMember = { uid, name: 'Persistent Traveler', email }

    await addMemberToTrip({ database: firstSession.database, tripId, member: joinedMember })
    await addMemberToTrip({ database: firstSession.database, tripId, member: joinedMember })
    assert.equal(firstSession.auth.currentUser.uid, uid)
    const joinedTrip = await getDoc(doc(firstSession.database, 'trips', tripId))
    assert.equal(joinedTrip.data().memberIds.includes(uid), true)

    const assertTripInList = async (database) => {
      const results = await assertSucceeds(getDocs(query(
        collection(database, 'trips'),
        where('memberIds', 'array-contains', uid),
      )))
      assert.ok(results.docs.some((item) => item.id === tripId))
      const storedTrip = await getDoc(doc(database, 'trips', tripId))
      assert.equal(storedTrip.data().memberIds.filter((id) => id === uid).length, 1)
      assert.equal(storedTrip.data().members.filter((item) => item.uid === uid).length, 1)
    }

    await assertTripInList(firstSession.database)
    await signOut(firstSession.auth)
    await signInWithEmailAndPassword(firstSession.auth, email, password)
    assert.equal(firstSession.auth.currentUser.uid, uid)
    await assertTripInList(firstSession.database)

    await deleteApp(firstSession.app)
    const secondSession = createSession()
    const restored = await signInWithEmailAndPassword(secondSession.auth, email, password)
    assert.equal(restored.user.uid, uid)
    await assertTripInList(secondSession.database)

    await addMemberToTrip({ database: secondSession.database, tripId, member: joinedMember })
    await assertTripInList(secondSession.database)

    const outsiderDb = environment.authenticatedContext('membership-outsider').firestore()
    await assertFails(getDoc(doc(outsiderDb, 'trips', tripId)))
  } finally {
    await Promise.all(apps.map((app) => deleteApp(app).catch(() => {})))
  }
})

test('trip metadata and member role updates are limited to admins and preserve membership ownership', async () => {
  const adminDb = environment.authenticatedContext(actor.uid).firestore()
  const memberDb = environment.authenticatedContext('member-c').firestore()

  await assertSucceeds(updateDoc(doc(adminDb, 'trips', tripId), {
    name: 'Updated coast weekend',
    updatedAt: serverTimestamp(),
  }))
  await assertFails(updateDoc(doc(memberDb, 'trips', tripId), {
    name: 'Unauthorized rename',
    updatedAt: serverTimestamp(),
  }))
  await assertFails(updateDoc(doc(adminDb, 'trips', tripId), {
    createdBy: 'member-b',
    updatedAt: serverTimestamp(),
  }))

  const nextMembers = trip.members.map((member) =>
    member.uid === 'member-b' ? { ...member, role: 'admin' } : member,
  )
  await assertSucceeds(updateDoc(doc(adminDb, 'trips', tripId), {
    members: nextMembers,
    adminIds: ['member-a', 'member-b'],
    updatedAt: serverTimestamp(),
  }))
  const escalatedMembers = nextMembers.map((member) =>
    member.uid === 'member-c' ? { ...member, role: 'admin' } : member,
  )
  await assertFails(updateDoc(doc(memberDb, 'trips', tripId), {
    members: escalatedMembers,
    adminIds: ['member-a', 'member-b', 'member-c'],
    updatedAt: serverTimestamp(),
  }))
})

test('only the verified (non-guest) trip creator can change receipt upload permissions', async () => {
  await environment.withSecurityRulesDisabled(async (context) => {
    await updateDoc(doc(context.firestore(), 'trips', tripId), {
      adminIds: ['member-a', 'member-b'],
    })
  })
  const verifiedCreatorDb = environment.authenticatedContext(actor.uid, {
    email: 'creator@example.test',
    email_verified: true,
  }).firestore()
  const ordinaryAdminDb = environment.authenticatedContext('member-b', {
    email: 'admin@example.test',
    email_verified: true,
  }).firestore()
  const memberDb = environment.authenticatedContext('member-c').firestore()
  const ref = doc(verifiedCreatorDb, 'trips', tripId)

  await assertSucceeds(updateDoc(ref, {
    allowMemberReceiptUploads: true,
    updatedAt: serverTimestamp(),
  }))
  await assertFails(updateDoc(doc(ordinaryAdminDb, 'trips', tripId), {
    allowMemberReceiptUploads: false,
    updatedAt: serverTimestamp(),
  }))
  await assertFails(updateDoc(doc(memberDb, 'trips', tripId), {
    allowMemberReceiptUploads: true,
    updatedAt: serverTimestamp(),
  }))
  await assertFails(updateDoc(doc(environment.authenticatedContext(actor.uid, {
    email: 'creator@example.test', email_verified: false,
  }).firestore(), 'trips', tripId), {
    allowMemberReceiptUploads: false,
    updatedAt: serverTimestamp(),
  }))
  // A guest session for the creator uid is refused even with a verified flag.
  await assertFails(updateDoc(doc(environment.authenticatedContext(actor.uid, {
    email: 'creator@example.test', email_verified: true, firebase: { sign_in_provider: 'anonymous' },
  }).firestore(), 'trips', tripId), {
    allowMemberReceiptUploads: false,
    updatedAt: serverTimestamp(),
  }))
  // Authorization follows trip ownership, not a specific hard-coded address.
  await assertSucceeds(updateDoc(doc(environment.authenticatedContext(actor.uid, {
    email: 'other@example.test', email_verified: true,
  }).firestore(), 'trips', tripId), {
    allowMemberReceiptUploads: true,
    updatedAt: serverTimestamp(),
  }))
  await assertFails(updateDoc(ref, {
    allowMemberReceiptUploads: false,
    name: 'Must not edit other trip settings here',
    updatedAt: serverTimestamp(),
  }))
})

test('only a trip admin can grant or revoke receipt viewing and members cannot grant it to themselves', async () => {
  const memberDb = environment.authenticatedContext('member-b').firestore()
  await assertFails(updateDoc(doc(memberDb, 'trips', tripId), {
    receiptViewerIds: ['member-b'],
    updatedAt: serverTimestamp(),
  }))

  const adminDb = environment.authenticatedContext(actor.uid).firestore()
  const tripRef = doc(adminDb, 'trips', tripId)
  await assertSucceeds(updateDoc(tripRef, {
    receiptViewerIds: ['member-b'],
    updatedAt: serverTimestamp(),
  }))
  assert.equal((await getDoc(tripRef)).data().allowMemberReceiptUploads, undefined)
  await assertFails(updateDoc(tripRef, {
    receiptViewerIds: ['not-a-member'],
    updatedAt: serverTimestamp(),
  }))
  await assertFails(updateDoc(tripRef, {
    receiptViewerIds: ['member-c'],
    name: 'Must not edit other trip settings here',
    updatedAt: serverTimestamp(),
  }))
  await assertSucceeds(updateDoc(tripRef, {
    receiptViewerIds: [],
    updatedAt: serverTimestamp(),
  }))

  await environment.withSecurityRulesDisabled(async (context) => {
    await updateDoc(doc(context.firestore(), 'trips', tripId), {
      adminIds: ['member-a', 'member-c'],
      members: trip.members.map((member) => member.uid === 'member-c' ? { ...member, role: 'admin' } : member),
    })
  })
  const secondaryAdminDb = environment.authenticatedContext('member-c').firestore()
  await assertSucceeds(updateDoc(doc(secondaryAdminDb, 'trips', tripId), {
    receiptViewerIds: ['member-b'],
    updatedAt: serverTimestamp(),
  }))
  await assertFails(updateDoc(doc(memberDb, 'trips', tripId), {
    receiptViewerIds: ['member-b', 'member-c'],
    updatedAt: serverTimestamp(),
  }))
  await environment.withSecurityRulesDisabled(async (context) => {
    await updateDoc(doc(context.firestore(), 'trips', tripId), {
      adminIds: ['member-a'],
      members: trip.members,
      receiptViewerIds: [],
    })
  })
})

test('a trip admin can grant and revoke receipt viewing for an active guest member', async () => {
  const guestUid = 'guest-viewer'
  await environment.withSecurityRulesDisabled(async (context) => {
    await updateDoc(doc(context.firestore(), 'trips', tripId), {
      memberIds: [...trip.memberIds, guestUid],
      members: [...trip.members, { uid: guestUid, name: 'Guest', role: 'member', isGuest: true }],
      receiptViewerIds: [],
    })
  })
  const adminDb = environment.authenticatedContext(actor.uid).firestore()
  const tripRef = doc(adminDb, 'trips', tripId)
  await assertSucceeds(updateDoc(tripRef, {
    receiptViewerIds: [guestUid],
    updatedAt: serverTimestamp(),
  }))
  assert.deepEqual((await getDoc(tripRef)).data().receiptViewerIds, [guestUid])
  await assertSucceeds(updateDoc(tripRef, {
    receiptViewerIds: [],
    updatedAt: serverTimestamp(),
  }))
  assert.deepEqual((await getDoc(tripRef)).data().receiptViewerIds, [])
  await environment.withSecurityRulesDisabled(async (context) => {
    await updateDoc(doc(context.firestore(), 'trips', tripId), {
      memberIds: trip.memberIds,
      members: trip.members,
      receiptViewerIds: [],
    })
  })
})

test('users (including guests) can delete only their own profile and cannot delete shared trips', async () => {
  await environment.withSecurityRulesDisabled(async (context) => {
    const database = context.firestore()
    await setDoc(doc(database, 'users', 'guest-delete'), { name: 'Guest', isGuest: true })
    await setDoc(doc(database, 'users', 'guest-delete', 'notifications', 'own-note'), { tripId, read: false })
    await setDoc(doc(database, 'users', 'kept-user'), { name: 'Kept' })
    await setDoc(doc(database, 'users', 'kept-user', 'notifications', 'kept-note'), { tripId, read: false })
    await setDoc(doc(database, 'trips', 'guest-owned-trip'), {
      ...trip,
      createdBy: 'guest-delete',
      memberIds: ['guest-delete', 'member-a'],
      adminIds: ['guest-delete'],
    })
    await setDoc(doc(database, 'trips', 'guest-owned-trip', 'expenses', 'guest-expense'), {
      title: 'Shared dinner', amount: 40, receiptURL: 'https://ik.imagekit.io/legacy/receipt.jpg',
      receiptFiles: { file: { provider: 'supabase', bucket: 'contri-receipts', fileId: 'file' } },
    })
    await setDoc(doc(database, 'trips', 'guest-owned-trip', 'settlements', 'guest-settlement'), {
      from: 'member-a', to: 'guest-delete', amount: 10, method: 'cash',
    })
  })

  const guestDb = environment.authenticatedContext('guest-delete', {
    firebase: { sign_in_provider: 'anonymous' },
  }).firestore()
  const memberDb = environment.authenticatedContext('member-a').firestore()
  await assertSucceeds(deleteDoc(doc(guestDb, 'users', 'guest-delete', 'notifications', 'own-note')))
  await assertSucceeds(deleteDoc(doc(guestDb, 'users', 'guest-delete')))
  await assertFails(deleteDoc(doc(guestDb, 'users', 'kept-user')))
  await assertFails(deleteDoc(doc(memberDb, 'users', 'kept-user')))
  await assertFails(deleteDoc(doc(guestDb, 'trips', tripId)))
  await assertFails(deleteDoc(doc(guestDb, 'users', 'kept-user', 'notifications', 'kept-note')))

  await environment.withSecurityRulesDisabled(async (context) => {
    const database = context.firestore()
    assert.equal((await getDoc(doc(database, 'users', 'kept-user'))).data().name, 'Kept')
    assert.equal((await getDoc(doc(database, 'users', 'kept-user', 'notifications', 'kept-note'))).exists(), true)
    const ownedTrip = await getDoc(doc(database, 'trips', 'guest-owned-trip'))
    assert.equal(ownedTrip.data().createdBy, 'guest-delete')
    const expense = await getDoc(doc(database, 'trips', 'guest-owned-trip', 'expenses', 'guest-expense'))
    assert.equal(expense.data().title, 'Shared dinner')
    assert.equal(expense.data().amount, 40)
    assert.equal(expense.data().receiptURL, 'https://ik.imagekit.io/legacy/receipt.jpg')
    assert.equal(expense.data().receiptFiles.file.bucket, 'contri-receipts')
    assert.equal((await getDoc(doc(database, 'trips', 'guest-owned-trip', 'settlements', 'guest-settlement'))).data().amount, 10)
  })
})

test('only an admin can add an existing authenticated member to a trip', async () => {
  const invitedMember = {
    uid: 'member-new',
    name: 'New Traveler',
    email: 'new@example.test',
    role: 'member',
    upiId: '',
  }
  const adminDb = environment.authenticatedContext(actor.uid).firestore()
  await assertSucceeds(updateDoc(doc(adminDb, 'trips', tripId), {
    members: arrayUnion(invitedMember),
    memberIds: arrayUnion(invitedMember.uid),
    updatedAt: serverTimestamp(),
  }))

  const memberDb = environment.authenticatedContext('member-b').firestore()
  const forgedInvite = { ...invitedMember, uid: 'member-forged' }
  await assertFails(updateDoc(doc(memberDb, 'trips', tripId), {
    members: arrayUnion(forgedInvite),
    memberIds: arrayUnion(forgedInvite.uid),
    updatedAt: serverTimestamp(),
  }))
})

test('a trip member cannot create an expense attributed to another account', async () => {
  const database = environment.authenticatedContext('member-b').firestore()
  await assertFails(setDoc(doc(database, 'trips', tripId, 'expenses', 'forged-expense'), {
    title: 'Forged',
    amount: 25,
    category: 'Food',
    paidBy: 'member-b',
    createdBy: 'member-a',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }))
})

test('a trip member can update only their own embedded profile details', async () => {
  const memberDb = environment.authenticatedContext('member-b').firestore()
  const nextMembers = trip.members.map((member) =>
    member.uid === 'member-b' ? { ...member, name: 'Updated B', upiId: 'b@upi' } : member,
  )

  await assertSucceeds(updateDoc(doc(memberDb, 'trips', tripId), {
    members: nextMembers,
    updatedAt: serverTimestamp(),
  }))

  const forgedMembers = nextMembers.map((member) =>
    member.uid === 'member-a' ? { ...member, name: 'Forged admin name' } : member,
  )
  await assertFails(updateDoc(doc(memberDb, 'trips', tripId), {
    members: forgedMembers,
    updatedAt: serverTimestamp(),
  }))
})

test('settlement creation is admin-only and ties the settlement to the authenticated actor', async () => {
  const values = {
    from: 'member-b',
    to: 'member-a',
    amount: '200',
    method: 'upi',
    settledAt: '2026-06-03',
    note: 'UPI payment',
  }
  const adminDb = environment.authenticatedContext(actor.uid).firestore()
  const adminBatch = buildCreateSettlementBatch({
    database: adminDb, tripId, values, actor,
  })
  await assertSucceeds(adminBatch.batch.commit())
  const settlement = await getDoc(doc(adminDb, 'trips', tripId, 'settlements', adminBatch.settlementId))
  assert.equal(settlement.data().createdBy, actor.uid)
  assert.equal(settlement.data().amount, 200)

  const memberDb = environment.authenticatedContext('member-b').firestore()
  const memberBatch = buildCreateSettlementBatch({
    database: memberDb,
    tripId,
    values,
    actor: { ...actor, uid: 'member-b' },
  })
  await assertFails(memberBatch.batch.commit())
})

test('settlement permissions default to denied for members and existing records remain readable', async () => {
  const legacySettlement = { from: 'member-b', to: 'member-a', amount: 75, method: 'upi', settledAt: '2026-06-03' }
  await environment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'trips', tripId, 'settlements', 'legacy-settlement'), legacySettlement)
  })

  const memberDb = environment.authenticatedContext('member-b').firestore()
  const settlementRef = doc(memberDb, 'trips', tripId, 'settlements', 'legacy-settlement')
  const read = await assertSucceeds(getDoc(settlementRef))
  assert.deepEqual(read.data(), legacySettlement)
  await assertFails(updateDoc(settlementRef, { amount: 80 }))
  await assertFails(updateDoc(settlementRef, { status: 'confirmed' }))
  await assertFails(deleteDoc(settlementRef))

  const unauthorizedBatch = buildCreateSettlementBatch({
    database: memberDb,
    tripId,
    values: { from: 'member-b', to: 'member-a', amount: '25', method: 'cash', settledAt: '2026-06-03' },
    actor: { ...actor, uid: 'member-b' },
  })
  await assertFails(unauthorizedBatch.batch.commit())
})

test('trip admin can grant and revoke settlement access; granted member access is immediate', async () => {
  const adminDb = environment.authenticatedContext(actor.uid).firestore()
  const memberDb = environment.authenticatedContext('member-b').firestore()
  const tripRef = doc(adminDb, 'trips', tripId)
  await assertSucceeds(updateDoc(tripRef, {
    settlementManagerIds: ['member-b'],
    updatedAt: serverTimestamp(),
  }))

  const create = buildCreateSettlementBatch({
    database: memberDb,
    tripId,
    values: { from: 'member-b', to: 'member-a', amount: '25', method: 'cash', settledAt: '2026-06-03' },
    actor: { ...actor, uid: 'member-b', name: 'B Traveler' },
  })
  await assertSucceeds(create.batch.commit())

  const settlementRef = doc(memberDb, 'trips', tripId, 'settlements', create.settlementId)
  const update = buildUpdateSettlementBatch({
    database: memberDb,
    tripId,
    settlementId: create.settlementId,
    values: { from: 'member-b', to: 'member-a', amount: '30', method: 'upi', settledAt: '2026-06-04', note: 'Corrected amount' },
    actor: { ...actor, uid: 'member-b', name: 'B Traveler' },
  })
  await assertSucceeds(update.batch.commit())
  assert.equal((await getDoc(settlementRef)).data().amount, 30)

  const updated = (await getDoc(settlementRef)).data()
  const remove = buildDeleteSettlementBatch({
    database: memberDb,
    tripId,
    settlementId: create.settlementId,
    settlement: updated,
    actor: { ...actor, uid: 'member-b', name: 'B Traveler' },
  })
  await assertSucceeds(remove.batch.commit())
  assert.equal((await getDoc(settlementRef)).exists(), false)

  await assertSucceeds(updateDoc(tripRef, {
    settlementManagerIds: [],
    updatedAt: serverTimestamp(),
  }))
  const revokedCreate = buildCreateSettlementBatch({
    database: memberDb,
    tripId,
    values: { from: 'member-b', to: 'member-a', amount: '25', method: 'cash', settledAt: '2026-06-03' },
    actor: { ...actor, uid: 'member-b' },
  })
  await assertFails(revokedCreate.batch.commit())
  await environment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'trips', tripId, 'settlements', 'after-revoke'), {
      from: 'member-b', to: 'member-a', amount: 10, method: 'cash', settledAt: '2026-06-03',
    })
  })
  const revokedSettlementRef = doc(memberDb, 'trips', tripId, 'settlements', 'after-revoke')
  await assertFails(updateDoc(revokedSettlementRef, {
    amount: 15,
    updatedAt: serverTimestamp(),
  }))
  await assertFails(deleteDoc(revokedSettlementRef))
})

test('only trip admins can grant settlement access and the creator retains access', async () => {
  const memberDb = environment.authenticatedContext('member-b').firestore()
  await assertFails(updateDoc(doc(memberDb, 'trips', tripId), {
    settlementManagerIds: ['member-b'],
    updatedAt: serverTimestamp(),
  }))

  const creatorDb = environment.authenticatedContext(actor.uid).firestore()
  await assertSucceeds(updateDoc(doc(creatorDb, 'trips', tripId), {
    settlementManagerIds: ['member-b'],
    updatedAt: serverTimestamp(),
  }))
  await assertSucceeds(updateDoc(doc(creatorDb, 'trips', tripId), {
    settlementManagerIds: [],
    updatedAt: serverTimestamp(),
  }))
  const ownerSettlement = buildCreateSettlementBatch({
    database: creatorDb,
    tripId,
    values: { from: 'member-b', to: 'member-a', amount: '10', method: 'upi', settledAt: '2026-06-03' },
    actor,
  })
  await assertSucceeds(ownerSettlement.batch.commit())
})

test('a guest or non-member cannot manage settlements unless the trip admin explicitly grants access', async () => {
  const guestUid = 'settlement-guest'
  await environment.withSecurityRulesDisabled(async (context) => {
    await updateDoc(doc(context.firestore(), 'trips', tripId), {
      memberIds: [...trip.memberIds, guestUid],
      members: [...trip.members, { uid: guestUid, name: 'Guest', role: 'member', isGuest: true }],
    })
  })
  const guestDb = environment.authenticatedContext(guestUid, {
    firebase: { sign_in_provider: 'anonymous' },
  }).firestore()
  const outsiderDb = environment.authenticatedContext('not-a-trip-member').firestore()
  const values = { from: guestUid, to: 'member-a', amount: '10', method: 'cash', settledAt: '2026-06-03' }
  await assertFails(buildCreateSettlementBatch({
    database: guestDb, tripId, values, actor: { ...actor, uid: guestUid },
  }).batch.commit())
  await assertFails(buildCreateSettlementBatch({
    database: outsiderDb,
    tripId,
    values: { ...values, from: 'member-b' },
    actor: { ...actor, uid: 'not-a-trip-member' },
  }).batch.commit())
  await assertFails(getDoc(doc(outsiderDb, 'trips', tripId, 'settlements', 'missing')))

  const adminDb = environment.authenticatedContext(actor.uid).firestore()
  await assertSucceeds(updateDoc(doc(adminDb, 'trips', tripId), {
    settlementManagerIds: [guestUid],
    updatedAt: serverTimestamp(),
  }))
  await assertSucceeds(buildCreateSettlementBatch({
    database: guestDb, tripId, values, actor: { ...actor, uid: guestUid, name: 'Guest' },
  }).batch.commit())
})

test('a secondary trip admin can grant access without granting trip administration', async () => {
  await environment.withSecurityRulesDisabled(async (context) => {
    const adminTrip = {
      ...trip,
      adminIds: ['member-a', 'member-b'],
      members: trip.members.map((member) => member.uid === 'member-b' ? { ...member, role: 'admin' } : member),
    }
    await setDoc(doc(context.firestore(), 'trips', tripId), adminTrip)
  })
  const secondaryAdminDb = environment.authenticatedContext('member-b').firestore()
  await assertSucceeds(updateDoc(doc(secondaryAdminDb, 'trips', tripId), {
    settlementManagerIds: ['member-c'],
    updatedAt: serverTimestamp(),
  }))
  const memberC = environment.authenticatedContext('member-c').firestore()
  const authorized = buildCreateSettlementBatch({
    database: memberC,
    tripId,
    values: { from: 'member-c', to: 'member-a', amount: '10', method: 'upi', settledAt: '2026-06-03' },
    actor: { ...actor, uid: 'member-c', name: 'C Traveler' },
  })
  await assertSucceeds(authorized.batch.commit())
  await assertFails(updateDoc(doc(memberC, 'trips', tripId), {
    settlementManagerIds: ['member-c', 'member-b'],
    updatedAt: serverTimestamp(),
  }))
})

test('expense workflow atomically notifies the creator and each other trip member once', async () => {
  const { database, expenseId, activityId } = await createExpenseAsActor(undefined, [
    ...trip.memberIds,
    actor.uid,
    'member-b',
  ])

  const expense = await getDoc(doc(database, 'trips', tripId, 'expenses', expenseId))
  const activity = await getDoc(doc(database, 'trips', tripId, 'activity', activityId))
  assert.equal(expense.data().createdBy, actor.uid)
  assert.equal(expense.data().amount, 1250.5)
  assert.equal(activity.data().actorUid, actor.uid)

  const actorNotifications = await getDocs(collection(database, 'users', actor.uid, 'notifications'))
  assert.equal(actorNotifications.size, 1)
  const ownNotification = actorNotifications.docs[0]
  assert.equal(ownNotification.id, expenseNotificationId(tripId, expenseId))
  assert.equal(ownNotification.data().recipientUid, actor.uid)
  assert.equal(ownNotification.data().actorUid, actor.uid)
  assert.equal(ownNotification.data().expenseTitle, expenseValues.title)
  assert.equal(ownNotification.data().amount, 1250.5)
  assert.equal(ownNotification.data().tripName, trip.name)
  assert.equal(ownNotification.data().read, false)

  for (const recipientUid of ['member-b', 'member-c']) {
    const recipientDb = environment.authenticatedContext(recipientUid).firestore()
    const notificationId = expenseNotificationId(tripId, expenseId)
    const notification = await getDoc(doc(recipientDb, 'users', recipientUid, 'notifications', notificationId))
    assert.equal(notification.exists(), true)
    assert.equal(notification.data().tripName, trip.name)
    assert.equal(notification.data().actorUid, actor.uid)
    assert.equal(notification.data().amount, 1250.5)
    assert.equal(notification.data().read, false)
  }
})

test('users can only read their own notifications and can only mark them read', async () => {
  const { expenseId } = await createExpenseAsActor()
  const notificationId = expenseNotificationId(tripId, expenseId)
  const recipientDb = environment.authenticatedContext('member-b').firestore()
  const anotherMemberDb = environment.authenticatedContext('member-c').firestore()
  const ownRef = doc(recipientDb, 'users', 'member-b', 'notifications', notificationId)
  const otherRef = doc(anotherMemberDb, 'users', 'member-b', 'notifications', notificationId)

  await assertSucceeds(getDoc(ownRef))
  await assertFails(getDoc(otherRef))
  await assertSucceeds(updateDoc(ownRef, { read: true }))
  await assertFails(updateDoc(ownRef, { expenseTitle: 'Changed by recipient' }))
})

test('clear all removes only the signed-in user notification documents', async () => {
  const uid = 'clear-owner'
  const database = environment.authenticatedContext(uid).firestore()
  await environment.withSecurityRulesDisabled(async (context) => {
    const adminDb = context.firestore()
    await Promise.all([
      setDoc(doc(adminDb, 'users', uid, 'notifications', 'first'), { tripId, read: false }),
      setDoc(doc(adminDb, 'users', uid, 'notifications', 'second'), { tripId, read: true }),
      setDoc(doc(adminDb, 'users', 'another-user', 'notifications', 'untouched'), { tripId, read: false }),
    ])
  })

  const result = await assertSucceeds(clearAllNotifications({ uid, database }))
  assert.equal(result.deletedCount, 2)
  assert.equal(result.deletedUnreadCount, 1)
  assert.equal((await getDocs(collection(database, 'users', uid, 'notifications'))).size, 0)
  let otherUserNotifications
  await environment.withSecurityRulesDisabled(async (context) => {
    otherUserNotifications = await getDocs(collection(context.firestore(), 'users', 'another-user', 'notifications'))
  })
  assert.equal(otherUserNotifications.size, 1)
  await assertFails(deleteDoc(doc(database, 'users', 'another-user', 'notifications', 'untouched')))
})

test('clear by trip removes only exact matching trip IDs and keeps legacy notifications', async () => {
  const uid = 'trip-clear-owner'
  const database = environment.authenticatedContext(uid).firestore()
  await environment.withSecurityRulesDisabled(async (context) => {
    const adminDb = context.firestore()
    await Promise.all([
      setDoc(doc(adminDb, 'users', uid, 'notifications', 'target-1'), { tripId: 'trip-target', tripName: 'Target trip', read: false }),
      setDoc(doc(adminDb, 'users', uid, 'notifications', 'target-2'), { tripId: 'trip-target', tripName: 'Target trip', read: true }),
      setDoc(doc(adminDb, 'users', uid, 'notifications', 'other-trip'), { tripId: 'trip-other', tripName: 'Other trip', read: false }),
      setDoc(doc(adminDb, 'users', uid, 'notifications', 'legacy'), { tripName: 'Legacy without ID', read: false }),
      setDoc(doc(adminDb, 'users', uid, 'notifications', 'invalid-trip-id'), { tripId: 42, tripName: 'Malformed', read: false }),
      setDoc(doc(adminDb, 'users', 'another-user', 'notifications', 'same-trip'), { tripId: 'trip-target', read: false }),
    ])
  })

  const trips = await assertSucceeds(getNotificationTrips({ uid, database }))
  assert.deepEqual(trips, [
    { tripId: 'trip-other', tripName: 'Other trip', count: 1 },
    { tripId: 'trip-target', tripName: 'Target trip', count: 2 },
  ])
  const result = await assertSucceeds(clearNotificationsForTrip({ uid, tripId: 'trip-target', database }))
  assert.equal(result.deletedCount, 2)
  assert.equal(result.deletedUnreadCount, 1)
  const remaining = await getDocs(collection(database, 'users', uid, 'notifications'))
  assert.deepEqual(remaining.docs.map((notification) => notification.id).sort(), [
    'invalid-trip-id', 'legacy', 'other-trip',
  ])
  let anotherUser
  await environment.withSecurityRulesDisabled(async (context) => {
    anotherUser = await getDocs(collection(context.firestore(), 'users', 'another-user', 'notifications'))
  })
  assert.equal(anotherUser.size, 1)
})

test('cancelling a clear confirmation leaves no executable deletion action', () => {
  let deletionCalls = 0
  const cancelledDialog = null
  const action = getConfirmedNotificationClearAction(cancelledDialog)
  if (action) deletionCalls += 1
  assert.equal(deletionCalls, 0)
  assert.deepEqual(getConfirmedNotificationClearAction({ kind: 'trip-picker' }), null)
  assert.deepEqual(getConfirmedNotificationClearAction({ kind: 'trip-confirm', trip: { tripId: 'trip-alpha' } }), {
    type: 'trip',
    tripId: 'trip-alpha',
  })
})

test('notification clearing splits large delete sets below Firestore batch limits', async () => {
  const uid = 'large-clear-owner'
  const database = environment.authenticatedContext(uid).firestore()
  await environment.withSecurityRulesDisabled(async (context) => {
    const adminDb = context.firestore()
    for (let index = 0; index < 1001; index += 100) {
      const writes = Array.from({ length: Math.min(100, 1001 - index) }, (_, offset) => {
        const notificationIndex = index + offset
        return setDoc(doc(adminDb, 'users', uid, 'notifications', `notice-${notificationIndex}`), {
          tripId,
          read: notificationIndex % 2 === 0,
        })
      })
      await Promise.all(writes)
    }
  })

  const result = await assertSucceeds(clearAllNotifications({ uid, database }))
  assert.equal(result.deletedCount, 1001)
  assert.equal((await getDocs(collection(database, 'users', uid, 'notifications'))).size, 0)
})

test('notification creation rejects mismatched expense details', async () => {
  const database = environment.authenticatedContext(actor.uid).firestore()
  const pending = buildCreateExpenseBatch({
    database,
    tripId,
    tripName: trip.name,
    memberIds: trip.memberIds,
    currency: trip.currency,
    values: expenseValues,
    actor,
  })
  await assertSucceeds(pending.batch.commit())

  const spoofed = buildCreateExpenseBatch({
    database,
    tripId,
    tripName: trip.name,
    memberIds: trip.memberIds.filter((uid) => uid !== actor.uid),
    currency: trip.currency,
    values: expenseValues,
    actor,
  })
  const forgedRef = doc(
    database,
    'users',
    'member-b',
    'notifications',
    expenseNotificationId(tripId, spoofed.expenseId),
  )
  spoofed.batch.set(forgedRef, {
    type: 'expense_created',
    tripId,
    tripName: trip.name,
    expenseId: spoofed.expenseId,
    recipientUid: 'member-b',
    actorUid: actor.uid,
    actorName: actor.name,
    expenseTitle: expenseValues.title,
    amount: 1,
    currency: trip.currency,
    read: false,
    createdAt: serverTimestamp(),
  })
  await assertFails(spoofed.batch.commit())
})

test('deterministic notification IDs prevent a second notification for one expense', async () => {
  const { expenseId } = await createExpenseAsActor()
  const duplicateDb = environment.authenticatedContext('member-a').firestore()
  for (const recipientUid of ['member-a', 'member-b']) {
    const duplicateRef = doc(
      duplicateDb,
      'users',
      recipientUid,
      'notifications',
      expenseNotificationId(tripId, expenseId),
    )

    await assertFails(setDoc(duplicateRef, {
      type: 'expense_created',
      tripId,
      tripName: trip.name,
      expenseId,
      recipientUid,
      actorUid: actor.uid,
      actorName: actor.name,
      expenseTitle: expenseValues.title,
      amount: 1250.5,
      currency: trip.currency,
      read: false,
      createdAt: serverTimestamp(),
    }))
  }
})

test('unread count counts only unread notifications', () => {
  assert.equal(countUnreadNotifications([
    { read: false },
    { read: true },
    { read: false },
    {},
  ]), 2)
  assert.equal(countUnreadNotifications([]), 0)
})

test('Firestore notification listener ignores history and plays once for a live notification', async () => {
  const app = initializeApp({
    apiKey: 'demo-api-key',
    authDomain: 'localhost',
    projectId,
  }, `sound-listener-${Date.now()}`)
  const database = getFirestore(app)
  const auth = getAuth(app)
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true })
  const credential = await createUserWithEmailAndPassword(
    auth,
    `sound-${Date.now()}@example.test`,
    'password123',
  )
  const uid = credential.user.uid
  connectFirestoreEmulator(database, '127.0.0.1', 8080)
  const played = []
  let resolvePlayed
  const playedOnce = new Promise((resolve) => { resolvePlayed = resolve })
  let stopListening = () => {}
  let playbackTimeout
  const detect = createNotificationArrivalDetector(uid, {
    onArrival: () => {
      played.push('new-notification')
      resolvePlayed()
    },
    seenKeys: new Set(),
  })

  try {
    await environment.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), 'users', uid, 'notifications', 'history'), {
        recipientUid: uid,
        actorUid: 'another-user',
        read: false,
        createdAt: serverTimestamp(),
      })
    })
    const snapshotQuery = query(
      collection(database, 'users', uid, 'notifications'),
      orderBy('createdAt', 'desc'),
      limit(40),
    )
    stopListening = onSnapshot(snapshotQuery, { includeMetadataChanges: true }, detect)
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Notification listener did not establish a server snapshot')), 4000)
      const stopBaseline = onSnapshot(snapshotQuery, { includeMetadataChanges: true }, (snapshot) => {
        if (!snapshot.metadata.fromCache) {
          clearTimeout(timeout)
          stopBaseline()
          resolve()
        }
      }, reject)
    })
    assert.deepEqual(played, [])

    await environment.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), 'users', uid, 'notifications', 'live'), {
        recipientUid: uid,
        actorUid: 'another-user',
        read: false,
        createdAt: serverTimestamp(),
      })
    })
    await Promise.race([
      playedOnce,
      new Promise((_, reject) => {
      playbackTimeout = setTimeout(() => reject(new Error('Live notification was not detected')), 4000)
      }),
    ])
    clearTimeout(playbackTimeout)
    await new Promise((resolve) => setTimeout(resolve, 100))
    assert.deepEqual(played, ['new-notification'])
  } finally {
    stopListening()
    clearTimeout(playbackTimeout)
    await deleteApp(app)
  }
})

test('a valid trip code or invite URL resolves to the existing trip ID', () => {
  assert.equal(getTripIdFromInvite(tripId), tripId)
  assert.equal(getTripIdFromInvite(`https://contri-app.vercel.app/join?tripId=${tripId}`), tripId)
  assert.equal(getTripIdFromInvite(`https://contri-app.vercel.app/join/${tripId}`), tripId)
  assert.equal(getTripIdFromInvite(`https://join.contri.cloudgrains.com/${tripId}`), tripId)
  assert.equal(getTripIdFromInvite(`https://join.contri.cloudgrains.com/${tripId}/`), tripId)
  assert.equal(getTripIdFromInvite('/join?tripId=trip-beta'), 'trip-beta')
  assert.equal(getTripIdFromInvite('https://contri-app.vercel.app/join'), '')
  assert.equal(getTripIdFromInvite(''), '')
  assert.equal(buildTripInviteLink(tripId, 'https://contri-app.vercel.app'), `https://contri-app.vercel.app/join/${tripId}`)
  assert.equal(buildTripInviteLink(tripId, 'https://join.contri.cloudgrains.com'), `https://join.contri.cloudgrains.com/${tripId}`)
})

test('trip admins publish a minimal join preview while other users cannot read trip data or write previews', async () => {
  const adminDb = environment.authenticatedContext(actor.uid).firestore()
  const preview = await assertSucceeds(publishTripInvitationPreview({ database: adminDb, trip, tripId }))
  assert.deepEqual(preview, {
    tripId,
    tripName: trip.name,
    description: '',
    emoji: '🧳',
    startDate: '',
    endDate: '',
    memberCount: trip.memberIds.length,
  })

  const inviteeDb = environment.authenticatedContext('invitee').firestore()
  const published = await assertSucceeds(loadTripInvitationPreview({ database: inviteeDb, tripId }))
  assert.equal(published.tripName, trip.name)
  assert.equal(published.memberCount, trip.memberIds.length)
  assert.deepEqual(Object.keys(published).sort(), [
    'description', 'emoji', 'endDate', 'memberCount', 'startDate', 'tripId', 'tripName', 'updatedAt',
  ])
  await assertFails(getDoc(doc(inviteeDb, 'trips', tripId)))
  await assertFails(getDocs(collection(inviteeDb, 'trips', tripId, 'invitationPreview')))
  await assertFails(publishTripInvitationPreview({ database: inviteeDb, trip, tripId }))

  const anonymousDb = environment.unauthenticatedContext().firestore()
  assert.equal((await assertSucceeds(getDoc(doc(anonymousDb, 'trips', tripId, 'invitationPreview', 'current')))).exists(), true)

  const memberDb = environment.authenticatedContext('member-b').firestore()
  await assertFails(publishTripInvitationPreview({ database: memberDb, trip, tripId }))
  await assertFails(setDoc(doc(adminDb, 'trips', tripId, 'invitationPreview', 'current'), {
    ...buildTripInvitationPreview({ ...trip, name: 'Forged preview' }, tripId),
    updatedAt: serverTimestamp(),
  }))
})

test('legacy trip preview snapshots use safe defaults without adding trip fields', () => {
  assert.deepEqual(buildTripInvitationPreview({ name: 'Legacy trip', memberIds: ['owner'] }, 'legacy-trip'), {
    tripId: 'legacy-trip',
    tripName: 'Legacy trip',
    description: '',
    emoji: '🧳',
    startDate: '',
    endDate: '',
    memberCount: 1,
  })
})

test('guest creation uses Firebase Anonymous Auth and saves the provided profile', async () => {
  const app = initializeApp({
    apiKey: 'demo-api-key',
    authDomain: `${projectId}.firebaseapp.com`,
    projectId,
    appId: `demo-${Date.now()}`,
  }, `guest-auth-${Date.now()}-${Math.random()}`)
  const auth = getAuth(app)
  const database = getFirestore(app)
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true })
  connectFirestoreEmulator(database, '127.0.0.1', 8080)

  try {
    const first = await createGuestSession({
      auth,
      database,
      name: 'Guest Traveler',
      contactEmail: 'guest@example.test',
    })
    assert.equal(first.isAnonymous, true)
    assert.equal(first.displayName, 'Guest Traveler')

    const profile = await getDoc(doc(database, 'users', first.uid))
    assert.equal(profile.data().name, 'Guest Traveler')
    assert.equal(profile.data().contactEmail, 'guest@example.test')
    assert.equal(profile.data().isGuest, true)

    const second = await createGuestSession({
      auth,
      database,
      name: 'Guest Traveler',
      contactEmail: 'guest@example.test',
    })
    assert.equal(second.uid, first.uid)
  } finally {
    await deleteApp(app)
  }
})

test('a guest can join an existing trip, add expenses, and see their balance', async () => {
  const joiningMember = {
    uid: 'member-d',
    name: 'D Traveler',
    email: 'd@example.test',
    isAnonymous: true,
  }
  const database = environment.authenticatedContext(joiningMember.uid, {
    firebase: { sign_in_provider: 'anonymous' },
  }).firestore()

  await assertSucceeds(addMemberToTrip({ database, tripId, member: joiningMember }))
  await assertSucceeds(addMemberToTrip({ database, tripId, member: joiningMember }))

  const joinedTrip = await getDoc(doc(database, 'trips', tripId))
  assert.equal(joinedTrip.data().memberIds.filter((uid) => uid === joiningMember.uid).length, 1)
  assert.equal(joinedTrip.data().members.filter((member) => member.uid === joiningMember.uid).length, 1)
  assert.equal(joinedTrip.data().members.find((member) => member.uid === joiningMember.uid).role, 'member')
  assert.equal(joinedTrip.data().members.find((member) => member.uid === joiningMember.uid).isGuest, true)
  const guestTrips = await assertSucceeds(getDocs(query(
    collection(database, 'trips'),
    where('memberIds', 'array-contains', joiningMember.uid),
  )))
  assert.ok(guestTrips.docs.some((item) => item.id === tripId))
  const restoredGuestDatabase = environment.authenticatedContext(joiningMember.uid, {
    firebase: { sign_in_provider: 'anonymous' },
  }).firestore()
  const restoredGuestTrips = await assertSucceeds(getDocs(query(
    collection(restoredGuestDatabase, 'trips'),
    where('memberIds', 'array-contains', joiningMember.uid),
  )))
  assert.ok(restoredGuestTrips.docs.some((item) => item.id === tripId))

  const guestExpenseValues = {
    ...expenseValues,
    title: 'Guest coffee',
    amount: '100',
    paidBy: joiningMember.uid,
    splitAmong: [{ uid: joiningMember.uid, value: 1 }, { uid: 'member-a', value: 1 }],
  }
  const expenseBatch = buildCreateExpenseBatch({
    database,
    tripId,
    tripName: trip.name,
    memberIds: joinedTrip.data().memberIds,
    currency: trip.currency,
    values: guestExpenseValues,
    actor: joiningMember,
  })
  await assertSucceeds(expenseBatch.batch.commit())
  const storedExpense = await getDoc(doc(database, 'trips', tripId, 'expenses', expenseBatch.expenseId))
  assert.equal(storedExpense.exists(), true)
  await assertFails(updateDoc(
    doc(database, 'trips', tripId, 'expenses', expenseBatch.expenseId),
    { amount: 1000 },
  ))
  await assertFails(updateDoc(doc(database, 'trips', tripId), {
    adminIds: arrayUnion(joiningMember.uid),
  }))

  const outsiderDb = environment.authenticatedContext('member-outside').firestore()
  await assertFails(getDoc(doc(outsiderDb, 'trips', tripId, 'expenses', expenseBatch.expenseId)))

  const balances = computeBalances({
    trip: joinedTrip.data(),
    expenses: [{ id: expenseBatch.expenseId, ...storedExpense.data() }],
  })
  assert.equal(balances.find((entry) => entry.uid === joiningMember.uid).net, 50)
  assert.equal(balances.find((entry) => entry.uid === 'member-a').net, -50)
})

test('unauthenticated clients cannot add themselves to a trip', async () => {
  const database = environment.unauthenticatedContext().firestore()
  const joiningMember = { uid: 'member-d', name: 'D Traveler', email: '' }

  await assertFails(addMemberToTrip({ database, tripId, member: joiningMember }))
  let tripDoc
  await environment.withSecurityRulesDisabled(async (context) => {
    tripDoc = await getDoc(doc(context.firestore(), 'trips', tripId))
  })
  assert.equal(tripDoc.data().memberIds.includes(joiningMember.uid), false)
})

test('a normal authenticated invitee can still join without a guest label', async () => {
  const joiningMember = { uid: 'member-e', name: 'E Traveler', email: 'e@example.test', photoURL: 'https://images.example.test/e.jpg' }
  const database = environment.authenticatedContext(joiningMember.uid, {
    firebase: { sign_in_provider: 'google.com' },
  }).firestore()

  await assertSucceeds(addMemberToTrip({ database, tripId, member: joiningMember }))
  const joinedTrip = await getDoc(doc(database, 'trips', tripId))
  assert.equal(joinedTrip.data().memberIds.includes(joiningMember.uid), true)
  assert.equal(joinedTrip.data().members.find((member) => member.uid === joiningMember.uid).isGuest, undefined)
  assert.equal(joinedTrip.data().members.find((member) => member.uid === joiningMember.uid).photoURL, joiningMember.photoURL)
})

test('enabled receipt upload members may append one safe receipt reference without editing the expense', async () => {
  const fileId = '550e8400-e29b-41d4-a716-446655440000'
  const expenseRef = doc(environment.authenticatedContext('member-b', {
    firebase: { sign_in_provider: 'google.com' },
  }).firestore(), 'trips', tripId, 'expenses', 'receipt-expense')
  await environment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'trips', tripId), trip)
    await setDoc(doc(context.firestore(), 'trips', tripId, 'expenses', 'receipt-expense'), {
      title: 'Dinner', amount: 1200, createdBy: 'member-a', receiptURL: '',
    })
  })

  const receipt = {
    provider: 'supabase', bucket: 'contri-receipts', fileId,
    path: `trips/${tripId}/expenses/receipt-expense/${fileId}.jpg`,
    fileName: 'dinner.jpg', mimeType: 'image/jpeg', size: 2000,
    thumbnailPath: `trips/${tripId}/expenses/receipt-expense/${fileId}.thumb.jpg`,
    thumbnailMimeType: 'image/jpeg', thumbnailSize: 20_000,
    uploadedAt: serverTimestamp(),
  }
  await assertFails(updateDoc(expenseRef,
    new FieldPath('receiptFiles', fileId), receipt,
    new FieldPath('receiptAppendId'), fileId,
  ))
  await environment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'trips', tripId), { ...trip, allowMemberReceiptUploads: true })
  })
  await assertSucceeds(updateDoc(expenseRef,
    new FieldPath('receiptFiles', fileId), receipt,
    new FieldPath('receiptAppendId'), fileId,
  ))

  const stored = await assertSucceeds(getDoc(expenseRef))
  assert.equal(stored.data().amount, 1200)
  assert.equal(stored.data().receiptURL, '')
  assert.equal(stored.data().receiptFiles[fileId].path, receipt.path)
  const nextFileId = '550e8400-e29b-41d4-a716-446655440003'
  await assertSucceeds(updateDoc(expenseRef,
    new FieldPath('receiptFiles', nextFileId), {
      ...receipt,
      fileId: nextFileId,
      path: `trips/${tripId}/expenses/receipt-expense/${nextFileId}.jpg`,
      thumbnailPath: `trips/${tripId}/expenses/receipt-expense/${nextFileId}.thumb.jpg`,
    },
    new FieldPath('receiptAppendId'), nextFileId,
  ))
  const appended = await assertSucceeds(getDoc(expenseRef))
  assert.equal(appended.data().amount, 1200)
  assert.equal(appended.data().receiptURL, '')
  assert.equal(appended.data().receiptFiles[fileId].fileName, 'dinner.jpg')
  assert.equal(appended.data().receiptFiles[nextFileId].path, `trips/${tripId}/expenses/receipt-expense/${nextFileId}.jpg`)
  await assertFails(updateDoc(expenseRef,
    new FieldPath('receiptFiles', fileId), { ...receipt, fileName: 'changed.jpg' },
    new FieldPath('receiptAppendId'), fileId,
  ))
  await assertFails(updateDoc(expenseRef, { amount: 1 }))
  const secondFileId = '550e8400-e29b-41d4-a716-446655440001'
  await assertFails(updateDoc(expenseRef,
    new FieldPath('receiptFiles', secondFileId), {
    ...receipt, fileId: secondFileId, path: `trips/${tripId}/expenses/other-expense/${secondFileId}.jpg`,
    }, new FieldPath('receiptAppendId'), secondFileId,
  ))

  const guestExpense = environment.authenticatedContext('member-c', {
    firebase: { sign_in_provider: 'anonymous' },
  }).firestore()
  await assertFails(updateDoc(doc(guestExpense, 'trips', tripId, 'expenses', 'receipt-expense'),
    new FieldPath('receiptFiles', '550e8400-e29b-41d4-a716-446655440002'), {
      ...receipt, fileId: '550e8400-e29b-41d4-a716-446655440002', path: `trips/${tripId}/expenses/receipt-expense/550e8400-e29b-41d4-a716-446655440002.jpg`,
    }, new FieldPath('receiptAppendId'), '550e8400-e29b-41d4-a716-446655440002',
  ))
})

test('a member can sync their own photo to trip membership while outsiders cannot edit another member photo', async () => {
  const database = environment.authenticatedContext(actor.uid, {
    firebase: { sign_in_provider: 'google.com' },
  }).firestore()
  const photoURL = 'https://images.example.test/member-a.jpg'

  await assertSucceeds(syncTripMemberProfile({
    database,
    uid: actor.uid,
    name: actor.name,
    photoURL,
  }))

  const tripSnapshot = await getDoc(doc(database, 'trips', tripId))
  assert.equal(tripSnapshot.data().members.find((member) => member.uid === actor.uid).photoURL, photoURL)

  const otherTripMemberDb = environment.authenticatedContext('member-b', {
    firebase: { sign_in_provider: 'google.com' },
  }).firestore()
  const visibleTrip = await assertSucceeds(getDoc(doc(otherTripMemberDb, 'trips', tripId)))
  assert.equal(visibleTrip.data().members.find((member) => member.uid === actor.uid).photoURL, photoURL)

  const forgedMembers = tripSnapshot.data().members.map((member) =>
    member.uid === 'member-b' ? { ...member, photoURL: 'https://images.example.test/forged.jpg' } : member,
  )
  await assertFails(updateDoc(doc(database, 'trips', tripId), {
    members: forgedMembers,
    updatedAt: serverTimestamp(),
  }))

  const outsiderDb = environment.authenticatedContext('member-outsider').firestore()
  await assertFails(getDoc(doc(outsiderDb, 'trips', tripId)))
})

test('Google provider photo takes precedence over a stale Firebase user photo and safely falls back', () => {
  const user = {
    photoURL: 'https://images.example.test/stale.jpg',
    providerData: [
      { providerId: 'password', photoURL: 'https://images.example.test/password.jpg' },
      { providerId: 'google.com', photoURL: 'https://images.example.test/current-google.jpg' },
    ],
  }
  assert.equal(hasGoogleProvider(user), true)
  assert.equal(getGooglePhotoURL(user), 'https://images.example.test/current-google.jpg')
  assert.equal(getGooglePhotoURL({ ...user, providerData: [{ providerId: 'google.com', photoURL: '' }] }), user.photoURL)
  assert.equal(hasGoogleProvider({ providerData: [] }), false)
  assert.equal(getGooglePhotoURL(null), '')
})

test('two Google-authenticated trip members can see current photos and refresh legacy missing photos without changing each other', async () => {
  const memberAUrl = 'https://images.example.test/member-a-current.jpg'
  const memberBUrl = 'https://images.example.test/member-b-current.jpg'
  await environment.withSecurityRulesDisabled(async (context) => {
    await updateDoc(doc(context.firestore(), 'trips', tripId), {
      members: trip.members.map((member) => member.uid === 'member-a'
        ? { ...member, photoURL: 'https://images.example.test/member-a-stale.jpg' }
        : { ...member }),
    })
  })

  const memberADb = environment.authenticatedContext('member-a', {
    firebase: { sign_in_provider: 'google.com' },
  }).firestore()
  await assertSucceeds(syncTripMemberProfile({ database: memberADb, uid: 'member-a', name: 'A Traveler', photoURL: memberAUrl }))

  let tripSnapshot = await getDoc(doc(memberADb, 'trips', tripId))
  assert.equal(tripSnapshot.data().members.find(({ uid }) => uid === 'member-a').photoURL, memberAUrl)
  assert.equal(tripSnapshot.data().members.find(({ uid }) => uid === 'member-b').photoURL, undefined)

  const memberBDb = environment.authenticatedContext('member-b', {
    firebase: { sign_in_provider: 'google.com' },
  }).firestore()
  await assertSucceeds(syncTripMemberProfile({ database: memberBDb, uid: 'member-b', name: 'B Traveler', photoURL: memberBUrl }))
  tripSnapshot = await getDoc(doc(memberADb, 'trips', tripId))
  assert.deepEqual(
    tripSnapshot.data().members.slice(0, 2).map(({ uid, photoURL }) => ({ uid, photoURL })),
    [{ uid: 'member-a', photoURL: memberAUrl }, { uid: 'member-b', photoURL: memberBUrl }],
  )

  const refreshedAUrl = 'https://images.example.test/member-a-updated.jpg'
  await assertSucceeds(syncTripMemberProfile({ database: memberADb, uid: 'member-a', name: 'A Traveler', photoURL: refreshedAUrl }))
  const memberBView = await assertSucceeds(getDoc(doc(memberBDb, 'trips', tripId)))
  assert.equal(memberBView.data().members.find(({ uid }) => uid === 'member-a').photoURL, refreshedAUrl)
  assert.equal(memberBView.data().members.find(({ uid }) => uid === 'member-b').photoURL, memberBUrl)

  const outsiderDb = environment.authenticatedContext('member-outsider').firestore()
  await assertFails(syncTripMemberProfile({ database: outsiderDb, uid: 'member-a', name: 'Forged', photoURL: 'https://images.example.test/forged.jpg' }))
})

test('expense notifications can include only the authenticated actor profile photo for trip members', async () => {
  const photoURL = 'https://images.example.test/member-a.jpg'
  const database = environment.authenticatedContext(actor.uid, {
    name: actor.name,
    email: actor.email,
    firebase: { sign_in_provider: 'google.com' },
  }).firestore()
  await assertSucceeds(setDoc(doc(database, 'users', actor.uid), {
    name: actor.name,
    email: actor.email,
    photoURL,
  }))

  const validActor = { ...actor, photoURL }
  const validBatch = buildCreateExpenseBatch({
    database,
    tripId,
    tripName: trip.name,
    memberIds: trip.memberIds,
    currency: trip.currency,
    values: { ...expenseValues, title: 'Profile photo expense' },
    actor: validActor,
  })
  await assertSucceeds(validBatch.batch.commit())

  const recipientDb = environment.authenticatedContext('member-b', {
    firebase: { sign_in_provider: 'google.com' },
  }).firestore()
  const ownNotification = await assertSucceeds(getDoc(doc(
    recipientDb,
    'users',
    'member-b',
    'notifications',
    `${tripId}_${validBatch.expenseId}`,
  )))
  assert.equal(ownNotification.data().actorPhotoURL, photoURL)

  const outsiderDb = environment.authenticatedContext('member-outsider').firestore()
  await assertFails(getDoc(doc(outsiderDb, 'users', 'member-b', 'notifications', `${tripId}_${validBatch.expenseId}`)))

  const forgedBatch = buildCreateExpenseBatch({
    database,
    tripId,
    tripName: trip.name,
    memberIds: trip.memberIds,
    currency: trip.currency,
    values: { ...expenseValues, title: 'Forged photo expense' },
    actor: { ...actor, photoURL: 'https://images.example.test/not-the-profile.jpg' },
  })
  await assertFails(forgedBatch.batch.commit())
})

test('joining an unknown trip code fails without creating a trip', async () => {
  const joiningMember = { uid: 'member-d', name: 'D Traveler', email: 'd@example.test' }
  const database = environment.authenticatedContext(joiningMember.uid).firestore()

  await assert.rejects(
    addMemberToTrip({ database, tripId: 'missing-trip', member: joiningMember }),
    /could not be found/i,
  )
})

const advanceRecord = (overrides = {}) => ({
  tripId,
  memberUid: 'member-b',
  amountPaise: 50000,
  recordedBy: 'member-a',
  paymentDate: '2026-06-01',
  createdAt: serverTimestamp(),
  reference: '',
  note: '',
  status: 'recorded',
  reversalOf: '',
  ...overrides,
})

test('only a non-guest trip admin can record and reverse advance contributions', async () => {
  const adminDb = environment.authenticatedContext(actor.uid, {
    firebase: { sign_in_provider: 'google.com' },
  }).firestore()
  const advanceRef = doc(adminDb, 'trips', tripId, 'advances', 'advance-500')
  await assertSucceeds(setDoc(advanceRef, advanceRecord()))
  const stored = await getDoc(advanceRef)
  assert.equal(stored.data().amountPaise, 50000)
  assert.equal(stored.data().status, 'recorded')

  const memberDb = environment.authenticatedContext('member-b', {
    firebase: { sign_in_provider: 'google.com' },
  }).firestore()
  await assertSucceeds(getDoc(doc(memberDb, 'trips', tripId, 'advances', 'advance-500')))
  await assertFails(setDoc(doc(memberDb, 'trips', tripId, 'advances', 'member-advance'), advanceRecord({ recordedBy: 'member-b' })))
  await assertFails(updateDoc(doc(memberDb, 'trips', tripId, 'advances', 'advance-500'), { amountPaise: 1 }))

  await environment.withSecurityRulesDisabled(async (context) => {
    await updateDoc(doc(context.firestore(), 'trips', tripId), { settlementManagerIds: ['member-b'] })
  })
  await assertFails(setDoc(doc(memberDb, 'trips', tripId, 'advances', 'manager-advance'), advanceRecord({ recordedBy: 'member-b' })))

  await environment.withSecurityRulesDisabled(async (context) => {
    await updateDoc(doc(context.firestore(), 'trips', tripId), {
      memberIds: [...trip.memberIds, 'guest-advance'],
      adminIds: ['member-a', 'guest-advance'],
      members: [...trip.members, { uid: 'guest-advance', name: 'Guest', role: 'admin', isGuest: true }],
    })
  })
  const guestDb = environment.authenticatedContext('guest-advance', {
    firebase: { sign_in_provider: 'anonymous' },
  }).firestore()
  await assertFails(setDoc(doc(guestDb, 'trips', tripId, 'advances', 'guest-advance'), advanceRecord({
    memberUid: 'guest-advance', recordedBy: 'guest-advance',
  })))
  const outsiderDb = environment.authenticatedContext('advance-outsider', {
    firebase: { sign_in_provider: 'google.com' },
  }).firestore()
  await assertFails(setDoc(doc(outsiderDb, 'trips', tripId, 'advances', 'outsider-advance'), advanceRecord({ recordedBy: 'advance-outsider' })))
  await assertFails(setDoc(doc(adminDb, 'trips', tripId, 'advances', 'non-member-advance'), advanceRecord({ memberUid: 'not-a-member' })))
  await assertFails(setDoc(doc(adminDb, 'trips', tripId, 'advances', 'zero-advance'), advanceRecord({ amountPaise: 0 })))

  const reversalRef = doc(adminDb, 'trips', tripId, 'advances', 'advance-500-reversal')
  const batch = writeBatch(adminDb)
  batch.update(advanceRef, { status: 'reversed', reversalId: reversalRef.id, reversedAt: serverTimestamp() })
  batch.set(reversalRef, advanceRecord({
    amountPaise: 50000,
    status: 'reversal',
    reversalOf: 'advance-500',
    note: 'Entered for the wrong member',
  }))
  await assertSucceeds(batch.commit())
  const original = await getDoc(advanceRef)
  assert.equal(original.data().amountPaise, 50000)
  assert.equal(original.data().status, 'reversed')
  assert.equal(original.data().note, '')
  const reversal = await getDoc(reversalRef)
  assert.equal(reversal.data().reversalOf, 'advance-500')
  assert.equal(reversal.data().amountPaise, 50000)
})

test('admin edit creates a reversal and replacement while members guests and managers cannot write', async () => {
  const adminDb = environment.authenticatedContext(actor.uid, {
    firebase: { sign_in_provider: 'google.com' },
  }).firestore()
  const originalId = await assertSucceeds(recordTripAdvanceInDatabase({
    database: adminDb,
    tripId,
    actorUid: actor.uid,
    memberIds: trip.memberIds,
    currency: 'INR',
    values: { memberUid: 'member-b', amount: '500', paymentDate: '2026-06-01', reference: 'UPI-1', note: 'First' },
  }))
  const original = (await getDoc(doc(adminDb, 'trips', tripId, 'advances', originalId))).data()
  const replacementId = await assertSucceeds(replaceTripAdvanceInDatabase({
    database: adminDb,
    tripId,
    actorUid: actor.uid,
    advance: { id: originalId, ...original },
    memberIds: trip.memberIds,
    currency: 'INR',
    values: { memberUid: 'member-c', amount: '800', paymentDate: '2026-06-03', reference: 'UPI-2', note: 'Corrected' },
  }))
  const afterOriginal = (await getDoc(doc(adminDb, 'trips', tripId, 'advances', originalId))).data()
  assert.equal(afterOriginal.status, 'reversed')
  assert.equal(afterOriginal.amountPaise, 50000)
  assert.equal(afterOriginal.note, 'First')
  const replacement = (await getDoc(doc(adminDb, 'trips', tripId, 'advances', replacementId))).data()
  assert.equal(replacement.status, 'recorded')
  assert.equal(replacement.replaces, originalId)
  assert.equal(replacement.amountPaise, 80000)
  assert.equal(replacement.memberUid, 'member-c')
  assert.equal(replacement.note, 'Corrected')
  const reversalSnap = await getDocs(collection(adminDb, 'trips', tripId, 'advances'))
  const reversal = reversalSnap.docs.map((item) => ({ id: item.id, ...item.data() })).find((item) => item.status === 'reversal' && item.reversalOf === originalId)
  assert.equal(reversal.amountPaise, 50000)

  await assert.rejects(replaceTripAdvanceInDatabase({
    database: adminDb,
    tripId,
    actorUid: actor.uid,
    advance: { id: originalId, ...afterOriginal },
    memberIds: trip.memberIds,
    currency: 'INR',
    values: { memberUid: 'member-b', amount: '100', paymentDate: '2026-06-01' },
  }), /no longer be corrected/)

  const memberDb = environment.authenticatedContext('member-b', {
    firebase: { sign_in_provider: 'google.com' },
  }).firestore()
  await assert.rejects(replaceTripAdvanceInDatabase({
    database: memberDb,
    tripId,
    actorUid: 'member-b',
    advance: { id: replacementId, ...replacement },
    memberIds: trip.memberIds,
    currency: 'INR',
    values: { memberUid: 'member-b', amount: '100', paymentDate: '2026-06-01' },
  }))
  await environment.withSecurityRulesDisabled(async (context) => {
    await updateDoc(doc(context.firestore(), 'trips', tripId), { settlementManagerIds: ['member-b'] })
  })
  await assert.rejects(reverseTripAdvanceInDatabase({
    database: memberDb,
    tripId,
    actorUid: 'member-b',
    advance: { id: replacementId, ...replacement },
  }))
  const guestDb = environment.authenticatedContext('member-c', {
    firebase: { sign_in_provider: 'anonymous' },
  }).firestore()
  await assert.rejects(reverseTripAdvanceInDatabase({
    database: guestDb,
    tripId,
    actorUid: 'member-c',
    advance: { id: replacementId, ...replacement },
  }))
})

test('duplicate reversals are rejected and a failed second reversal leaves the original reversed once', async () => {
  const adminDb = environment.authenticatedContext(actor.uid, {
    firebase: { sign_in_provider: 'google.com' },
  }).firestore()
  const originalId = await recordTripAdvanceInDatabase({
    database: adminDb,
    tripId,
    actorUid: actor.uid,
    memberIds: trip.memberIds,
    currency: 'INR',
    values: { memberUid: 'member-b', amount: '250', paymentDate: '2026-06-01' },
  })
  const original = (await getDoc(doc(adminDb, 'trips', tripId, 'advances', originalId))).data()
  await assertSucceeds(reverseTripAdvanceInDatabase({
    database: adminDb,
    tripId,
    actorUid: actor.uid,
    advance: { id: originalId, ...original },
    note: 'Wrong member',
  }))
  const once = (await getDoc(doc(adminDb, 'trips', tripId, 'advances', originalId))).data()
  assert.equal(once.status, 'reversed')
  await assert.rejects(reverseTripAdvanceInDatabase({
    database: adminDb,
    tripId,
    actorUid: actor.uid,
    advance: { id: originalId, ...original },
  }), /no longer be corrected/)
  const still = (await getDoc(doc(adminDb, 'trips', tripId, 'advances', originalId))).data()
  assert.equal(still.status, 'reversed')
  assert.equal(still.reversalId, once.reversalId)
  const reversals = (await getDocs(collection(adminDb, 'trips', tripId, 'advances'))).docs.filter((item) => item.data().reversalOf === originalId)
  assert.equal(reversals.length, 1)
})

test('invalid replacement amounts are rejected without reversing the original', async () => {
  const adminDb = environment.authenticatedContext(actor.uid, {
    firebase: { sign_in_provider: 'google.com' },
  }).firestore()
  const originalId = await recordTripAdvanceInDatabase({
    database: adminDb,
    tripId,
    actorUid: actor.uid,
    memberIds: trip.memberIds,
    currency: 'INR',
    values: { memberUid: 'member-b', amount: '250', paymentDate: '2026-06-01', note: 'Keep' },
  })
  const original = (await getDoc(doc(adminDb, 'trips', tripId, 'advances', originalId))).data()
  await assert.rejects(replaceTripAdvanceInDatabase({
    database: adminDb,
    tripId,
    actorUid: actor.uid,
    advance: { id: originalId, ...original },
    memberIds: trip.memberIds,
    currency: 'INR',
    values: { memberUid: 'member-b', amount: '0', paymentDate: '2026-06-01' },
  }))
  await assert.rejects(replaceTripAdvanceInDatabase({
    database: adminDb,
    tripId,
    actorUid: actor.uid,
    advance: { id: originalId, ...original },
    memberIds: trip.memberIds,
    currency: 'INR',
    values: { memberUid: 'member-b', amount: '1000001', paymentDate: '2026-06-01' },
  }))
  const still = (await getDoc(doc(adminDb, 'trips', tripId, 'advances', originalId))).data()
  assert.equal(still.status, 'recorded')
  assert.equal(still.note, 'Keep')
  assert.equal(still.amountPaise, 25000)
})

test('anonymous admins cannot acquire a clear lock', async () => {
  await environment.withSecurityRulesDisabled(async (context) => {
    await updateDoc(doc(context.firestore(), 'trips', tripId), {
      adminIds: [...trip.adminIds, 'anon-admin'],
      memberIds: [...trip.memberIds, 'anon-admin'],
      members: [...trip.members, { uid: 'anon-admin', name: 'Anon', role: 'admin' }],
    })
  })
  const guestDb = environment.authenticatedContext('anon-admin', {
    firebase: { sign_in_provider: 'anonymous' },
  }).firestore()
  await assertFails(clearTripDataFromDatabase({ database: guestDb, tripId, uid: 'anon-admin', operationId: 'anon-clear' }))
})
