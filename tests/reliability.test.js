// Regressions from the December 2026 reliability audit that need no server.
// The timezone is fixed to India, where the UTC day is still yesterday until 05:30.
globalThis.process.env.TZ = 'Asia/Kolkata'

import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

import { buildPushNotificationContent } from '../api/_lib/pushContent.js'
import { createPushDispatchHandler } from '../api/_lib/pushDispatch.js'
import { getActivityText } from '../src/lib/activity.js'
import { validateAdvanceInput } from '../src/lib/advances.js'
import { buildDashboardMetrics, computeBalances } from '../src/lib/balances.js'
import { formatDate, toDateStamp } from '../src/lib/date.js'
import { assertStillCurrent, EXPENSE_EDIT_FIELDS } from '../src/lib/editConflict.js'
import { buildExpensesCsv } from '../src/lib/expensesCsv.js'
import { notificationDestination } from '../src/lib/notifications.js'
import { commitOnline } from '../src/lib/onlineWrite.js'
import { findOpenExpense } from '../src/lib/openExpense.js'
import { isShareCancelled } from '../src/lib/share.js'
import { clearAllNotificationsFromDatabase } from '../src/services/notificationClearing.js'
import { publishTripInvitationPreview } from '../src/services/tripInvitationPreview.js'

const coded = (code) => Object.assign(new Error(code), { code })
const offline = async (run) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: false } })
  try { await run() } finally { Object.defineProperty(globalThis, 'navigator', original) }
}

test('a saved date survives being edited in India, and "today" is the local day', () => {
  assert.equal(new Date().getTimezoneOffset(), -330)
  assert.equal(toDateStamp('2026-12-10'), '2026-12-10')
  assert.equal(toDateStamp(new Date('2026-12-10T20:00:00Z')), '2026-12-11') // 01:30 on the 11th
  assert.equal(toDateStamp({ toDate: () => new Date('2026-12-10T20:00:00Z') }), '2026-12-11')
  assert.equal(toDateStamp('not a date'), '')
  const { dailyData } = buildDashboardMetrics({
    trip: { currency: 'INR', members: [{ uid: 'a' }] },
    expenses: [{ id: 'old', amount: 10, paidBy: 'a', createdAt: new Date('2026-12-10T20:00:00Z') }],
  })
  assert.equal(dailyData[0].date, '2026-12-11')
})

test('no screen derives a calendar day from a UTC string', () => {
  const files = readdirSync(new URL('../src/', import.meta.url), { recursive: true }).filter((name) => /\.jsx?$/.test(name))
  const offenders = files.filter((name) => {
    const source = readFileSync(new URL(`../src/${name}`, import.meta.url), 'utf8')
      .replace(/const isIsoDate = [\s\S]*?\n}\n/, '') // Parses and prints UTC on purpose.
    return source.includes('toISOString().slice(0, 10)')
  })
  assert.deepEqual(offenders, [])
})

test('activity text shows names and titles exactly as typed', () => {
  const members = { a: { name: 'Asha $$' }, b: { name: 'B {to}' }, c: { name: 'Chetan' } }
  const text = (message, meta) => getActivityText({ actorUid: 'a', message, meta }, members, 'INR')
  assert.equal(text('{actor} added {title} for {amount}.', { title: 'Tea $& {amount}', amount: 5 }), 'Asha $$ added Tea $& {amount} for ₹5.00.')
  assert.equal(text('{actor} recorded a settlement from {from} to {to} for {amount}.', { from: 'b', to: 'c', amount: 5 }),
    'Asha $$ recorded a settlement from B {to} to Chetan for ₹5.00.')
})

test('advance amounts respect currencies without decimals', () => {
  const body = (currency) => buildPushNotificationContent({
    eventType: 'advance_recorded', trip: { name: 'T', currency }, record: { amountPaise: 5000 }, activity: { actorName: 'A' },
  }).body
  assert.match(body('JPY'), /5,000/)
  assert.match(body('INR'), /₹50 in T/)
  const error = (currency) => validateAdvanceInput({ memberUid: 'a', memberIds: ['a'], amount: '999999999', paymentDate: '2026-12-10', currency }).error
  assert.equal(error('INR'), 'Advance cannot exceed ₹10,00,000.')
  assert.match(error('USD'), /\$1,000,000/)
})

