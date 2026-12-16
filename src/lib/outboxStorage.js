// Device storage for the offline expense outbox. It is deliberately separate
// from Firestore's own cache: clearing that cache on sign-out must never remove
// an expense that has not reached the server yet.
const DATABASE_NAME = 'contri-outbox'
const STORE_NAME = 'expenses'

const requestResult = (request) => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result)
  request.onerror = () => reject(request.error)
})

export const createIndexedDbOutboxStorage = ({ indexedDB = globalThis.indexedDB, name = DATABASE_NAME } = {}) => {
  let opening = null

  const open = () => {
    if (opening) return opening
    opening = new Promise((resolve, reject) => {
      if (!indexedDB) {
        reject(new Error('Device storage is unavailable.'))
        return
      }
      const request = indexedDB.open(name, 1)
      request.onupgradeneeded = () => {
        const store = request.result.createObjectStore(STORE_NAME, { keyPath: 'opId' })
        store.createIndex('uid', 'uid')
      }
      request.onsuccess = () => {
        const database = request.result
        // Reopen on next use if the browser closes the connection under us.
        database.onclose = () => { opening = null }
        database.onversionchange = () => { database.close(); opening = null }
        resolve(database)
      }
      request.onerror = () => reject(request.error)
    }).catch((error) => {
      opening = null
      throw error
    })
    return opening
  }

  const read = async (run) => {
    const database = await open()
    return requestResult(run(database.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME)))
  }

  // Resolves only when the transaction is complete, and asks the browser to
  // flush to disk, so "saved on this device" holds even if the app is killed.
  const write = async (run) => {
    const database = await open()
    await new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, 'readwrite', { durability: 'strict' })
      transaction.oncomplete = () => resolve()
      transaction.onabort = () => reject(transaction.error || new Error('Device storage rejected the expense.'))
      transaction.onerror = () => reject(transaction.error)
      run(transaction.objectStore(STORE_NAME))
    })
  }

  return {
    list: (uid) => read((store) => store.index('uid').getAll(uid)),
    get: (opId) => read((store) => store.get(opId)),
    put: (entry) => write((store) => store.put(entry)),
    remove: (opId) => write((store) => store.delete(opId)),
    /** Reads and replaces one entry in a single transaction. `change` returns the new entry, or null to leave it. */
    async update(opId, change) {
      let next = null
      await write((store) => {
        const request = store.get(opId)
        request.onsuccess = () => {
          next = change(request.result) || null
          if (next) store.put(next)
        }
      })
      return next
    },
  }
}

/** Same contract, kept in a Map. Used by tests. */
export const createMemoryOutboxStorage = (records = new Map()) => ({
  list: async (uid) => [...records.values()].filter((entry) => entry.uid === uid).map((entry) => structuredClone(entry)),
  get: async (opId) => structuredClone(records.get(opId)),
  put: async (entry) => { records.set(entry.opId, structuredClone(entry)) },
  remove: async (opId) => { records.delete(opId) },
  update: async (opId, change) => {
    const next = change(structuredClone(records.get(opId))) || null
    if (next) records.set(opId, structuredClone(next))
    return next
  },
})
