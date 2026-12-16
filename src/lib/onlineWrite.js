import { runTransaction } from 'firebase/firestore'

export const isDeviceOffline = () => globalThis.navigator?.onLine === false

export const assertOnline = () => {
  if (!isDeviceOffline()) return
  throw Object.assign(new Error('You’re offline. New expenses can be saved now, but this change needs a connection.'), { code: 'offline' })
}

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
 */
export const commitOnline = async (database, build) => {
  assertOnline()
  const writes = []
  const record = (method) => (...args) => { writes.push([method, args]) }
  const result = build({ set: record('set'), update: record('update'), delete: record('delete') })
  await runTransaction(database, async (transaction) => {
    writes.forEach(([method, args]) => transaction[method](...args))
  })
  return result
}
