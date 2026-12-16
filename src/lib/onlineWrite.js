import { runTransaction } from 'firebase/firestore'

import { isTransientSyncError } from './syncErrors.js'

export const isDeviceOffline = () => globalThis.navigator?.onLine === false

export const assertOnline = () => {
  if (!isDeviceOffline()) return
  throw Object.assign(new Error('You’re offline. New expenses can be saved now, but this change needs a connection.'), { code: 'offline' })
}

const UNCONFIRMED_REUSE_MS = 5 * 60 * 1000
// Writes whose answer never arrived, by operation key. They may have been saved.
const unconfirmed = new Map()

/**
 * Commits a change on the server or fails visibly.
 *
 * With offline persistence on, a normal write made without a connection is
 * stored by Firestore and replayed later, even after a restart. The person sees
 * only an endless spinner, repeats the action, and both copies are eventually
 * applied. Transactions are never stored, so they cannot be replayed.
 *
 * `build` receives a writer with the set/update/delete calls of a WriteBatch and
 * runs exactly once, so the document IDs it creates stay the same when Firestore
 * retries the transaction. Its return value is passed through.
 *
 * When the answer to a commit is lost, Firestore runs the transaction again. A
 * plain `set` always creates a document with a fresh ID here, so finding that
 * document means the first run was saved and there is nothing left to do.
 *
 * `check(transaction)` may read and throw before anything is written.
 * `retryKey` identifies what the person asked for. If every answer was lost,
 * asking for the same thing again reuses the same IDs instead of saving it twice.
 */
export const commitOnline = async (database, build, { check, retryKey, run = runTransaction, now = Date.now } = {}) => {
  assertOnline()
  const earlier = retryKey ? unconfirmed.get(retryKey) : null
  let operation = earlier && now() - earlier.failedAt < UNCONFIRMED_REUSE_MS ? earlier : null
  if (!operation) {
    const writes = []
    const record = (method) => (...args) => { writes.push([method, args]) }
    const result = build({ set: record('set'), update: record('update'), delete: record('delete') })
    const created = writes.find(([method, args]) => method === 'set' && args.length < 3)
    operation = { writes, result, created: created?.[1][0] }
  }
  if (retryKey) unconfirmed.delete(retryKey)
  try {
    await run(database, async (transaction) => {
      if (operation.created && (await transaction.get(operation.created)).exists()) return
      await check?.(transaction)
      operation.writes.forEach(([method, args]) => transaction[method](...args))
    })
  } catch (error) {
    if (retryKey && isTransientSyncError(error)) unconfirmed.set(retryKey, { ...operation, failedAt: now() })
    throw error
  }
  return operation.result
}
