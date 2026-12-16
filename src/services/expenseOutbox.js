import { App as CapacitorApp } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import { collection, doc } from 'firebase/firestore'

import { auth, db } from '../firebase/config'
import { createExpenseOutbox } from '../lib/expenseOutbox.js'
import { createIndexedDbOutboxStorage } from '../lib/outboxStorage.js'
import { syncExpenseEntry } from './expenseSync.js'
import { requestPushDelivery } from './pushDelivery'

// Keeps other open tabs' lists in step. A single Android WebView never needs it.
const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('contri-outbox')

// One tab syncs at a time. Correctness does not depend on this (the sync is
// idempotent); it only avoids pointless duplicate requests.
const withLock = (run) => (globalThis.navigator?.locks
  ? globalThis.navigator.locks.request('contri-outbox-sync', run)
  : run())

export const expenseOutbox = createExpenseOutbox({
  storage: createIndexedDbOutboxStorage(),
  sync: (entry) => syncExpenseEntry({ database: db, entry }),
  createId: () => doc(collection(db, 'trips')).id,
  getSessionUid: () => auth.currentUser?.uid || null,
  withLock,
  notifyPeers: () => channel?.postMessage('changed'),
  // The server ignores repeat deliveries for the same expense.
  onSynced: (entry, result) => {
    if (result.expenseExists) {
      void requestPushDelivery({ tripId: entry.tripId, eventId: result.activityId, eventType: 'expense_created' })
    }
  },
})

/** Everything that can mean "the network may be back". Returns a cleanup function. */
export const startExpenseOutboxTriggers = () => {
  const syncNow = () => { void expenseOutbox.syncNow() }
  const onVisible = () => { if (document.visibilityState === 'visible') syncNow() }
  const onPeerChange = () => { void expenseOutbox.refresh() }
  let active = true
  let resumeListener

  window.addEventListener('online', syncNow)
  document.addEventListener('visibilitychange', onVisible)
  channel?.addEventListener('message', onPeerChange)
  if (Capacitor.isNativePlatform()) {
    CapacitorApp.addListener('resume', syncNow).then((handle) => {
      if (active) resumeListener = handle
      else handle.remove()
    }).catch(() => {})
  }

  return () => {
    active = false
    window.removeEventListener('online', syncNow)
    document.removeEventListener('visibilitychange', onVisible)
    channel?.removeEventListener('message', onPeerChange)
    resumeListener?.remove()
  }
}
