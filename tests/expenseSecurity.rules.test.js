// Regression suite for security audit findings H1 (stored XSS via receipt
// URLs) and M1 (expense schema, split and payer validation). Runs only against
// the local emulator with a `demo-` project ID and seeds disposable documents.
import { readFile } from 'node:fs/promises'
import { after, before, test } from 'node:test'

import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing'
import {
  deleteField, doc, FieldPath, getDoc, serverTimestamp, setDoc, updateDoc, writeBatch,
} from 'firebase/firestore'

import { generateSplitRules, SPLIT_RULES_BEGIN, SPLIT_RULES_END } from '../scripts/generate-split-rules.mjs'
import { MAX_EXACT_SPLIT_ENTRIES, MAX_SPLIT_ENTRIES } from '../src/lib/splitLimits.js'
import { buildCreateExpenseBatch } from '../src/services/expenseWrites.js'

let environment

before(async () => {
  environment = await initializeTestEnvironment({
    projectId: 'demo-contri-expense-security',
    firestore: { rules: await readFile(new URL('../firestore.rules', import.meta.url), 'utf8') },
  })
})

after(async () => environment?.cleanup())

const ADMIN = 'xs-admin'
const MEMBER = 'xs-member'
const OTHER = 'xs-other'
const OUTSIDER = 'xs-outsider'

const token = (uid) => ({ name: uid, email: `${uid}@example.test`, email_verified: true, firebase: { sign_in_provider: 'google.com' } })
const db = (uid) => environment.authenticatedContext(uid, token(uid)).firestore()
const actorFor = (uid) => ({ uid, name: uid, email: `${uid}@example.test`, photoURL: '' })
const memberEntry = (uid, role = 'member') => ({ uid, name: uid, email: `${uid}@example.test`, photoURL: '', role, upiId: '' })

const seedTrip = async (tripId, { memberIds = [ADMIN, MEMBER, OTHER], extra = {} } = {}) => {
  await environment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'trips', tripId), {
      name: 'Expense security trip',
      currency: 'INR',
      createdBy: ADMIN,
      members: memberIds.map((uid) => memberEntry(uid, uid === ADMIN ? 'admin' : 'member')),
      memberIds,
      adminIds: [ADMIN],
      allowMemberReceiptUploads: true,
      ...extra,
    })
  })
}

const seedExpense = async (tripId, expenseId, data) => {
  await environment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'trips', tripId, 'expenses', expenseId), data)
  })
}

const equalSplit = (uids) => uids.map((uid) => ({ uid, value: 1 }))

const formValues = (overrides = {}) => ({
  title: 'Dinner',
  amount: '900',
  category: 'Food',
  paidBy: MEMBER,
  date: '2026-12-01',
  note: '',
  splitMode: 'equal',
  receiptURL: '',
  splitAmong: equalSplit([ADMIN, MEMBER, OTHER]),
  ...overrides,
})

// The exact batch the app commits: expense + activity + one notification per member.
const appCreate = (uid, tripId, values, memberIds = [ADMIN, MEMBER, OTHER]) => buildCreateExpenseBatch({
  database: db(uid),
  tripId,
  tripName: 'Expense security trip',
  memberIds,
  currency: 'INR',
  values,
  actor: actorFor(uid),
}).batch.commit()

// A raw document write that bypasses all client-side validation (attacker path).
const rawExpense = (uid, overrides = {}) => ({
  title: 'Dinner',
  amount: 900,
  category: 'Food',
  paidBy: uid,
  date: '2026-12-01',
  note: '',
  splitMode: 'equal',
  splitAmong: equalSplit([ADMIN, MEMBER, OTHER]),
  receiptURL: '',
  createdBy: uid,
  createdAt: serverTimestamp(),
  updatedAt: serverTimestamp(),
  ...overrides,
})
const rawCreate = (uid, tripId, expenseId, overrides) =>
  setDoc(doc(db(uid), 'trips', tripId, 'expenses', expenseId), rawExpense(uid, overrides))

// ------------------------------------------------------------ legitimate use

