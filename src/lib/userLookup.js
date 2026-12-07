import { deleteDoc, doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore'

// Invite-by-email index: /userLookup/{lower-cased verified email} -> { uid, name, photoURL }.
// Firestore rules let only the owner of a verified email write its entry and
// allow single-document reads by exact address (no listing). It deliberately
// excludes the UPI ID and other profile fields.

export const USER_LOOKUP_COLLECTION = 'userLookup'

export const normalizeLookupEmail = (email) => String(email || '').trim().toLowerCase()

const isValidLookupEmail = (email) => email.length > 3 && email.length <= 320 && !email.includes('/') && /^[^\s@]+@[^\s@]+$/.test(email)

export const canPublishUserLookup = (user) => Boolean(
  user?.uid
  && user.isAnonymous !== true
  && user.emailVerified === true
  && isValidLookupEmail(normalizeLookupEmail(user.email)),
)

export const publishUserLookup = async ({ database, user, name, photoURL = '' }) => {
  if (!database || !canPublishUserLookup(user)) return false
  const ref = doc(database, USER_LOOKUP_COLLECTION, normalizeLookupEmail(user.email))
  const safeName = String(name || user.displayName || 'Traveler').trim().slice(0, 120) || 'Traveler'
  const safePhoto = typeof photoURL === 'string' && photoURL.length <= 2048 ? photoURL : ''
  const existing = await getDoc(ref)
  const current = existing.exists() ? existing.data() : null
  if (current && current.uid === user.uid && current.name === safeName && (current.photoURL || '') === safePhoto) return false
  await setDoc(ref, { uid: user.uid, name: safeName, photoURL: safePhoto, updatedAt: serverTimestamp() })
  return true
}

export const findUserByLookupEmail = async ({ database, email }) => {
  const key = normalizeLookupEmail(email)
  if (!database || !isValidLookupEmail(key)) return null
  const snapshot = await getDoc(doc(database, USER_LOOKUP_COLLECTION, key))
  if (!snapshot.exists()) return null
  const data = snapshot.data()
  if (typeof data?.uid !== 'string' || !data.uid) return null
  return {
    uid: data.uid,
    name: data.name || 'Traveler',
    // The inviter typed this address; it is not read from the private profile.
    email: key,
    ...(data.photoURL ? { photoURL: data.photoURL } : {}),
  }
}

export const removeUserLookup = async ({ database, user }) => {
  if (!database || !user?.uid) return false
  const key = normalizeLookupEmail(user.email)
  if (!isValidLookupEmail(key)) return false
  const ref = doc(database, USER_LOOKUP_COLLECTION, key)
  const snapshot = await getDoc(ref)
  if (!snapshot.exists() || snapshot.data()?.uid !== user.uid) return false
  await deleteDoc(ref)
  return true
}
