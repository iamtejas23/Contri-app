// The push path from the server's message to what Android shows and where a tap leads.
// Firebase and FCM are stand-ins: no real notification is sent.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import process from 'node:process'
import { test } from 'node:test'

import { createPushDispatchHandler } from '../api/_lib/pushDispatch.js'
import { PUSH_CHANNELS } from '../api/_lib/pushContent.js'
import { getPushDestination } from '../src/lib/pushNavigation.js'

const root = fileURLToPath(new URL('..', import.meta.url))
const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8')

// Production failed before any of this code ran, so check the endpoint as a fresh
// server process does: loaded on its own, with no Firebase credentials at all.
// Vercel's Node runtime cannot require() an ES module, though recent Node can, so
// the flag turns that off here too. Without it, jose 6 inside jwks-rsa passed
// locally and crashed every request on Vercel (ERR_REQUIRE_ESM).
test('the push endpoint loads on its own and answers without credentials instead of crashing', () => {
  const script = `
    const { default: handler } = await import('./api/push/dispatch.js')
    const reply = (method, headers = {}) => new Promise((resolve) => {
      const res = { headers: {}, setHeader(k, v) { this.headers[k] = v }, status(code) { this.code = code; return this },
        json(body) { resolve([this.code, body.error]); return this }, end() { resolve([this.code, null]); return this } }
      handler({ method, headers, body: {} }, res)
    })
    console.log(JSON.stringify([
      await reply('OPTIONS', { origin: 'https://localhost' }),
      await reply('POST'),
      await reply('POST', { authorization: 'Bearer test' }),
    ]))`
  const env = { PATH: process.env.PATH, HOME: process.env.HOME }
  const run = spawnSync(process.execPath, ['--no-experimental-require-module', '--input-type=module', '-e', script], { cwd: root, env, encoding: 'utf8' })
  assert.equal(run.status, 0, run.stderr)
  assert.deepEqual(JSON.parse(run.stdout.trim().split('\n').at(-1)), [[204, null], [401, 'AUTH_REQUIRED'], [400, 'EVENT_INVALID']])
})

const services = (tokens) => {
  const sent = []
  const trip = { name: 'Goa', currency: 'INR', createdBy: 'actor-a', memberIds: ['actor-a', 'member-a'], members: [{ uid: 'actor-a', name: 'Asha' }, { uid: 'member-a', name: 'Ravi' }] }
  const createdAt = new Date()
  const expense = { createdBy: 'actor-a', paidBy: 'actor-a', title: 'Dinner', amount: 1200, splitAmong: [{ uid: 'actor-a' }, { uid: 'member-a' }], createdAt }
  const activity = { type: 'expense_created', actorUid: 'actor-a', timestamp: createdAt, meta: { expenseId: 'expense-a', title: 'Dinner', amount: 1200 } }
  const tokenDocs = tokens.map((item) => ({ ref: { delete: async () => {} }, data: () => item }))
  const ref = (path) => ({
    async get() {
      if (path === 'trips/trip-a') return { exists: true, data: () => trip }
      if (path === 'trips/trip-a/expenses/expense-a') return { exists: true, data: () => expense }
      if (path === 'trips/trip-a/activity/activity-a') return { exists: true, data: () => activity }
      return { exists: false }
    },
    collection: (name) => collection(`${path}/${name}`),
    async update() {},
    async delete() {},
  })
  const collection = (path) => ({
    doc: (id) => ref(`${path}/${id}`),
    async get() { return { docs: path === 'users/member-a/deviceTokens' ? tokenDocs : [] } },
  })
  return {
    sent,
    getServices: () => ({
      projectId: 'contri-app-33f5a',
      auth: {
        verifyIdToken: async () => ({ uid: 'actor-a', aud: 'contri-app-33f5a', iss: 'https://securetoken.google.com/contri-app-33f5a', firebase: { sign_in_provider: 'google.com' } }),
        getUser: async (uid) => ({ uid, disabled: false, providerData: [{ providerId: 'google.com' }] }),
      },
      firestore: { collection, runTransaction: async (work) => work({ get: async () => ({ exists: false }), create() {} }) },
      messaging: {
        sendEachForMulticast: async ({ tokens: to, ...message }) => {
          sent.push({ to, message })
          return { successCount: to.length, failureCount: 0, responses: to.map(() => ({ success: true })) }
        },
      },
      FieldValue: { serverTimestamp: () => 'now' },
    }),
  }
}

