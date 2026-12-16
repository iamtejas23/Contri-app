import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { after, before, beforeEach, test } from 'node:test'

import react from '@vitejs/plugin-react'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { createServer } from 'vite'

/*
 * Renders the real screens with their data hooks replaced, so every state can be set
 * directly. Nothing here reaches Firebase: the config module is a stub as well.
 */
const scene = { trips: {}, trip: {}, notifications: {}, auth: {}, online: true }
globalThis.__loadingScene = scene
// The expense outbox opens a cross-tab channel on import, which would keep this process alive.
delete globalThis.BroadcastChannel

const stub = (name, body) => [new RegExp(`/${name}(\\.js)?$`), body]
const stubs = [
  stub('firebase/config', 'export const db = {}; export const auth = {}; export default {}'),
  stub('context/useAuth', 'export const useAuth = () => globalThis.__loadingScene.auth'),
  stub('hooks/useUserTrips', 'export const useUserTrips = () => globalThis.__loadingScene.trips'),
  stub('hooks/useTripData', 'export const useTripData = () => globalThis.__loadingScene.trip'),
  stub('hooks/useNotifications', 'export const useNotifications = () => globalThis.__loadingScene.notifications'),
  stub('hooks/useOnlineStatus', 'export const useOnlineStatus = () => globalThis.__loadingScene.online'),
  stub('hooks/useExpenseOutbox', 'export const useTripOutbox = () => ({ queued: [], syncedIds: new Set() })'),
  stub('hooks/useExpenseDeletions', 'export const useVisibleExpenses = (tripId, expenses) => expenses'),
  // Modals portal into document.body, which a server render does not have.
  [/\/ui\/Modal(\.jsx)?$/, 'export const Modal = ({ open, children }) => (globalThis.__openModals || open) ? children : null'],
]

// React repeats this for every screen; layout effects are irrelevant to the markup.
const logError = console.error
console.error = (message, ...rest) => {
  if (!String(message).includes('useLayoutEffect does nothing on the server')) logError(message, ...rest)
}

let server
const load = (path) => server.ssrLoadModule(path)

before(async () => {
  server = await createServer({
    appType: 'custom',
    configFile: false,
    logLevel: 'error',
    optimizeDeps: { noDiscovery: true },
    plugins: [
      react(),
      {
        name: 'loading-state-stubs',
        enforce: 'pre',
        resolveId(source) {
          const index = stubs.findIndex(([pattern]) => source.startsWith('.') && pattern.test(source))
          return index < 0 ? null : `\0stub-${index}`
        },
        load: (id) => (id.startsWith('\0stub-') ? stubs[Number(id.slice(6))][1] : null),
      },
    ],
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  })
})
after(() => server?.close())

const noop = () => {}
const me = { uid: 'me', displayName: 'Asha Patil' }
const trip = {
  id: 't1', name: 'Konkan run', currency: 'INR', emoji: '🏖️', description: 'Three days by the sea',
  startDate: '2026-12-01', endDate: '2026-12-04', createdBy: 'me', adminIds: ['me'], memberIds: ['me', 'ravi'],
  members: [{ uid: 'me', name: 'Asha Patil', role: 'admin' }, { uid: 'ravi', name: 'Ravi', role: 'member' }],
}
const expense = {
  id: 'e1', title: 'Diesel', amount: 1200, category: 'Fuel', paidBy: 'me', createdBy: 'me', date: '2026-12-01',
  splitAmong: [{ uid: 'me', amount: 600 }, { uid: 'ravi', amount: 600 }],
}
const tripState = (patch = {}) => ({
  trip, expenses: [expense], settlements: [], advances: [], activity: [],
  loading: false, notFound: false, error: '', retry: noop, ...patch,
})

beforeEach(() => {
  scene.online = true
  scene.auth = { user: me, profile: { name: 'Asha Patil' }, loading: false }
  scene.trips = { trips: [], loading: false, error: '', retry: noop }
  scene.trip = tripState()
  scene.notifications = { notifications: [], unreadCount: 0, loading: false, error: '', retry: noop, dismissNotifications: noop }
  globalThis.__openModals = false
})

