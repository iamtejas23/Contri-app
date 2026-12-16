// The trip form as the real pages open it: a new trip picks its currency, a saved trip
// only shows it. Data hooks and trip writes are stubs, so nothing here reaches Firebase.
import assert from 'node:assert/strict'
import { after, before, beforeEach, test } from 'node:test'

import react from '@vitejs/plugin-react'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { createServer } from 'vite'

const scene = {}
globalThis.__currencyScene = scene
// The expense outbox opens a cross-tab channel on import, which would keep this process alive.
delete globalThis.BroadcastChannel

const stub = (name, body) => [new RegExp(`/${name}(\\.jsx?)?$`), body.replaceAll('$', 'globalThis.__currencyScene')]
const stubs = [
  stub('firebase/config', 'export const db = {}; export const auth = {}; export default {}'),
  stub('context/useAuth', 'export const useAuth = () => $.auth'),
  stub('hooks/useUserTrips', 'export const useUserTrips = () => ({ trips: [], loading: false, error: "", retry() {} })'),
  stub('hooks/useTripData', 'export const useTripData = () => $.data'),
  stub('hooks/useOnlineStatus', 'export const useOnlineStatus = () => true'),
  stub('hooks/useExpenseOutbox', 'export const useTripOutbox = () => ({ queued: [], syncedIds: new Set() })'),
  stub('hooks/useExpenseDeletions', 'export const useVisibleExpenses = (tripId, expenses) => expenses'),
  stub('services/trips', `
    const unused = () => { throw new Error('unexpected trip write') }
    export const updateTrip = async (tripId, values) => { $.saved = { tripId, values } }
    export const createTrip = async ({ values }) => { $.created = values; return 'new' }
    export { unused as deleteTrip, unused as inviteMemberToTrip, unused as updateReceiptUploadPermission,
      unused as updateReceiptViewPermission, unused as updateTripMemberRole }`),
  // Opens only the trip form, and keeps it so a test can submit it without a browser.
  stub('ui/presence', 'export const Presence = ({ children }) => children; export const Frozen = Presence; export const usePresence = () => ({})'),
  stub('ui/Modal', `export const Modal = ({ title, children }) => {
    if (!['Edit trip', 'Create a new trip'].includes(title)) return null
    $.form = children
    return children
  }`),
]

const logError = console.error
console.error = (message, ...rest) => {
  if (!String(message).includes('useLayoutEffect does nothing on the server')) logError(message, ...rest)
}

let server
before(async () => {
  server = await createServer({
    appType: 'custom',
    configFile: false,
    logLevel: 'error',
    optimizeDeps: { noDiscovery: true },
    plugins: [react(), {
      name: 'currency-lock-stubs',
      enforce: 'pre',
      resolveId(source) {
        const index = stubs.findIndex(([pattern]) => source.startsWith('.') && pattern.test(source))
        return index < 0 ? null : `\0stub-${index}`
      },
      load: (id) => (id.startsWith('\0stub-') ? stubs[Number(id.slice(6))][1] : null),
    }],
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  })
})
after(() => server?.close())

const trip = {
  id: 't1', name: 'Konkan run', currency: 'USD', emoji: '🏝️', description: 'Sea', budget: 250.5,
  startDate: '2026-12-01', endDate: '2026-12-04', createdBy: 'me', adminIds: ['me'], memberIds: ['me', 'ravi'],
  members: [{ uid: 'me', name: 'Asha', role: 'admin' }, { uid: 'ravi', name: 'Ravi', role: 'member' }],
}
const without = (data, key) => Object.fromEntries(Object.entries(data).filter(([name]) => name !== key))
const records = {
  expenses: [{ id: 'e1', title: 'Diesel', amount: 12, category: 'Diesel', paidBy: 'me', createdBy: 'me', date: '2026-12-01', splitMode: 'equal', splitAmong: [{ uid: 'me', value: 1 }] }],
  settlements: [{ id: 's1', from: 'ravi', to: 'me', amount: 5, method: 'upi', settledAt: '2026-12-02', createdBy: 'me' }],
  advances: [{ id: 'a1', memberUid: 'ravi', amountPaise: 500, paymentDate: '2026-12-01', status: 'active' }],
}

beforeEach(() => {
  for (const key of ['form', 'saved', 'created']) delete scene[key]
  scene.auth = { user: { uid: 'me', displayName: 'Asha' }, profile: { name: 'Asha' }, loading: false }
})