test('a member records their own expense through the real app batch', async () => {
  await seedTrip('ok-member')
  await assertSucceeds(appCreate(MEMBER, 'ok-member', formValues()))
})

test('every supported split mode with valid values is accepted', async () => {
  await seedTrip('ok-modes')
  await assertSucceeds(appCreate(MEMBER, 'ok-modes', formValues({
    title: 'Exact', amount: '100.01', splitMode: 'exact',
    splitAmong: [{ uid: MEMBER, value: 33.34 }, { uid: OTHER, value: 33.33 }, { uid: ADMIN, value: 33.34 }],
  })))
  await assertSucceeds(appCreate(MEMBER, 'ok-modes', formValues({
    title: 'Percent', splitMode: 'percentage',
    splitAmong: [{ uid: MEMBER, value: 33.33 }, { uid: OTHER, value: 33.33 }, { uid: ADMIN, value: 33.34 }],
  })))
  await assertSucceeds(appCreate(MEMBER, 'ok-modes', formValues({
    title: 'Shares', splitMode: 'shares',
    splitAmong: [{ uid: MEMBER, value: 2 }, { uid: OTHER, value: 0 }, { uid: ADMIN, value: 1.5 }],
  })))
})

test('http and https receipt links are accepted', async () => {
  await seedTrip('ok-receipt')
  await assertSucceeds(appCreate(MEMBER, 'ok-receipt', formValues({ receiptURL: 'https://drive.example.test/r/1?x=1#y' })))
  await assertSucceeds(appCreate(MEMBER, 'ok-receipt', formValues({ title: 'Plain', receiptURL: 'HTTP://receipts.example.test/a.jpg' })))
})

test('an admin can record an expense paid by any trip member', async () => {
  await seedTrip('ok-admin-payer')
  await assertSucceeds(appCreate(ADMIN, 'ok-admin-payer', formValues({ paidBy: OTHER })))
})

test('firestore.rules contains the current generated split helpers', async () => {
  const rules = await readFile(new URL('../firestore.rules', import.meta.url), 'utf8')
  const start = rules.indexOf(SPLIT_RULES_BEGIN)
  const end = rules.indexOf(SPLIT_RULES_END) + SPLIT_RULES_END.length
  if (start < 0 || end < start) throw new Error('generated split rules markers missing')
  if (rules.slice(start, end) !== generateSplitRules()) {
    throw new Error('firestore.rules split helpers are stale: run node scripts/generate-split-rules.mjs --write')
  }
})

test('the largest allowed splits fit within the rules expression budget (with every notification)', async () => {
  const memberIds = [ADMIN, MEMBER, ...Array.from({ length: MAX_SPLIT_ENTRIES - 2 }, (_, index) => `xs-crowd-${index}`)]
  await seedTrip('ok-crowd', { memberIds })
  await assertSucceeds(appCreate(MEMBER, 'ok-crowd', formValues({
    splitAmong: equalSplit(memberIds),
  }), memberIds))
  await assertSucceeds(appCreate(ADMIN, 'ok-crowd', formValues({
    title: 'Shares', paidBy: memberIds[5], splitMode: 'shares',
    splitAmong: memberIds.map((uid, index) => ({ uid, value: index % 3 })),
  }), memberIds))
  for (const size of [MAX_EXACT_SPLIT_ENTRIES, MAX_EXACT_SPLIT_ENTRIES - 1, 11, 9]) {
    await assertSucceeds(appCreate(MEMBER, 'ok-crowd', formValues({
      title: `Exact ${size}`,
      splitMode: 'exact',
      amount: String(size * 12.5),
      splitAmong: memberIds.slice(0, size).map((uid) => ({ uid, value: 12.5 })),
    }), memberIds))
  }
})

test('splits beyond the caps are rejected', async () => {
  const memberIds = [ADMIN, MEMBER, ...Array.from({ length: MAX_SPLIT_ENTRIES + 5 }, (_, index) => `xs-big-${index}`)]
  await seedTrip('cap', { memberIds })
  await assertFails(rawCreate(MEMBER, 'cap', 'too-many', { splitAmong: equalSplit(memberIds.slice(0, MAX_SPLIT_ENTRIES + 1)) }))
  const exactCount = MAX_EXACT_SPLIT_ENTRIES + 1
  await assertFails(rawCreate(MEMBER, 'cap', 'exact-too-many', {
    splitMode: 'exact', amount: exactCount,
    splitAmong: memberIds.slice(0, exactCount).map((uid) => ({ uid, value: 1 })),
  }))
})

