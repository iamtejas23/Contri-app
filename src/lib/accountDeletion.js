import {
  collection, deleteDoc, doc, getDocs, query, serverTimestamp, updateDoc, where, writeBatch,
} from 'firebase/firestore'

import { removeUserLookup } from './userLookup.js'

// Registered (Google) account deletion. Everything here runs under the user's
// own Firebase session and Firestore rules: it can only touch the user's own
// profile, notifications, device tokens, invite-lookup entry and their own
// member entry inside shared trips. Shared expenses, settlements, advances,
// receipts and other members' data are never modified or deleted.

export const ACCOUNT_DELETION_CONFIRMATION = 'DELETE'
export const DELETED_MEMBER_NAME = 'Deleted user'

export const canRequestAccountDeletion = (user) => Boolean(user?.uid && user.isAnonymous !== true)

export const accountDeletionConfirmationMatches = (value) => value === ACCOUNT_DELETION_CONFIRMATION

const ids = (value) => (Array.isArray(value) ? value.filter((item) => typeof item === 'string' && item) : [])

// A trip would be left without any administrator if this user is the only
// admin while other members remain. Those trips must get another admin first.
export const findAdminHandoverBlockers = (trips, uid) => trips.filter((trip) => {
  const others = ids(trip.memberIds).filter((memberId) => memberId !== uid)
  if (!others.length) return false
  const adminIds = ids(trip.adminIds)
  const userIsAdmin = trip.createdBy === uid || adminIds.includes(uid)
  if (!userIsAdmin) return false
  return !others.some((memberId) => adminIds.includes(memberId) || trip.createdBy === memberId)
}).map((trip) => ({ id: trip.id, name: trip.name || 'Untitled trip' }))

// Replace only this user's roster entry with an anonymous placeholder. The uid
// stays so balances and historical records remain consistent.
export const anonymizeMemberEntries = (members, uid) => (Array.isArray(members) ? members : []).map((member) => {
  if (member?.uid !== uid) return member
  const next = { ...member, name: DELETED_MEMBER_NAME, email: '', upiId: '' }
  delete next.photoURL
  return next
})

const isAlreadyAnonymized = (members, uid) => {
  const entry = (Array.isArray(members) ? members : []).find((member) => member?.uid === uid)
  return !entry || (entry.name === DELETED_MEMBER_NAME && !entry.email && !entry.upiId && !entry.photoURL)
}

export const loadOwnTrips = async ({ database, uid }) => {
  const snapshot = await getDocs(query(collection(database, 'trips'), where('memberIds', 'array-contains', uid)))
  return snapshot.docs.map((tripDoc) => ({ id: tripDoc.id, ...tripDoc.data() }))
}

const deleteAllInCollection = async (database, collectionRef) => {
  const snapshot = await getDocs(collectionRef)
  let deleted = 0
  for (let offset = 0; offset < snapshot.docs.length; offset += 400) {
    const batch = writeBatch(database)
    snapshot.docs.slice(offset, offset + 400).forEach((item) => batch.delete(item.ref))
    await batch.commit()
    deleted += Math.min(400, snapshot.docs.length - offset)
  }
  return deleted
}

/**
 * Removes the signed-in user's personal data. It does not delete the Firebase
 * Auth account; the caller does that after a fresh re-authentication.
 * Idempotent: safe to retry after a partial failure.
 */
export const deleteRegisteredAccountData = async ({ database, user }) => {
  if (!canRequestAccountDeletion(user)) throw new Error('Only a signed-in Google account can be deleted this way.')
  const uid = user.uid

  const trips = await loadOwnTrips({ database, uid })
  const blockers = findAdminHandoverBlockers(trips, uid)
  if (blockers.length) {
    throw Object.assign(new Error('Make another member an admin of each listed trip before deleting your account.'), {
      code: 'ACCOUNT_DELETION_ADMIN_HANDOVER_REQUIRED',
      blockers,
    })
  }

  let tripsAnonymized = 0
  for (const trip of trips) {
    if (isAlreadyAnonymized(trip.members, uid)) continue
    await updateDoc(doc(database, 'trips', trip.id), {
      members: anonymizeMemberEntries(trip.members, uid),
      updatedAt: serverTimestamp(),
    })
    tripsAnonymized += 1
  }

  const notificationsDeleted = await deleteAllInCollection(database, collection(database, 'users', uid, 'notifications'))
  const deviceTokensDeleted = await deleteAllInCollection(database, collection(database, 'users', uid, 'deviceTokens'))
  const lookupDeleted = await removeUserLookup({ database, user })
  await deleteDoc(doc(database, 'users', uid))

  return { tripsAnonymized, notificationsDeleted, deviceTokensDeleted, lookupDeleted, profileDeleted: true }
}
