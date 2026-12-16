/** A queued expense no longer fits the trip as it exists on the server. */
export class SyncConflictError extends Error {
  constructor(code, message, { transient = false } = {}) {
    super(message)
    this.name = 'SyncConflictError'
    this.code = code
    this.transient = transient
  }
}

// The server gave a definite answer; repeating the same request cannot help.
const PERMANENT_CODES = new Set([
  'permission-denied', 'invalid-argument', 'not-found', 'already-exists', 'out-of-range', 'unimplemented', 'data-loss',
])

// The server was never reached, or never answered. These retry indefinitely.
const CONNECTION_CODES = new Set([
  'unavailable', 'deadline-exceeded', 'cancelled', 'sync-timeout', 'session-changed', 'unauthenticated',
  'auth/network-request-failed',
])

const errorCode = (error) => String(error?.code || '').replace(/^firestore\//, '')

export const isConnectionError = (error) => CONNECTION_CODES.has(errorCode(error))

export const isTransientSyncError = (error) => {
  if (error instanceof SyncConflictError) return error.transient
  const code = errorCode(error)
  // Errors without a code are local validation failures: definite, not flaky.
  return Boolean(code) && !PERMANENT_CODES.has(code)
}

export const describeSyncError = (error) => {
  const code = errorCode(error) || 'invalid'
  if (error instanceof SyncConflictError) return { code, message: error.message }
  if (code === 'permission-denied') {
    return { code, message: 'The trip rejected this expense. Your access or the trip details may have changed.' }
  }
  if (isConnectionError(error)) return { code, message: 'Could not reach the server.' }
  if (isTransientSyncError(error)) return { code, message: 'The server could not save this expense yet.' }
  return { code, message: error?.message || 'This expense could not be saved.' }
}
