// Account actions without a connection must answer at once. A plain Firestore
// write would wait for the network and leave the person on a spinner.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'

import { createServer } from 'vite'

const stubs = [
  [/firebase\/config(\.js)?$/, 'export const auth = { currentUser: { uid: "asha", isAnonymous: false } }; export const db = globalThis.__offlineDb; export const googleProvider = {}'],
  [/^\.\.?\/.*lib\/errors(\.js)?$/, 'export const notifyFirebaseError = () => {}'],
]
const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
const stored = new Map()
let server

before(async () => {
  const { initializeApp } = await import('firebase/app')
  const { disableNetwork, getFirestore } = await import('firebase/firestore')
  globalThis.__offlineDb = getFirestore(initializeApp({ projectId: 'demo-contri-offline' }, 'offline-account'))
  await disableNetwork(globalThis.__offlineDb)
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: false } })
  globalThis.localStorage = { getItem: (key) => stored.get(key) ?? null, setItem: (key, value) => stored.set(key, value), removeItem: (key) => stored.delete(key) }
  server = await createServer({
    appType: 'custom', configFile: false, logLevel: 'error', optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, ws: false },
    plugins: [{
      name: 'offline-stubs',
      enforce: 'pre',
      resolveId(source) {
        const index = stubs.findIndex(([pattern]) => source.startsWith('.') && pattern.test(source))
        return index < 0 ? null : `\0stub-${index}`
      },
      load: (id) => (id.startsWith('\0stub-') ? stubs[Number(id.slice(6))][1] : null),
    }],
  })
})
after(async () => {
  await server?.close()
  const { terminate } = await import('firebase/firestore')
  await terminate(globalThis.__offlineDb)
  Object.defineProperty(globalThis, 'navigator', originalNavigator)
  delete globalThis.localStorage
})

const answers = (promise) => Promise.race([
  promise.then(() => 'saved', (error) => error.code || error.message),
  new Promise((resolve) => { setTimeout(() => resolve('hangs'), 1500) }),
])

test('removing this device from push (part of signing out) answers at once and keeps the token on record', async () => {
  stored.set('contri-push-token:asha', JSON.stringify({ id: 'token-1', token: 'x' }))
  const { removeOwnPushToken } = await server.ssrLoadModule('/src/services/pushNotifications.js')
  assert.equal(await answers(removeOwnPushToken('asha')), 'offline')
  assert.ok(stored.has('contri-push-token:asha'), 'the next attempt still knows what to remove')
})

test('saving a profile answers at once', async () => {
  const { updateUserProfileDoc } = await server.ssrLoadModule('/src/services/users.js')
  assert.equal(await answers(updateUserProfileDoc({ uid: 'asha', name: 'Asha' })), 'offline')
})