const render = async (name, url, pattern) => {
  const Page = (await server.ssrLoadModule(`/src/pages/${name}.jsx`))[name]
  const { ConfirmProvider } = await server.ssrLoadModule('/src/components/ui/ConfirmDialog.jsx')
  renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [url] },
    createElement(ConfirmProvider, null, createElement(Routes, null, createElement(Route, { path: pattern, element: createElement(Page) })))))
  assert.ok(scene.form, 'the trip form was opened')
  return renderToStaticMarkup(scene.form)
}
const editForm = (data, saved = {}) => {
  scene.data = { trip: data, expenses: [], settlements: [], advances: [], activity: [], loading: false, notFound: false, error: '', retry() {}, ...saved }
  return render('TripPage', '/trips/t1', '/trips/:tripId')
}
const submit = () => scene.form.props.onSubmit({ preventDefault() {} })

const NOTE = 'Trip currency cannot be changed after creation. Create a new trip if you selected the wrong currency.'
const assertReadOnly = (html, label) => {
  const field = html.match(/<input[^>]*readonly=""[^>]*>/i)?.[0]
  assert.ok(field, 'the currency is a read-only field')
  assert.ok(field.includes(`value="${label}"`), field)
  const noteId = field.match(/aria-describedby="([^"]+)"/)[1]
  assert.ok(html.includes(`id="${noteId}">${NOTE}<`), 'the explanation belongs to the field')
  assert.doesNotMatch(html, /aria-haspopup="listbox"|name="currency"/)
}

test('an empty trip shows its currency read-only and saves it unchanged', async () => {
  assertReadOnly(await editForm(trip), 'USD · US Dollar')
  await submit()
  assert.deepEqual(scene.saved, { tripId: 't1', values: {
    name: 'Konkan run', description: 'Sea', emoji: '🏝️', startDate: '2026-12-01', endDate: '2026-12-04', currency: 'USD', budget: 250.5,
  } })
})

test('a trip with any kind of financial record behaves the same', async () => {
  for (const saved of [...Object.entries(records).map(([kind, list]) => ({ [kind]: list })), records]) {
    delete scene.saved
    assertReadOnly(await editForm(trip, saved), 'USD · US Dollar')
    await submit()
    assert.equal(scene.saved.values.currency, 'USD')
  }
})

test('a legacy trip without a currency shows INR and can still be edited, with or without records', async () => {
  for (const legacy of [without(trip, 'currency'), { ...trip, currency: null }, { ...trip, currency: '' }]) {
    for (const saved of [{}, records]) {
      delete scene.saved
      assertReadOnly(await editForm(legacy, saved), 'INR · Indian Rupee')
      await submit()
      assert.equal(scene.saved.values.currency, 'INR')
    }
  }
})

test('a currency this version does not list is shown and kept, not replaced by INR', async () => {
  assertReadOnly(await editForm({ ...trip, currency: 'THB' }), 'THB')
  await submit()
  assert.equal(scene.saved.values.currency, 'THB')
})

test('the budget keeps the precision of the locked currency', async () => {
  assert.match(await editForm({ ...trip, currency: 'JPY', budget: 5000 }), /name="budget"[^>]*step="1"/)
  await submit()
  assert.deepEqual([scene.saved.values.currency, scene.saved.values.budget], ['JPY', 5000])
})

test('a new trip still picks its currency, and says the choice is final', async () => {
  const html = await render('HomePage', '/', '/')
  assert.match(html, /aria-haspopup="listbox"[^>]*>.*?INR · Indian Rupee/)
  assert.match(html, /id="trip-currency-note">Trip currency cannot be changed after creation\.</)
  assert.doesNotMatch(html, /readonly/i)

  // Each choice reaches the saved trip.
  const { TripFormModal } = await server.ssrLoadModule('/src/components/trips/TripFormModal.jsx')
  for (const currency of ['INR', 'USD', 'EUR', 'GBP', 'JPY', 'AED']) {
    let created
    renderToStaticMarkup(createElement(TripFormModal, {
      open: true, title: 'Create a new trip', submitLabel: 'Create trip', onClose() {},
      initialValues: { ...without(trip, 'id'), budget: '', currency }, onSubmit: async (values) => { created = values },
    }))
    await submit()
    assert.equal(created.currency, currency)
  }
})
