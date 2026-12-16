import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  runTransaction,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore'

import { commitOnline } from '../lib/onlineWrite.js'
import { buildMemberFromIdentity } from '../lib/utils.js'
import { clearTripDataFromDatabase } from './clearTripData.js'

const deleteCollectionDocs = async (database, collectionRef) => {
  const snapshot = await getDocs(collectionRef)
  const batchLimit = 450

  for (let start = 0; start < snapshot.docs.length; start += batchLimit) {
    const batch = writeBatch(database)
    snapshot.docs.slice(start, start + batchLimit).forEach((item) => batch.delete(item.ref))
    await batch.commit()
  }
}

export const createTripDocument = async ({ database, values, actor, retryKey, run }) => {
  const adminMember = buildMemberFromIdentity(actor, 'admin')

  return commitOnline(database, (writer) => {
    const tripRef = doc(collection(database, 'trips'))
    writer.set(tripRef, {
      ...values,
      createdBy: actor.uid,
      members: [adminMember],
      memberIds: [actor.uid],
      adminIds: [actor.uid],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
    return tripRef.id
  }, { retryKey, run })
}

/** Changes one role on the roster as it is on the server, not as it was on screen. */
export const changeMemberRole = ({ database, tripId, memberId, role }) => runTransaction(database, async (transaction) => {
  const tripRef = doc(database, 'trips', tripId)
  const snapshot = await transaction.get(tripRef)
  if (!snapshot.exists()) throw new Error('Trip not found.')
  const { members = [], adminIds = [] } = snapshot.data()
  const member = members.find((entry) => entry.uid === memberId)
  if (!member) throw new Error('That person is no longer in this trip.')
  if (member.role === role) return
  const nextAdminIds = role === 'admin'
    ? [...new Set([...adminIds, memberId])]
    : adminIds.filter((uid) => uid !== memberId)
  if (!nextAdminIds.length) throw new Error('A trip needs at least one admin.')
  transaction.update(tripRef, {
    members: members.map((entry) => (entry.uid === memberId ? { ...entry, role } : entry)),
    adminIds: nextAdminIds,
    updatedAt: serverTimestamp(),
  })
})

/**
 * Deletes a trip and its records. Advances can only be deleted while the trip is
 * locked for clearing, so a signed-in admin goes through that workflow, which
 * also removes the trip's notifications. Guests cannot take the lock.
 */
export const deleteTripDocuments = async ({ database, tripId, uid, isGuest = false }) => {
  if (uid && !isGuest) {
    await clearTripDataFromDatabase({ database, tripId, uid })
    await deleteDoc(doc(database, 'trips', tripId))
    return
  }
  // Find out before anything is deleted, or the trip would be left half empty.
  const advances = await getDocs(collection(database, 'trips', tripId, 'advances'))
  if (!advances.empty) throw new Error('This trip has advance contributions. A trip admin signed in with Google must delete it.')
  await deleteCollectionDocs(database, collection(database, 'trips', tripId, 'expenses'))
  await deleteCollectionDocs(database, collection(database, 'trips', tripId, 'settlements'))
  await deleteCollectionDocs(database, collection(database, 'trips', tripId, 'activity'))
  await deleteDoc(doc(database, 'trips', tripId))
}
