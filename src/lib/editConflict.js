import { expenseFingerprint } from './expenseFingerprint.js'

export const EXPENSE_EDIT_FIELDS = ['title', 'amount', 'category', 'paidBy', 'date', 'note', 'splitMode', 'splitAmong', 'receiptURL']
export const SETTLEMENT_EDIT_FIELDS = ['from', 'to', 'amount', 'method', 'settledAt', 'note']

const pick = (record, fields) => Object.fromEntries(fields.map((field) => [field, record?.[field]]))

/**
 * Refuses to save a form over a record that was removed or changed after the
 * form was opened. Without this, the later save silently undoes the earlier one.
 */
export const assertStillCurrent = ({ snapshot, base, fields, label }) => {
  if (!snapshot.exists()) throw new Error(`This ${label} was already deleted, so your changes were not saved.`)
  if (base && expenseFingerprint(pick(snapshot.data(), fields)) !== expenseFingerprint(pick(base, fields))) {
    throw new Error(`Someone else changed this ${label} while you were editing. Close it, check the new details, then edit it again.`)
  }
}
