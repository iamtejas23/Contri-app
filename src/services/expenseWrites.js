import { collection, doc, serverTimestamp, writeBatch } from 'firebase/firestore'

import { ACTIVITY_TYPES, createActivityPayload } from '../lib/activity.js'
import { buildExpenseNotification, expenseNotificationId } from '../lib/notifications.js'
import { fromMinorUnits, parseMinorUnits } from '../lib/money.js'
import { assertFinanciallyValid, validateExpenseForWrite } from '../lib/financialValidation.js'

const buildExpensePayload = ({ values, actor, existingExpense, currency = 'INR' }) => {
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
    ...(actor ? { createdBy: actor.uid } : {}),
    updatedAt: serverTimestamp(),
  }
}

/**
 * Writes a new expense, its activity entry and one notification per member with
 * any atomic writer (a WriteBatch or a Transaction).
 */
export const writeCreateExpense = ({
  writer,
  expenseRef,
  activityRef,
  database,
  tripId,
  tripName,
  memberIds,
  currency,
  values,
  actor,
}) => {
  const payload = buildExpensePayload({ values, actor, currency })

  writer.set(expenseRef, {
    ...payload,
    createdAt: serverTimestamp(),
  })
  writer.set(
    activityRef,
    createActivityPayload({
      type: ACTIVITY_TYPES.EXPENSE_CREATED,
      actor,
      message: '{actor} added {title} for {amount}.',
      meta: {
        title: payload.title,
        amount: payload.amount,
        expenseId: expenseRef.id,
      },
    }),
  )

  const recipients = [...new Set(memberIds || [])].filter(Boolean)
  recipients.forEach((recipientUid) => {
    const notification = buildExpenseNotification({
      tripId,
      tripName,
      expenseId: expenseRef.id,
      recipientUid,
      actor,
      expense: { ...payload, currency },
    })
    const notificationRef = doc(
      database,
      'users',
      recipientUid,
      'notifications',
      expenseNotificationId(tripId, expenseRef.id),
    )
    writer.set(notificationRef, {
      ...notification,
      createdAt: serverTimestamp(),
    })
  })
}

export const buildCreateExpenseBatch = ({
  database,
  tripId,
  tripName,
  memberIds,
  currency,
  values,
  actor,
}) => {
  assertFinanciallyValid(validateExpenseForWrite({ values, currency }))
  const expenseRef = doc(collection(database, 'trips', tripId, 'expenses'))
  const activityRef = doc(collection(database, 'trips', tripId, 'activity'))
  const batch = writeBatch(database)
  writeCreateExpense({
    writer: batch, expenseRef, activityRef, database, tripId, tripName, memberIds, currency, values, actor,
  })

  return { batch, expenseId: expenseRef.id, activityId: activityRef.id }
}
