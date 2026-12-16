import {
  collection,
  doc,
  serverTimestamp,
} from 'firebase/firestore'

import { db } from '../firebase/config'
import { ACTIVITY_TYPES, createActivityPayload } from '../lib/activity'
import { notifyFirebaseError } from '../lib/errors'
import { fromMinorUnits, parseMinorUnits } from '../lib/money.js'
import { assertFinanciallyValid, validateExpenseForWrite } from '../lib/financialValidation.js'
import { runInFlightOnce, serializeOperation } from '../lib/inFlight.js'
import { commitOnline } from '../lib/onlineWrite.js'
import { OUTBOX_STATUS } from '../lib/expenseOutbox.js'
import { expenseOutbox } from './expenseOutbox'
import { requestPushDelivery } from './pushDelivery'

const buildExpensePayload = ({
  values,
  existingExpense,
  currency = 'INR',
}) => {
  assertFinanciallyValid(validateExpenseForWrite({ values, currency }))
  const receiptURL = Object.hasOwn(values, 'receiptURL')
    ? values.receiptURL.trim()
    : existingExpense?.receiptURL || ''

  return {
    title: values.title.trim(),
    amount: fromMinorUnits(parseMinorUnits(values.amount, currency), currency),
    category: values.category,
    paidBy: values.paidBy,
    date: values.date,
    note: (values.note || '').trim(),
    splitMode: values.splitMode,
    splitAmong: values.splitAmong,
    receiptURL,
    updatedAt: serverTimestamp(),
  }
}

const FIRST_ANSWER_TIMEOUT_MS = 8000

// Only what the expense needs, as plain data the device can store.
const pickExpenseValues = (values) => ({
  title: values.title,
  amount: values.amount,
  category: values.category,
  paidBy: values.paidBy,
  date: values.date,
  note: values.note || '',
  splitMode: values.splitMode || 'equal',
  splitAmong: values.splitAmong,
  receiptURL: values.receiptURL || '',
})

const validateNewExpense = ({ values, currency, memberIds, actor, canChoosePayer }) => {
  assertFinanciallyValid(validateExpenseForWrite({ values, currency, memberIds }))
  // Firestore rules enforce this too, but offline the answer would come too late.
  if (values.paidBy !== actor?.uid && !canChoosePayer) {
    throw new Error('Only trip admins can record a payment for someone else.')
  }
}

/**
 * Saves the expense on this device first, then on the server.
 * Resolves to { status }: "synced" when the server confirmed it, or "pending"
 * when it is safely queued. An immediate rejection throws, so the form can stay
 * open with everything the person typed.
 */
export const createExpense = async ({ tripId, tripName, memberIds, currency, values, actor, canChoosePayer = false }) => {
  const operationKey = `expense-create:${tripId}:${actor?.uid}:${serializeOperation({ values, currency })}`
  return runInFlightOnce(operationKey, async () => {
    try {
      validateNewExpense({ values, currency, memberIds, actor, canChoosePayer })
      const queued = await expenseOutbox.enqueue({ tripId, tripName, currency, values: pickExpenseValues(values), actor })
      const result = await expenseOutbox.waitForResult(queued.opId, FIRST_ANSWER_TIMEOUT_MS)
      if (result?.status === OUTBOX_STATUS.FAILED) {
        await expenseOutbox.discard(queued.opId)
        throw new Error(result.error.message)
      }
      return { status: result?.status || OUTBOX_STATUS.PENDING, durable: queued.durable }
    } catch (error) {
      notifyFirebaseError(error, 'We could not save that expense.')
      throw error
    }
  })
}

/** Corrects an expense the server rejected, keeping its operation ID. */
export const reviseQueuedExpense = async ({ opId, memberIds, currency, values, actor, canChoosePayer = false }) => {
  try {
    validateNewExpense({ values, currency, memberIds, actor, canChoosePayer })
    await expenseOutbox.revise(opId, pickExpenseValues(values))
  } catch (error) {
    notifyFirebaseError(error, 'We could not update that expense.')
    throw error
  }
}

export const updateExpense = async ({ tripId, expenseId, values, actor, existingExpense, memberIds, currency }) => {
  const operationKey = `expense-update:${tripId}:${expenseId}:${serializeOperation({ values, currency })}`
  return runInFlightOnce(operationKey, async () => {
    try {
      assertFinanciallyValid(validateExpenseForWrite({ values, currency, memberIds }))
      const payload = buildExpensePayload({ values, existingExpense, currency })
      payload.updatedBy = actor.uid
      const activityRef = doc(collection(db, 'trips', tripId, 'activity'))
      await commitOnline(db, (writer) => {
        writer.set(doc(db, 'trips', tripId, 'expenses', expenseId), payload, { merge: true })
        writer.set(activityRef, createActivityPayload({
          type: ACTIVITY_TYPES.EXPENSE_UPDATED,
          actor,
          message: '{actor} updated {title}.',
          meta: { title: payload.title, amount: payload.amount, expenseId },
        }))
      })
      void requestPushDelivery({ tripId, eventId: activityRef.id, eventType: 'expense_updated' })
    } catch (error) {
      notifyFirebaseError(error, 'We could not update that expense.')
      throw error
    }
  })
}

export const deleteExpense = async ({ tripId, expense, actor }) => {
  const operationKey = `expense-delete:${tripId}:${expense.id}`
  return runInFlightOnce(operationKey, async () => {
    try {
      const activityRef = doc(collection(db, 'trips', tripId, 'activity'))
      await commitOnline(db, (writer) => {
        writer.delete(doc(db, 'trips', tripId, 'expenses', expense.id))
        writer.set(activityRef, createActivityPayload({
          type: ACTIVITY_TYPES.EXPENSE_DELETED,
          actor,
          message: '{actor} deleted {title}.',
          meta: { title: expense.title, amount: expense.amount, expenseId: expense.id },
        }))
      })
    } catch (error) {
      notifyFirebaseError(error, 'We could not delete that expense.')
      throw error
    }
  })
}
