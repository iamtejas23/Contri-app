import { Capacitor } from '@capacitor/core'
import { FirebaseAuthentication } from '@capacitor-firebase/authentication'
import {
  deleteUser, GoogleAuthProvider, reauthenticateWithCredential, reauthenticateWithPopup,
} from 'firebase/auth'

import { auth, db, googleProvider } from '../firebase/config'
import {
  canRequestAccountDeletion, deleteRegisteredAccountData, findAdminHandoverBlockers, loadOwnTrips,
} from '../lib/accountDeletion.js'
import { expenseDeletions } from './expenseDeletions'
import { expenseOutbox } from './expenseOutbox'
import { removeOwnPushToken } from './pushNotifications.js'

export {
  ACCOUNT_DELETION_CONFIRMATION, accountDeletionConfirmationMatches, canRequestAccountDeletion,
} from '../lib/accountDeletion.js'

let deletionInFlight = null

export const loadAccountDeletionBlockers = async (uid) => {
  if (!uid) return []
  return findAdminHandoverBlockers(await loadOwnTrips({ database: db, uid }), uid)
}

// Firebase requires a recent sign-in before deleting an account. Re-verifying
// with Google also confirms the person holding the device owns the account.
const reauthenticateWithGoogle = async (user) => {
  if (!Capacitor.isNativePlatform()) {
    await reauthenticateWithPopup(user, googleProvider)
    return
  }
  const result = await FirebaseAuthentication.signInWithGoogle({ skipNativeAuth: true })
  const idToken = result.credential?.idToken
  if (!idToken) throw new Error('Google did not confirm your account. Try again.')
  await reauthenticateWithCredential(user, GoogleAuthProvider.credential(idToken))
}

const friendlyError = (error) => {
  if (error?.code === 'auth/user-mismatch') return new Error('Choose the same Google account you are signed in with.')
  if (error?.code === 'auth/popup-closed-by-user' || error?.code === 'auth/cancelled-popup-request') {
    return new Error('Google confirmation was cancelled. Your account was not deleted.')
  }
  if (error?.code === 'auth/requires-recent-login') return new Error('Please confirm with Google again, then retry.')
  if (error?.code === 'auth/network-request-failed') return new Error('Check your connection and try again. Your account was not deleted.')
  return error instanceof Error ? error : new Error('Your account could not be deleted.')
}

export const deleteCurrentAccount = async () => {
  const user = auth.currentUser
  if (!canRequestAccountDeletion(user)) throw new Error('Sign in with your Google account before deleting it.')
  if (deletionInFlight) return deletionInFlight

  deletionInFlight = (async () => {
    try {
      await reauthenticateWithGoogle(user)
    } catch (error) {
      throw friendlyError(error)
    }
    const current = auth.currentUser
    if (!current || current.uid !== user.uid) throw new Error('Your session changed. Sign in again and retry.')

    try {
      await removeOwnPushToken(current.uid, { forgetPreference: true })
    } catch {
      // All device tokens are removed below as part of the personal-data cleanup.
    }
    const cleanup = await deleteRegisteredAccountData({ database: db, user: current })
    try {
      await deleteUser(current)
    } catch (error) {
      const wrapped = friendlyError(error)
      throw Object.assign(new Error(`${wrapped.message} Your personal data was removed; retry to finish deleting the sign-in account.`), {
        code: error?.code, cleanup,
      })
    }
    await expenseOutbox.clearUser(user.uid)
    await expenseDeletions.clearUser(user.uid)
    return { authDeleted: true, cleanup }
  })().finally(() => {
    deletionInFlight = null
  })

  return deletionInFlight
}