// ---------------------------------------------------------- H1: receipt URLs

test('H1: script-scheme and malformed receipt URLs are rejected on create', async () => {
  await seedTrip('h1-create')
  const payloads = [
    "javascript:alert(document.domain)",
    'JaVaScRiPt:alert(1)',
    ' javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'vbscript:msgbox(1)',
    'https://ok.example.test/a b',
    'https://',
    `https://example.test/${'a'.repeat(2048)}`,
    '//evil.example.test/x',
  ]
  for (const [index, receiptURL] of payloads.entries()) {
    await assertFails(rawCreate(MEMBER, 'h1-create', `x${index}`, { receiptURL }))
  }
  await assertFails(rawCreate(MEMBER, 'h1-create', 'not-string', { receiptURL: { href: 'javascript:alert(1)' } }))
})

test('H1: an admin cannot plant a script receipt URL by editing an expense', async () => {
  await seedTrip('h1-update')
  await seedExpense('h1-update', 'e1', rawExpense(MEMBER, { createdAt: new Date(), updatedAt: new Date() }))
  const admin = doc(db(ADMIN), 'trips', 'h1-update', 'expenses', 'e1')
  await assertFails(setDoc(admin, { receiptURL: 'javascript:alert(1)', updatedAt: serverTimestamp(), updatedBy: ADMIN }, { merge: true }))
  await assertSucceeds(setDoc(admin, { receiptURL: 'https://receipts.example.test/1', updatedAt: serverTimestamp(), updatedBy: ADMIN }, { merge: true }))
})

// ---------------------------------------------- M1: payer and split integrity

test('M1: a regular member cannot record an expense as paid by someone else', async () => {
  await seedTrip('m1-payer')
  await assertFails(appCreate(MEMBER, 'm1-payer', formValues({ paidBy: ADMIN })))
  await assertFails(rawCreate(MEMBER, 'm1-payer', 'raw', { paidBy: OTHER }))
})

test('M1: no one can name a non-member as payer', async () => {
  await seedTrip('m1-outsider-payer')
  await assertFails(rawCreate(ADMIN, 'm1-outsider-payer', 'admin', { paidBy: OUTSIDER }))
  await assertFails(rawCreate(MEMBER, 'm1-outsider-payer', 'member', { paidBy: OUTSIDER }))
})

test('M1: the audit exploit (admin-paid 1e9 with poisoned split and padding) is rejected', async () => {
  await seedTrip('m1-exploit')
  await assertFails(rawCreate(MEMBER, 'm1-exploit', 'exploit', {
    paidBy: ADMIN,
    amount: 1000000000,
    splitAmong: [{ uid: MEMBER, value: -5 }, { uid: OUTSIDER, value: 1 }],
    padding: 'x'.repeat(50000),
  }))
})

test('M1: invalid amounts are rejected', async () => {
  await seedTrip('m1-amount')
  for (const [index, amount] of [0, -1, 1000000000.5, '900', null, Number.NaN].entries()) {
    await assertFails(rawCreate(MEMBER, 'm1-amount', `a${index}`, { amount }))
  }
})

