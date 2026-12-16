import { doc, runTransaction } from 'firebase/firestore'

import { assertFinanciallyValid, validateExpenseForWrite } from '../lib/financialValidation.js'
import { isTripAdministrator } from '../lib/settlementPermissions.js'
import { SyncConflictError } from '../lib/syncErrors.js'
import { writeCreateExpense } from './expenseWrites.js'

const currentMemberIds = (trip) => (Array.isArray(trip.memberIds)
  ? trip.memberIds
  : (trip.members || []).map((member) => member.uid))

const readTrip = async (transaction, tripRef) => {
  let snapshot
  try {
    snapshot = await transaction.get(tripRef)
  } catch (error) {
    // Rules answer the same way for a deleted trip and for a removed member.
    if (error?.code !== 'permission-denied') throw error
  }
  if (!snapshot?.exists()) {
    throw new SyncConflictError('trip-unavailable', 'This trip was deleted, or you are no longer a member of it.')
  }
  return snapshot.data()
}

const assertStillValid = ({ trip, entry }) => {
  const { values, currency, uid } = entry
  if (trip.clearOperation) {
    throw new SyncConflictError('trip-clearing', 'An admin is clearing this trip. The expense will be tried again.', { transient: true })
  }
  if ((trip.currency || 'INR') !== (currency || 'INR')) {
    throw new SyncConflictError('currency-changed', `The trip now uses ${trip.currency}, but this expense was entered in ${currency}. Discard it and add it again.`)
  }
  const memberIds = currentMemberIds(trip)
  if (!memberIds.includes(values.paidBy)) {
    throw new SyncConflictError('payer-left', 'The person who paid is no longer in this trip. Edit the expense to choose someone else.')
  }
  if (values.paidBy !== uid && !isTripAdministrator(trip, uid)) {
    throw new SyncConflictError('payer-not-allowed', 'Only trip admins can record a payment for someone else, and you are no longer an admin. Edit the expense or ask an admin.')
  }
  if (values.splitAmong.some((item) => !memberIds.includes(item.uid))) {
    throw new SyncConflictError('split-member-left', 'Someone in this split is no longer in the trip. Edit the expense to update the split.')
  }
  assertFinanciallyValid(validateExpenseForWrite({ values, currency, memberIds }))
  return memberIds
}

const runSync = ({ database, entry }) => runTransaction(database, async (transaction) => {
  const { opId, tripId, uid } = entry
  const trip = await readTrip(transaction, doc(database, 'trips', tripId))
  const expenseRef = doc(database, 'trips', tripId, 'expenses', opId)
  const activityRef = doc(database, 'trips', tripId, 'activity', opId)
  const [expense, activity, profile] = await Promise.all([
    transaction.get(expenseRef),
    transaction.get(activityRef),
    transaction.get(doc(database, 'users', uid)),
  ])

  if (expense.exists() && expense.data().createdBy !== uid) {
    throw new SyncConflictError('id-taken', 'This expense could not be matched safely. Discard it and add it again.')
  }
  if (expense.exists() || activity.exists()) {
    return { outcome: 'duplicate', expenseExists: expense.exists(), activityId: opId }
  }

  const memberIds = assertStillValid({ trip, entry })
  writeCreateExpense({
    writer: transaction,
    expenseRef,
    activityRef,
    database,
    tripId,
    tripName: trip.name,
    memberIds,
    currency: trip.currency || 'INR',
    values: entry.values,
    actor: { ...entry.actor, photoURL: profile.data()?.photoURL || '' },
  })
  return { outcome: 'created', expenseExists: true, activityId: opId }
})

/**
 * Saves one queued expense exactly once.
 *
 * A server transaction (never Firestore's offline write queue) first looks for
 * the operation ID. The activity entry is checked as well because an admin may
 * have deleted the expense since an earlier attempt whose answer was lost; a
 * retry must not bring it back.
 *
 * Trip name, recipients and profile photo come from the server, because the
 * notification rules compare them with the current documents.
 */
export const syncExpenseEntry = async (options) => {
  try {
    return await runSync(options)
  } catch (error) {
    // When another attempt for the same ID commits first, the rules judge this
    // one as an update and deny it. Looking again tells that apart from a real
    // rejection, which is simply denied a second time.
    if (error?.code !== 'permission-denied') throw error
    return runSync(options)
  }
}