const renderAt = async (modulePath, name, url, pattern = '*') => {
  const Page = (await load(modulePath))[name]
  const { ConfirmProvider } = await load('/src/components/ui/ConfirmDialog.jsx')
  const routes = createElement(Routes, null, createElement(Route, { path: pattern, element: createElement(Page, { uid: 'me' }) }))
  return renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [url] }, createElement(ConfirmProvider, null, routes)))
}
const home = () => renderAt('/src/pages/HomePage.jsx', 'HomePage', '/')
const tripPage = (tab) => renderAt('/src/pages/TripPage.jsx', 'TripPage', `/trips/t1${tab ? `?tab=${tab}` : ''}`, '/trips/:tripId')
const notificationCenter = async () => {
  globalThis.__openModals = true
  return renderAt('/src/components/notifications/NotificationCenter.jsx', 'NotificationCenter', '/')
}

const hasSkeleton = (html) => /class="skeleton[ "]/.test(html)

test('home: loading reserves the count, the search field and the cards', async () => {
  scene.trips.loading = true
  const html = await home()
  assert.match(html, /role="status"><span class="sr-only">Loading your trips/)
  assert.match(html, /skeleton--panel/)
  assert.doesNotMatch(html, /No trips yet|did not load|Search trips/)
})

test('home: trips already here are shown, even while a second list loads', async () => {
  scene.trips = { ...scene.trips, trips: [trip], loading: true }
  const html = await home()
  assert.match(html, /Konkan run/)
  assert.doesNotMatch(html, /Loading your trips/)
})

test('home: loaded, empty, error and offline each look different', async () => {
  const empty = await home()
  assert.match(empty, /No trips yet/)
  assert.equal(hasSkeleton(empty), false)

  scene.trips.error = 'Trips: no response.'
  const failed = await home()
  assert.match(failed, /Trips did not load/)
  assert.doesNotMatch(failed, /No trips yet/)

  scene.trips.error = ''
  scene.online = false
  const offline = await home()
  assert.match(offline, /You’re offline/)
  assert.doesNotMatch(offline, /No trips yet|travelers/)

  scene.trips.trips = [trip]
  const loaded = await home()
  assert.match(loaded, /Konkan run/)
  assert.equal(hasSkeleton(loaded), false)
})

const tabLabels = {
  overview: 'Loading the trip hisab', expenses: 'Loading kharcha', route: 'Loading the shared trip route',
  settlements: 'Loading settlements', advances: 'Loading advance contributions', activity: 'Loading trip activity', settings: 'Loading the group',
}

test('trip: every tab has its own placeholder, with working tabs above it', async () => {
  scene.trip = tripState({ trip: null, expenses: [], loading: true })
  const seen = new Set()
  for (const [tab, label] of Object.entries(tabLabels)) {
    const html = await tripPage(tab)
    assert.ok(html.includes(`<span class="sr-only">${label}</span>`), tab)
    assert.equal(html.match(/role="tab"/g).length, 7, tab)
    assert.doesNotMatch(html, /Trip unavailable|did not load/, tab)
    seen.add(html.slice(html.indexOf('role="status"')))
  }
  assert.equal(seen.size, 7)
})

test('trip: a known trip keeps its real header, and exports wait for every record', async () => {
  scene.trip = tripState({ expenses: [], loading: true })
  const html = await tripPage('settings')
  assert.match(html, /<h1[^>]*>Konkan run<\/h1>/)
  assert.doesNotMatch(html, /CSV|Add kharcha/)
  assert.equal(hasSkeleton(html), true)
})

test('trip: loaded tabs carry no placeholder', async () => {
  for (const tab of ['expenses', 'settlements', 'advances', 'activity', 'settings']) {
    const html = await tripPage(tab)
    assert.equal(hasSkeleton(html), false, tab)
    assert.match(html, /Add kharcha/, tab)
  }
  assert.match(await tripPage('expenses'), /Diesel/)
})