// Percentage and share values are weights the app normalises (negative
// weights count as 0), so the rules only enforce membership, uniqueness and
// the list cap for them. Exact amounts are money and must add up.
test('M1: malformed split lists are rejected', async () => {
  await seedTrip('m1-split')
  const cases = {
    missing: { splitAmong: deleteField() },
    notList: { splitAmong: 'everyone' },
    empty: { splitAmong: [] },
    exactNegative: { splitMode: 'exact', splitAmong: [{ uid: MEMBER, value: -100 }, { uid: ADMIN, value: 1000 }] },
    exactString: { splitMode: 'exact', amount: 900, splitAmong: [{ uid: MEMBER, value: '900' }] },
    exactNaN: { splitMode: 'exact', splitAmong: [{ uid: MEMBER, value: Number.NaN }] },
    exactInfinity: { splitMode: 'exact', splitAmong: [{ uid: MEMBER, value: Number.POSITIVE_INFINITY }, { uid: ADMIN, value: Number.NEGATIVE_INFINITY }] },
    nonMember: { splitAmong: [{ uid: MEMBER, value: 1 }, { uid: OUTSIDER, value: 1 }] },
    duplicate: { splitAmong: [{ uid: MEMBER, value: 1 }, { uid: MEMBER, value: 1 }] },
    duplicateDifferentValue: { splitAmong: [{ uid: MEMBER, value: 1 }, { uid: MEMBER, value: 2 }] },
    missingUid: { splitAmong: [{ value: 1 }] },
    missingExactValue: { splitMode: 'exact', splitAmong: [{ uid: MEMBER }] },
    notMap: { splitAmong: [MEMBER] },
    numericUid: { splitAmong: [{ uid: 7, value: 1 }] },
    exactMismatch: { splitMode: 'exact', splitAmong: [{ uid: MEMBER, value: 100 }, { uid: ADMIN, value: 100 }] },
    exactShort: { splitMode: 'exact', splitAmong: [{ uid: MEMBER, value: 400 }, { uid: ADMIN, value: 400 }] },
    unknownMode: { splitMode: 'everyone-but-me' },
  }
  for (const [name, overrides] of Object.entries(cases)) {
    // deleteField() is not valid in setDoc; drop the key instead.
    const data = rawExpense(MEMBER, overrides)
    if (name === 'missing') delete data.splitAmong
    await assertFails(setDoc(doc(db(MEMBER), 'trips', 'm1-split', 'expenses', name), data))
      .catch((error) => { throw new Error(`split case "${name}" was accepted: ${error.message}`) })
  }
})

test('M1: unexpected, oversized or forged fields are rejected on create', async () => {
  await seedTrip('m1-schema')
  const cases = {
    padding: { padding: 'x'.repeat(50000) },
    receiptFiles: { receiptFiles: { forged: { provider: 'supabase', path: 'trips/other/x.jpg' } } },
    forgedCreator: { createdBy: ADMIN },
    clientTime: { createdAt: new Date('2020-01-01') },
    emptyTitle: { title: '' },
    longTitle: { title: 'x'.repeat(501) },
    longNote: { note: 'x'.repeat(5001) },
    longCategory: { category: 'x'.repeat(41) },
    badDate: { date: '<img src=x onerror=alert(1)>' },
    numericCategory: { category: 7 },
  }
  for (const [name, overrides] of Object.entries(cases)) {
    await assertFails(rawCreate(MEMBER, 'm1-schema', name, overrides))
  }
})

test('M1: non-members and outsiders still cannot create expenses', async () => {
  await seedTrip('m1-outsider')
  await assertFails(rawCreate(OUTSIDER, 'm1-outsider', 'o1'))
})

// ------------------------------------------------- admin edits and legacy data

test('legacy expenses stay readable and admins can still edit them through the app payload', async () => {
  await seedTrip('legacy')
  // Shape written by older app versions: no splitAmong/splitMode, legacy
  // category, ImageKit receipt map and a non-http receipt string.
  await seedExpense('legacy', 'old', {
    title: 'Old stay', amount: 1200, category: 'Stay', paidBy: OTHER, createdBy: OTHER,
    date: '2024-03-02', receiptURL: 'imagekit:legacy-reference',
    receiptFiles: { ik1: { provider: 'imagekit', url: 'https://ik.example.test/1.jpg' } },
  })
  const snapshot = await assertSucceeds(getDoc(doc(db(MEMBER), 'trips', 'legacy', 'expenses', 'old')))
  if (snapshot.data().title !== 'Old stay') throw new Error('legacy expense not readable')

  // Admin edits only the title; unchanged legacy values are not re-validated.
  const ref = doc(db(ADMIN), 'trips', 'legacy', 'expenses', 'old')
  await assertSucceeds(setDoc(ref, {
    title: 'Old stay (edited)', amount: 1200, category: 'Stay', paidBy: OTHER, date: '2024-03-02',
    receiptURL: 'imagekit:legacy-reference', updatedAt: serverTimestamp(), updatedBy: ADMIN,
  }, { merge: true }))

  // A full edit from the current form adds a valid split.
  await assertSucceeds(setDoc(ref, {
    title: 'Old stay', amount: 1500, category: 'Hotel', paidBy: ADMIN, date: '2024-03-02', note: 'Fixed',
    splitMode: 'equal', splitAmong: equalSplit([ADMIN, OTHER]), receiptURL: '',
    updatedAt: serverTimestamp(), updatedBy: ADMIN,
  }, { merge: true }))
})

