// When the start screen ends. Firebase is replaced by plain callbacks, so nothing here reaches it.
import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers'
import { test } from 'node:test'

import { AUTH_RESTORE_TIMEOUT_MS, startAuthSession } from '../src/lib/authSession.js'

const never = () => new Promise(() => {})

const session = ({ syncProfile = never } = {}) => {
  const state = { user: undefined, profile: undefined, loading: true, signedOut: 0, synced: [], profileWatchers: [], timers: [] }
  let authListener
  const stop = startAuthSession({
    subscribeAuth: (listener) => { authListener = listener; return () => { state.authStopped = true } },
    syncProfile: (user) => { state.synced.push(user.uid); return syncProfile(user) },
    subscribeProfile: (uid, onNext, onError) => {
      const watcher = { uid, onNext, onError, stopped: false }
      state.profileWatchers.push(watcher)
      return () => { watcher.stopped = true }
    },
    onUser: (user) => { state.user = user },
    onProfile: (profile) => { state.profile = profile },
    onLoading: (loading) => { state.loading = loading },
    onSignedOut: () => { state.signedOut += 1 },
    setTimer: (run, ms) => { const timer = { run, ms, cleared: false }; state.timers.push(timer); return timer },
    clearTimer: (timer) => { if (timer) timer.cleared = true },
  })
  const pendingTimer = () => state.timers.filter((timer) => !timer.cleared).at(-1)
  return { state, stop, signIn: (user) => authListener(user), pendingTimer }
}

const flush = () => new Promise((resolve) => setImmediate(resolve))

test('the start screen ends as soon as the cached profile arrives, while the profile sync is still running', async () => {
  const { state, signIn } = session()
  signIn({ uid: 'traveler-a' })
  await flush()
  assert.deepEqual(state.synced, ['traveler-a'], 'the profile sync still starts')
  assert.equal(state.loading, true)

  state.profileWatchers[0].onNext({ uid: 'traveler-a', name: 'Asha' })
  assert.equal(state.loading, false)
  assert.deepEqual(state.profile, { uid: 'traveler-a', name: 'Asha' })
})

test('a failed profile sync neither holds the start screen nor breaks the session', async () => {
  const { state, signIn } = session({ syncProfile: async () => { throw new Error('offline') } })
  signIn({ uid: 'traveler-a' })
  await flush()
  state.profileWatchers[0].onNext(null)
  assert.equal(state.loading, false)
  assert.equal(state.user.uid, 'traveler-a')
})

test('if the profile never answers, the start screen gives up after a few seconds instead of fifteen', () => {
  const { state, signIn, pendingTimer } = session()
  signIn({ uid: 'traveler-a' })
  const timer = pendingTimer()
  assert.equal(timer.ms, AUTH_RESTORE_TIMEOUT_MS)
  assert.ok(AUTH_RESTORE_TIMEOUT_MS <= 6000)
  timer.run()
  assert.equal(state.loading, false)
})

test('a profile read error also ends the start screen', () => {
  const { state, signIn } = session()
  signIn({ uid: 'traveler-a' })
  state.profileWatchers[0].onError(new Error('permission-denied'))
  assert.equal(state.loading, false)
  assert.equal(state.profile, null)
})

test('nobody signed in: the start screen ends at once and no profile is watched', () => {
  const { state, signIn } = session()
  signIn(null)
  assert.equal(state.loading, false)
  assert.equal(state.user, null)
  assert.equal(state.profileWatchers.length, 0)
  assert.equal(state.signedOut, 0)
})

test('signing out after a session clears the device once and stops the old profile watcher', () => {
  const { state, signIn } = session()
  signIn({ uid: 'traveler-a' })
  signIn(null)
  assert.equal(state.signedOut, 1)
  assert.equal(state.profileWatchers[0].stopped, true)
})

test('a late profile from the previous account is ignored after switching accounts', () => {
  const { state, signIn } = session()
  signIn({ uid: 'traveler-a' })
  const old = state.profileWatchers[0]
  signIn({ uid: 'traveler-b' })
  old.onNext({ uid: 'traveler-a', name: 'Old' })
  assert.equal(state.profile, null)
  assert.equal(state.loading, true)
  state.profileWatchers[1].onNext({ uid: 'traveler-b', name: 'New' })
  assert.equal(state.profile.uid, 'traveler-b')
  assert.equal(state.loading, false)
})

test('stopping the session removes every listener and timer', () => {
  const { state, stop, signIn, pendingTimer } = session()
  signIn({ uid: 'traveler-a' })
  stop()
  assert.equal(state.authStopped, true)
  assert.equal(state.profileWatchers[0].stopped, true)
  assert.equal(pendingTimer(), undefined)
})