test('trip: empty, missing, failed and offline each look different', async () => {
  scene.trip = tripState({ expenses: [] })
  assert.match(await tripPage('expenses'), /No kharcha yet/)

  scene.trip = tripState({ trip: null, notFound: true })
  assert.match(await tripPage(), /Trip unavailable/)

  scene.trip = tripState({ trip: null, error: 'No response.' })
  assert.match(await tripPage(), /This trip did not load/)

  scene.online = false
  const offline = await tripPage()
  assert.match(offline, /You’re offline/)
  assert.doesNotMatch(offline, /did not load|text-debit/)
})

const notification = { id: 'n1', actorUid: 'ravi', actorName: 'Ravi', amount: 300, currency: 'INR', expenseTitle: 'Toll', tripName: 'Konkan run', tripId: 't1', read: true, createdAt: new Date('2026-12-02') }

test('notifications: loading, loaded, empty, error and offline', async () => {
  scene.notifications.loading = true
  const loading = await notificationCenter()
  assert.match(loading, /Loading notifications/)
  assert.doesNotMatch(loading, /all caught up/)

  scene.notifications.notifications = [notification]
  const early = await notificationCenter()
  assert.match(early, /Ravi added an expense/)
  assert.doesNotMatch(early, /Loading notifications/)

  scene.notifications = { ...scene.notifications, loading: false, notifications: [] }
  assert.match(await notificationCenter(), /all caught up/)

  scene.notifications.error = 'Notifications could not be loaded.'
  const failed = await notificationCenter()
  assert.match(failed, /role="alert"/)
  assert.doesNotMatch(failed, /all caught up/)

  scene.notifications.error = ''
  scene.online = false
  const offline = await notificationCenter()
  assert.match(offline, /You’re offline/)
  assert.doesNotMatch(offline, /all caught up/)
})

test('invitation: the first paint is the placeholder, not a fallback title', async () => {
  const html = await renderAt('/src/pages/JoinTripPage.jsx', 'JoinTripPage', '/join/abcdefghij0123456789', '/join/:tripId')
  assert.match(html, /Checking this invitation/)
  assert.doesNotMatch(html, /You’re invited to a Contri trip/)
})

test('placeholders are silent and announced once', async () => {
  const { SkeletonGroup, SkeletonText } = await load('/src/components/ui/Skeleton.jsx')
  const html = renderToStaticMarkup(createElement(SkeletonGroup, { label: 'Loading kharcha' }, createElement(SkeletonText)))
  assert.equal(html.match(/role="status"/g).length, 1)
  assert.match(html, /<span class="sr-only">Loading kharcha<\/span><div aria-hidden="true"/)
  assert.doesNotMatch(html, /aria-busy/) // would tell screen readers to hold the announcement back
})

const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8')
const block = (start) => {
  const from = css.indexOf(start)
  assert.ok(from >= 0, start)
  let depth = 0
  for (let index = css.indexOf('{', from); index < css.length; index += 1) {
    if (css[index] === '{') depth += 1
    if (css[index] === '}' && (depth -= 1) === 0) return css.slice(from, index + 1)
  }
  return assert.fail(`unclosed ${start}`)
}

test('theme: both themes define the placeholder ink and sheen, and it stands off every ground', () => {
  for (const theme of [block(':root {'), block("html[data-theme='dark'] {")]) {
    const sum = (name) => theme.match(new RegExp(`--c-${name}: (\\d+) (\\d+) (\\d+)`)).slice(1).reduce((total, part) => total + Number(part), 0)
    assert.match(theme, /--skeleton-sheen: /)
    for (const ground of ['surface', 'canvas', 'inset']) {
      assert.ok(Math.abs(sum('skeleton') - sum(ground)) >= 18, `${ground} is too close to the placeholder`)
    }
  }
})

test('reduced motion: the sheen stops', () => {
  assert.match(block('.skeleton::after {'), /animation: skeleton-sheen/)
  const reduced = css.split('@media (prefers-reduced-motion: reduce)').slice(1).join('')
  assert.match(reduced, /\.skeleton::after \{ display: none; animation: none; \}/)
})
