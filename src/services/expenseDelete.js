import { doc, runTransaction } from 'firebase/firestore'

import { ACTIVITY_TYPES, createActivityPayload } from '../lib/activity.js'
import { expenseFingerprint } from '../lib/expenseFingerprint.js'
import { isTripAdministrator } from '../lib/settlementPermissions.js'
import { SyncConflictError } from '../lib/syncErrors.js'

const runDelete = ({ database, record }) => runTransaction(database, async (transaction) => {
  const { tripId, expenseId, activityId, uid, title, amount, actor, fingerprint } = record
  let trip
  try {
    trip = await transaction.get(doc(database, 'trips', tripId))
  } catch (error) {
    if (error?.code !== 'permission-denied') throw error
    throw new SyncConflictError('trip-unavailable', 'It was not deleted, because you are no longer in this trip.')
  }
  if (!trip.exists()) return { outcome: 'gone' }
  if (!isTripAdministrator(trip.data(), uid)) {
    throw new SyncConflictError('not-admin', 'It was not deleted, because you are no longer a trip admin.')
  }
  if (trip.data().clearOperation) {
    throw new SyncConflictError('trip-clearing', 'An admin is clearing this trip.', { transient: true })
  }

  const expenseRef = doc(database, 'trips', tripId, 'expenses', expenseId)
  const expense = await transaction.get(expenseRef)
  if (!expense.exists()) return { outcome: 'gone' }
  if (expenseFingerprint(expense.data()) !== fingerprint) {
    throw new SyncConflictError('changed', 'It was not deleted, because it changed in the meantime. Check it, then delete it again if you still want to.')
  }

  transaction.delete(expenseRef)
  transaction.set(doc(database, 'trips', tripId, 'activity', activityId), createActivityPayload({
    type: ACTIVITY_TYPES.EXPENSE_DELETED,
    actor,
    message: '{actor} deleted {title}.',
    meta: { title, amount, expenseId },
  }))
  return { outcome: 'deleted' }
})

/**
 * Permanently deletes one confirmed expense and logs it, both or neither.
 *
 * Safe to repeat: once the expense is gone, another run changes nothing and adds
 * no second activity entry. The transaction also fails over to a fresh read when
 * anyone edits the expense at the same moment, so an unseen version is never
 * deleted. Receipt files are left alone, as before.
 */
export const commitExpenseDeletion = async (options) => {
  try {
    return await runDelete(options)
  } catch (error) {
    // Someone else may have deleted the expense or the trip between the read and
    // the commit. Looking again tells that apart from a real refusal.
    if (error?.code !== 'permission-denied') throw error
    return runDelete(options)
  }
}
