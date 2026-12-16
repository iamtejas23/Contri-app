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
import { AuthContext } from './auth-context'

const AUTH_RESTORE_TIMEOUT_MS = 15000
const SIGN_OUT_RELOAD_DELAY_MS = 1200

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null)
  const [profile, setProfile] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let unsubscribeProfile = () => {}
    let generation = 0
    let initializationTimeout
    let hadUser = false

    const startInitializationFailsafe = () => {
      clearTimeout(initializationTimeout)
      initializationTimeout = setTimeout(() => setLoading(false), AUTH_RESTORE_TIMEOUT_MS)
    }

    startInitializationFailsafe()

    const unsubscribeAuth = onAuthStateChanged(auth, async (nextUser) => {
      const currentGeneration = ++generation
      clearTimeout(initializationTimeout)
      unsubscribeProfile()
      setProfile(null)
      setLoading(true)

      if (!nextUser) {
        setUser(null)
        setLoading(false)
        if (hadUser) {
          // Covers sign-out and both account deletion flows. Cached trips must
          // not stay readable for the next person on this device. Firestore
          // cannot be reused after this, so reload once messages were readable.
          hadUser = false
          clearFirestoreCache()
            .catch(() => { /* Another open tab still uses the cache and clears it itself. */ })
            .finally(() => setTimeout(() => globalThis.location.reload(), SIGN_OUT_RELOAD_DELAY_MS))
        }
        return
      }

      hadUser = true
      setUser(nextUser)
      startInitializationFailsafe()

      try {
        await ensureUserProfile(nextUser)
        if (currentGeneration !== generation) return
        unsubscribeProfile = onSnapshot(
          doc(db, 'users', nextUser.uid),
          (snapshot) => {
            if (currentGeneration !== generation) return
            clearTimeout(initializationTimeout)
            setProfile(
              snapshot.exists()
                ? {
                    uid: snapshot.id,
                    ...snapshot.data(),
                  }
                : null,
            )
            setLoading(false)
          },
          () => {
            if (currentGeneration !== generation) return
            clearTimeout(initializationTimeout)
            setProfile(null)
            setLoading(false)
          },
        )
      } catch {
        if (currentGeneration !== generation) return
        clearTimeout(initializationTimeout)
        setProfile(null)
        setLoading(false)
      }
    })

    return () => {
      generation += 1
      clearTimeout(initializationTimeout)
      unsubscribeAuth()
      unsubscribeProfile()
    }
  }, [])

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