test('CSV export neutralises formulas and keeps Marathi readable in Excel', () => {
  const csv = buildExpensesCsv({
    trip: { currency: 'INR' }, membersMap: { a: { name: '+Asha' } },
    expenses: [{ title: '=HYPERLINK("http://evil.test")', amount: 450.5, paidBy: 'a', date: '2026-12-10', note: 'चहा' }],
  })
  assert.equal(csv.charCodeAt(0), 0xFEFF)
  assert.match(csv, /'=HYPERLINK/)
  assert.match(csv, /'\+Asha/)
  assert.match(csv, /,450\.5,INR,/)
  assert.match(csv, /चहा/)
})

test('an open expense dialog follows the live record and closes when it is deleted', () => {
  const before = [{ id: 'x', receiptFiles: {} }]
  const after = [{ id: 'x', receiptFiles: { f: {} } }]
  assert.equal(findOpenExpense(before, 'x', ''), before[0])
  assert.equal(findOpenExpense(after, 'x', ''), after[0])
  assert.equal(findOpenExpense(after, '', 'x'), after[0])
  assert.equal(findOpenExpense([], 'x', ''), null)
  assert.equal(findOpenExpense(after, '', ''), null)
})

test('a notification opens its own expense', () => {
  assert.equal(notificationDestination({ tripId: 't 1', expenseId: 'e1' }), '/trips/t%201?tab=expenses&expenseId=e1')
  assert.equal(notificationDestination({ tripId: 't1' }), '/trips/t1?tab=expenses')
  assert.equal(notificationDestination({}), '/')
})

test('closing the share sheet is not an error', () => {
  assert.equal(isShareCancelled(new Error('Share canceled')), true)
  assert.equal(isShareCancelled(new Error('No app can share this')), false)
})

test('an edit is refused when the record changed, but not for an added receipt', () => {
  const base = { title: 'Diesel', amount: 900, splitAmong: [{ uid: 'a', value: 1 }], receiptFiles: {} }
  const check = (data) => assertStillCurrent({ snapshot: { exists: () => Boolean(data), data: () => data }, base, fields: EXPENSE_EDIT_FIELDS, label: 'expense' })
  assert.doesNotThrow(() => check({ ...base, receiptFiles: { f: {} }, updatedAt: 1 }))
  assert.throws(() => check({ ...base, amount: 800 }), /Someone else changed/)
  assert.throws(() => check(null), /already deleted/)
})

test('a dead connection fails at once instead of queueing the change', () => offline(async () => {
  await assert.rejects(publishTripInvitationPreview({ database: {}, trip: {}, tripId: 't' }), { code: 'offline' })
  await assert.rejects(commitOnline({}, () => {}), { code: 'offline' })
  await assert.rejects(clearAllNotificationsFromDatabase({ uid: '', database: {} }))
}))

/** Documents in memory; `answers` decides what the caller hears after each run. */
const createFakeRun = (answers) => {
  const saved = new Map()
  const run = async (_database, update) => {
    await update({
      get: async (ref) => ({ exists: () => saved.has(ref.id) }),
      set: (ref, data) => { saved.set(ref.id, data) },
    })
    const answer = answers.shift()
    if (answer) throw coded(answer)
  }
  return { saved, run }
}

test('asking again after every answer was lost saves one copy; a later identical request saves another', async () => {
  let serial = 0
  let time = 0
  const submit = ({ run }) => commitOnline({}, (writer) => {
    serial += 1
    writer.set({ id: `doc-${serial}` }, { amount: 50 })
    return `doc-${serial}`
  }, { retryKey: 'same-form', run, now: () => time })

  const server = createFakeRun(['unavailable', null, null])
  await assert.rejects(submit(server), { code: 'unavailable' })
  assert.equal(await submit(server), 'doc-1')
  assert.equal(server.saved.size, 1)
  assert.equal(await submit(server), 'doc-2', 'a confirmed save is never confused with a new one')
  assert.equal(server.saved.size, 2)

  const stale = createFakeRun(['unavailable', null])
  await assert.rejects(submit(stale))
  time += 6 * 60 * 1000
  await submit(stale)
  assert.equal(stale.saved.size, 2, 'old failures are forgotten')

  const refused = createFakeRun(['permission-denied', null])
  await assert.rejects(submit(refused))
  await submit(refused)
  assert.equal(refused.saved.size, 2, 'a definite refusal starts afresh')
})

test('one unreachable member does not cost the others their push', async () => {
  const at = new Date()
  const run = async (failing) => {
    const sent = []
    let claims = 0
    const trip = { name: 'Goa', currency: 'INR', createdBy: 'actor', memberIds: ['actor', 'm1', 'm2'], members: [] }
    const docs = {
      'trips/t': trip,
      'trips/t/activity/e': { type: 'trip_member_joined', actorUid: 'actor', actorName: 'A', timestamp: at },
    }
    const ref = (path) => ({
      get: async () => ({ exists: Boolean(docs[path]), data: () => docs[path] }),
      collection: (name) => collection(`${path}/${name}`),
      update: async () => {},
      delete: async () => { claims -= 1 },
    })
    const collection = (path) => ({
      doc: (id) => ref(`${path}/${id}`),
      get: async () => ({ docs: [{ ref: ref('token'), data: () => ({ token: `${path}-token-long-enough`, platform: 'android' }) }] }),
    })
    const project = globalThis.process.env.FIREBASE_PROJECT_ID = 'demo-push'
    const services = {
      projectId: project,
      auth: {
        verifyIdToken: async () => ({ uid: 'actor', aud: project, iss: `https://securetoken.google.com/${project}`, firebase: { sign_in_provider: 'google.com' } }),
        getUser: async (uid) => { if (failing.includes(uid)) throw coded('auth/internal-error'); return { providerData: [{}] } },
      },
      firestore: { collection, runTransaction: async (work) => work({ get: async () => ({ exists: false }), create: () => { claims += 1 } }) },
      messaging: { sendEachForMulticast: async ({ tokens }) => { sent.push(...tokens); return { successCount: tokens.length, failureCount: 0, responses: tokens.map(() => ({ success: true })) } } },
      FieldValue: { serverTimestamp: () => at },
    }
    const response = { setHeader() {}, status(code) { this.statusCode = code; return this }, json() { return this } }
    await createPushDispatchHandler({ getServices: () => services })({
      method: 'POST', headers: { authorization: 'Bearer token' }, body: { tripId: 't', eventId: 'e', eventType: 'trip_member_joined' },
    }, response)
    return { status: response.statusCode, sent, claims }
  }
  assert.deepEqual(await run(['m1']), { status: 200, sent: ['users/m2/deviceTokens-token-long-enough'], claims: 1 })
  assert.deepEqual(await run(['m1', 'm2']), { status: 503, sent: [], claims: 0 }, 'nothing sent: the claim is released')
})

test('balances always add up to zero, for every split mode and currency', () => {
  let seed = 7
  const random = (limit) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % limit }
  for (const currency of ['INR', 'JPY']) {
    const unit = currency === 'JPY' ? 1 : 100
    for (let round = 0; round < 300; round += 1) {
      const members = Array.from({ length: 2 + random(6) }, (_, index) => ({ uid: `m${index}` }))
      const expenses = Array.from({ length: 1 + random(6) }, (_, id) => {
        const splitMode = ['equal', 'percentage', 'shares', 'exact'][random(4)]
        const minor = 1 + random(999999)
        const people = members.slice(0, 1 + random(members.length))
        const splitAmong = people.map(({ uid }, index) => ({
          uid,
          value: splitMode === 'exact' ? (index ? 0 : minor / unit) : splitMode === 'percentage' ? (index ? 0 : 100) : 1 + random(5),
        }))
        return { id: String(id), amount: minor / unit, paidBy: members[random(members.length)].uid, splitMode, splitAmong }
      })
      const settlements = [{ from: 'm0', to: 'm1', amount: (1 + random(9999)) / unit }, { from: 'gone', to: 'm0', amount: 3 }]
      const balances = computeBalances({ trip: { currency, members }, expenses, settlements })
      assert.equal(balances.reduce((sum, entry) => sum + Math.round(entry.net * unit), 0), 0)
      assert.equal(balances.reduce((sum, entry) => sum + Math.round(entry.share * unit), 0), expenses.reduce((sum, entry) => sum + Math.round(entry.amount * unit), 0))
    }
  }
  assert.equal(formatDate('2026-12-10', 'dd MMM yyyy'), '10 Dec 2026')
})
