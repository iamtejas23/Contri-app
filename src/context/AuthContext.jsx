import { onAuthStateChanged } from 'firebase/auth'
import { doc, onSnapshot } from 'firebase/firestore'
import { useEffect, useMemo, useState } from 'react'

import { auth, clearFirestoreCache, db } from '../firebase/config'
import {
  createGuestAccount,
  ensureUserProfile,
  loginWithGoogle,
  loginWithNativeGoogle,
  logoutUser,
} from '../services/auth'
import { updateUserProfileDoc } from '../services/users'
import { startAuthSession } from '../lib/authSession.js'
import { AuthContext } from './auth-context'

const SIGN_OUT_RELOAD_DELAY_MS = 1200

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null)
  const [profile, setProfile] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => startAuthSession({
    subscribeAuth: (listener) => onAuthStateChanged(auth, listener),
    syncProfile: ensureUserProfile,
    subscribeProfile: (uid, onNext, onError) => onSnapshot(
      doc(db, 'users', uid),
      (snapshot) => onNext(snapshot.exists() ? { uid: snapshot.id, ...snapshot.data() } : null),
      onError,
    ),
    onUser: setUser,
    onProfile: setProfile,
    onLoading: setLoading,
    // Covers sign-out and both account deletion flows. Cached trips must not
    // stay readable for the next person on this device. Firestore cannot be
    // reused after this, so reload once messages were readable.
    onSignedOut: () => {
      clearFirestoreCache()
        .catch(() => { /* Another open tab still uses the cache and clears it itself. */ })
        .finally(() => setTimeout(() => globalThis.location.reload(), SIGN_OUT_RELOAD_DELAY_MS))
    },
  }), [])

  const value = useMemo(
    () => ({
      user,
      profile,
      loading,
      loginWithGoogle,
      loginWithNativeGoogle,
      createGuestAccount,
      logout: logoutUser,
      updateProfileDetails: async ({ name, photoURL, upiId = '' }) => {
        if (!user) {
          return
        }

        await updateUserProfileDoc({
          uid: user.uid,
          name,
          photoURL,
          upiId,
        })
      },
    }),
    [loading, profile, user],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