test('admin edits must keep amounts, payers and splits valid', async () => {
  await seedTrip('admin-edit')
  await seedExpense('admin-edit', 'e1', rawExpense(MEMBER, { createdAt: new Date(), updatedAt: new Date() }))
  const ref = doc(db(ADMIN), 'trips', 'admin-edit', 'expenses', 'e1')
  const edit = (data) => setDoc(ref, { ...data, updatedAt: serverTimestamp(), updatedBy: ADMIN }, { merge: true })
  await assertFails(edit({ amount: -10 }))
  await assertFails(edit({ paidBy: OUTSIDER }))
  await assertFails(edit({ splitAmong: [{ uid: OUTSIDER, value: 1 }] }))
  await assertFails(edit({ splitMode: 'exact' })) // equal-split values no longer sum to the amount
  await assertFails(edit({ createdBy: ADMIN }))
  await assertFails(edit({ padding: 'x'.repeat(50000) }))
  await assertFails(setDoc(ref, { title: 'Spoofed', updatedAt: serverTimestamp(), updatedBy: OTHER }, { merge: true }))
  await assertSucceeds(edit({ amount: 300, paidBy: OTHER, splitMode: 'exact', splitAmong: [{ uid: OTHER, value: 300 }] }))
})

test('regular members still cannot edit or delete expenses', async () => {
  await seedTrip('member-edit')
  await seedExpense('member-edit', 'e1', rawExpense(MEMBER, { createdAt: new Date(), updatedAt: new Date() }))
  const ref = doc(db(MEMBER), 'trips', 'member-edit', 'expenses', 'e1')
  await assertFails(setDoc(ref, { title: 'Mine now', updatedAt: serverTimestamp(), updatedBy: MEMBER }, { merge: true }))
  await assertFails(updateDoc(ref, { receiptURL: 'https://ok.example.test' }))
})

test('receipt metadata appends and admin receipt removal keep working', async () => {
  await seedTrip('receipts')
  await seedExpense('receipts', 'e1', rawExpense(MEMBER, { createdAt: new Date(), updatedAt: new Date() }))
  const fileId = '6f1c2d3e-4a5b-4c6d-8e9f-0a1b2c3d4e5f'
  const receipt = {
    provider: 'supabase', bucket: 'contri-receipts', fileId,
    path: `trips/receipts/expenses/e1/${fileId}.jpg`, fileName: 'r.jpg', mimeType: 'image/jpeg', size: 1000,
    uploadedAt: serverTimestamp(),
  }
  await assertSucceeds(updateDoc(
    doc(db(OTHER), 'trips', 'receipts', 'expenses', 'e1'),
    new FieldPath('receiptFiles', fileId), receipt,
    new FieldPath('receiptAppendId'), fileId,
  ))
  await assertSucceeds(updateDoc(
    doc(db(ADMIN), 'trips', 'receipts', 'expenses', 'e1'),
    new FieldPath('receiptFiles', fileId), deleteField(),
  ))
})

test('an admin can still delete expenses, including with a batch', async () => {
  await seedTrip('admin-delete')
  await seedExpense('admin-delete', 'e1', rawExpense(MEMBER, { createdAt: new Date(), updatedAt: new Date() }))
  const admin = db(ADMIN)
  const batch = writeBatch(admin)
  batch.delete(doc(admin, 'trips', 'admin-delete', 'expenses', 'e1'))
  await assertSucceeds(batch.commit())
})
