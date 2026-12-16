import { updateProfile } from 'firebase/auth'
import { doc } from 'firebase/firestore'

import { auth, db } from '../firebase/config'
import { notifyFirebaseError } from '../lib/errors'
import { commitOnline } from '../lib/onlineWrite.js'
import { findUserByLookupEmail, publishUserLookup } from '../lib/userLookup.js'
import { syncTripMemberProfile } from './memberProfiles.js'

export const findUserByEmail = async (email) => {
  try {
    // Exact-address lookup through the invite index. User profiles themselves
    // are private, so registered users cannot enumerate names, emails or UPI IDs.
    return await findUserByLookupEmail({ database: db, email })
  } catch (error) {
    notifyFirebaseError(error, 'We could not look up that user.')
    throw error
  }
}

export { syncTripMemberProfile } from './memberProfiles.js'

export const updateUserProfileDoc = async ({ uid, name, photoURL = '', upiId = '' }) => {
  try {
    const safeName = name.trim()
    const safeUpi = upiId.trim()
    await commitOnline(db, (writer) => writer.set(
      doc(db, 'users', uid),
      {
        name: safeName,
        email: auth.currentUser?.email?.toLowerCase() || '',
        photoURL,
        upiId: safeUpi,
      },
      { merge: true },
    ))

    if (auth.currentUser) {
      await updateProfile(auth.currentUser, {
        displayName: safeName,
        photoURL,
      })
    }

    await syncTripMemberProfile({ database: db, uid, name: safeName, photoURL, upiId: safeUpi })
    if (auth.currentUser?.uid === uid) {
      try {
        await publishUserLookup({ database: db, user: auth.currentUser, name: safeName, photoURL })
      } catch {
        // The invite index is refreshed again on the next sign-in.
      }
    }
  } catch (error) {
    notifyFirebaseError(error, 'We could not save your profile changes.')
    throw error
  }
}