const send = async (tokens) => {
  process.env.FIREBASE_PROJECT_ID = 'contri-app-33f5a'
  const fake = services(tokens)
  const res = { setHeader() {}, status(code) { this.code = code; return this }, json(body) { this.body = body; return this } }
  await createPushDispatchHandler({ getServices: fake.getServices })({
    method: 'POST',
    headers: { authorization: 'Bearer test' },
    body: { tripId: 'trip-a', eventId: 'activity-a', eventType: 'expense_created' },
  }, res)
  return { res, sent: fake.sent }
}

const token = 'f'.repeat(40)

test('sending: a new expense reaches the other member’s device and reports what FCM accepted', async () => {
  const { res, sent } = await send([{ token, platform: 'android', soundEnabled: true }])
  assert.equal(res.code, 200)
  assert.deepEqual(res.body, { sent: 1, failed: 0, duplicate: false })
  assert.deepEqual(sent.map((item) => item.to), [[token]])
})

test('sending: nothing is reported as delivered when the other member has no device', async () => {
  const { res, sent } = await send([])
  assert.equal(res.code, 200)
  assert.equal(res.body.sent, 0)
  assert.equal(sent.length, 0)
})

test('background: the message carries a visible notification on a channel the app creates', async () => {
  const [{ message }] = (await send([{ token, platform: 'android', soundEnabled: true }])).sent
  // A notification payload is drawn by Android itself while the app is closed or in the background.
  assert.equal(typeof message.notification.title, 'string')
  assert.ok(message.notification.title && message.notification.body)
  assert.equal(message.android.priority, 'high')
  const client = await read('src/services/pushNotifications.js')
  for (const channel of Object.values(PUSH_CHANNELS)) assert.match(client, new RegExp(`'${channel}'`))
  assert.ok(Object.values(PUSH_CHANNELS).includes(message.android.notification.channelId))
  const manifest = await read('android/app/src/main/AndroidManifest.xml')
  assert.match(manifest, /android\.permission\.POST_NOTIFICATIONS/)
  assert.match(manifest, /default_notification_channel_id" android:value="contri_updates_v2"/)
})

test('silent devices get the silent channel and sound devices the audible one', async () => {
  const { sent } = await send([{ token, platform: 'android', soundEnabled: true }, { token: 'g'.repeat(40), platform: 'android', soundEnabled: false }])
  assert.deepEqual(sent.map((item) => item.message.android.notification.channelId).sort(), [PUSH_CHANNELS.audible, PUSH_CHANNELS.silent].sort())
})

test('foreground: the Android plugin shows the banner while Contri is open', async () => {
  const config = JSON.parse(await read('capacitor.config.json'))
  assert.deepEqual(config.plugins.PushNotifications.presentationOptions, ['alert'])
  // The plugin draws a foreground notification only when this option is set.
  const plugin = await read('node_modules/@capacitor/push-notifications/android/src/main/java/com/capacitorjs/plugins/pushnotifications/PushNotificationsPlugin.java')
  assert.match(plugin, /getArray\("presentationOptions"\)[\s\S]*contains\("alert"\)[\s\S]*notificationManager\.notify\(/)
})

test('tapping: the notification opens the trip tab the message names', async () => {
  const [{ message }] = (await send([{ token, platform: 'android', soundEnabled: false }])).sent
  assert.deepEqual(message.data, { eventType: 'expense_created', tripId: 'trip-a', recordId: 'expense-a', destination: 'expenses' })
  assert.equal(getPushDestination(message.data), '/trips/trip-a?tab=expenses&expenseId=expense-a')
  const provider = await read('src/context/PushNotificationsContext.jsx')
  assert.match(provider, /addListener\('pushNotificationActionPerformed'/)
  assert.match(provider, /addListener\('registration'/)
})
