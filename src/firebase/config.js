import { initializeApp } from 'firebase/app'
import { connectAuthEmulator, getAuth, GoogleAuthProvider, indexedDBLocalPersistence, initializeAuth } from 'firebase/auth'
import { Capacitor } from '@capacitor/core'
import {
  clearIndexedDbPersistence,
  connectFirestoreEmulator,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  persistentSingleTabManager,
  terminate,
} from 'firebase/firestore'

import { resolveFirebaseAuthDomain } from '../lib/firebaseAuthDomain.js'

const projectId = import.meta.env.VITE_FIREBASE_PROJECT_ID

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: resolveFirebaseAuthDomain(projectId, import.meta.env.VITE_FIREBASE_AUTH_DOMAIN),
  projectId,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID,
}

const app = initializeApp(firebaseConfig)

export const analyticsPromise =
  typeof window !== 'undefined'
    ? import('firebase/analytics')
        .then(async ({ getAnalytics, isSupported }) =>
          ((await isSupported()) ? getAnalytics(app) : null),
        )
        .catch(() => null)
    : Promise.resolve(null)

export const auth = Capacitor.isNativePlatform()
  ? initializeAuth(app, { persistence: indexedDBLocalPersistence })
  : getAuth(app)

// Trips stay readable without a connection. Android runs exactly one WebView, so
// it takes the cache over at once instead of waiting for the lease of a process
// Android has killed; browsers share the cache between tabs. If IndexedDB is not
// available the SDK falls back to its in-memory cache by itself.
export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({
    tabManager: Capacitor.isNativePlatform()
      ? persistentSingleTabManager({ forceOwnership: true })
      : persistentMultipleTabManager(),
  }),
})

// Local testing only: needs an explicit flag and refuses any real project.
if (import.meta.env.VITE_FIREBASE_EMULATOR_HOST && projectId?.startsWith('demo-')) {
  const host = import.meta.env.VITE_FIREBASE_EMULATOR_HOST
  connectAuthEmulator(auth, `http://${host}:9099`, { disableWarnings: true })
  connectFirestoreEmulator(db, host, 8080)
}

/**
 * Removes cached trips from this device after sign-out. The Firestore instance
 * cannot be used afterwards, so the caller must reload the page.
 */
export const clearFirestoreCache = async () => {
  await terminate(db)
  await clearIndexedDbPersistence(db)
}

export const googleProvider = new GoogleAuthProvider()

googleProvider.setCustomParameters({
  prompt: 'select_account',
})

export default app
