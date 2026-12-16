import { App as CapacitorApp } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import { collection, doc } from 'firebase/firestore'
import toast from 'react-hot-toast'

import { auth, db } from '../firebase/config'
import { createExpenseDeletions } from '../lib/expenseDeletions.js'
import { expenseFingerprint } from '../lib/expenseFingerprint.js'
import { createIndexedDbOutboxStorage } from '../lib/outboxStorage.js'
import { commitExpenseDeletion } from './expenseDelete.js'

const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('contri-deletions')

// Held for the life of a request, and freed by the browser if its tab dies.
// Without Web Locks the stored record still decides: an undone request has no
// record left to confirm.
const acquire = (key) => new Promise((resolve) => {
  const locks = globalThis.navigator?.locks
  if (!locks) {
    resolve(() => {})
    return
  }
  locks.request(`contri-delete:${key}`, { ifAvailable: true }, (lock) => {
    if (!lock) {
      resolve(null)
      return undefined
    }
    return new Promise((release) => { resolve(release) })
  }).catch(() => resolve(() => {}))
})

export const expenseDeletions = createExpenseDeletions({
  storage: createIndexedDbOutboxStorage({ name: 'contri-deletions' }),
  commit: (record) => commitExpenseDeletion({ database: db, record }),
  createId: () => doc(collection(db, 'trips')).id,
  getSessionUid: () => auth.currentUser?.uid || null,
  acquire,
  notifyPeers: () => channel?.postMessage('changed'),
  onOutcome: ({ type, record, message }) => {
    if (type === 'deleted') toast.success('Expense deleted.')
    if (type === 'kept') toast.error(`“${record.title}” is back. ${message}`, { duration: 8000 })
    if (type === 'unconfirmed') toast(`Contri could not confirm whether “${record.title}” was deleted. Check the trip’s expenses before adding it again.`, { duration: 8000 })
  },
})

/** Asks for a deletion that can be undone for five seconds. */
export const requestExpenseDeletion = ({ tripId, currency, expense, actor }) => expenseDeletions.request({
  tripId,
  expenseId: expense.id,
  title: expense.title || 'Untitled expense',
  amount: expense.amount,
  currency,
  fingerprint: expenseFingerprint(expense),
  actor: { uid: actor.uid, name: actor.name, email: actor.email },
})

/** Everything after which a request may be able to move on. Returns a cleanup function. */
export const startExpenseDeletionTriggers = () => {
  const resume = () => { void expenseDeletions.resume() }
  const onVisible = () => { if (document.visibilityState === 'visible') resume() }
  let active = true
  let resumeListener

  window.addEventListener('online', resume)
  document.addEventListener('visibilitychange', onVisible)
  channel?.addEventListener('message', resume)
  if (Capacitor.isNativePlatform()) {
    CapacitorApp.addListener('resume', resume).then((handle) => {
      if (active) resumeListener = handle
      else handle.remove()
    }).catch(() => {})
  }

  return () => {
    active = false
    window.removeEventListener('online', resume)
    document.removeEventListener('visibilitychange', onVisible)
    channel?.removeEventListener('message', resume)
    resumeListener?.remove()
  }
}
