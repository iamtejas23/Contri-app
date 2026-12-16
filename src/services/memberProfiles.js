import { collection, getDocs, query, runTransaction, serverTimestamp, where } from 'firebase/firestore'

import { buildMemberFromIdentity } from '../lib/utils.js'

export const syncTripMemberProfile = async ({ database, uid, name, photoURL = '', upiId }) => {
  if (!database || !uid) return

  const tripsSnapshot = await getDocs(
    query(collection(database, 'trips'), where('memberIds', 'array-contains', uid)),
  )

  // One trip that refuses (for example while it is being cleared) must not stop the others.
  const results = await Promise.allSettled(tripsSnapshot.docs.map((listed) => runTransaction(database, async (transaction) => {
    const tripSnapshot = await transaction.get(listed.ref)
    const currentMembers = tripSnapshot.data()?.members
    if (!Array.isArray(currentMembers)) return
    const currentMember = currentMembers.find((member) => member.uid === uid)
    if (!currentMember) return

    const safeName = name || currentMember.name || 'Traveler'
    const safeUpi = upiId === undefined ? currentMember.upiId || '' : upiId
    const currentPhoto = currentMember.photoURL || ''
    if (currentMember.name === safeName && (currentMember.upiId || '') === safeUpi && currentPhoto === photoURL) return

    const members = currentMembers.map((member) =>
      member.uid === uid
        ? buildMemberFromIdentity({
            ...member,
            uid,
            name: safeName,
            upiId: safeUpi,
            photoURL,
          }, member.role)
        : member,
    )

    transaction.update(listed.ref, {
      members,
      updatedAt: serverTimestamp(),
    })
  })))
  const failed = results.find((result) => result.status === 'rejected')
  if (failed) throw failed.reason
}
