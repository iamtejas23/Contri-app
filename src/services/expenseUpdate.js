import { collection, doc } from 'firebase/firestore'

import { ACTIVITY_TYPES, createActivityPayload } from '../lib/activity.js'
import { assertStillCurrent, EXPENSE_EDIT_FIELDS } from '../lib/editConflict.js'
import { commitOnline } from '../lib/onlineWrite.js'

/** Saves an edited expense with its activity entry. `base` is the expense as it was when the form opened. */
export const commitExpenseUpdate = ({ database, tripId, expenseId, payload, base, actor, retryKey, run }) => {
  const expenseRef = doc(database, 'trips', tripId, 'expenses', expenseId)
  return commitOnline(database, (writer) => {
    const activityRef = doc(collection(database, 'trips', tripId, 'activity'))
    writer.set(expenseRef, payload, { merge: true })
    writer.set(activityRef, createActivityPayload({
      type: ACTIVITY_TYPES.EXPENSE_UPDATED,
      actor,
      message: '{actor} updated {title}.',
      meta: { title: payload.title, amount: payload.amount, expenseId },
    }))
    return { activityId: activityRef.id }
  }, {
    retryKey,
    run,
    check: async (transaction) => assertStillCurrent({
      snapshot: await transaction.get(expenseRef), base, fields: EXPENSE_EDIT_FIELDS, label: 'expense',
    }),
  })
}
