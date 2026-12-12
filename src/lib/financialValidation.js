import { safeExternalUrl } from './safeUrl.js'
import { parseMinorUnits } from './money.js'
import { validateSplitConfig } from './splits.js'
import { SETTLEMENT_METHODS, SPLIT_MODES } from './constants.js'

export const MAX_EXPENSE_TITLE_LENGTH = 500
export const MAX_EXPENSE_NOTE_LENGTH = 5000

export const validateExpenseForWrite = ({ values, currency = 'INR', memberIds }) => {
  const amount = parseMinorUnits(values?.amount, currency)
  if (amount === null || amount <= 0) return { valid: false, message: 'Expense amount must be greater than zero.' }
  if (!String(values?.title || '').trim()) return { valid: false, message: 'Expense title is required.' }
  if (String(values.title).trim().length > MAX_EXPENSE_TITLE_LENGTH) return { valid: false, message: `Keep the expense title under ${MAX_EXPENSE_TITLE_LENGTH} characters.` }
  if (String(values.note || '').trim().length > MAX_EXPENSE_NOTE_LENGTH) return { valid: false, message: `Keep the note under ${MAX_EXPENSE_NOTE_LENGTH} characters.` }
  const receiptURL = String(values.receiptURL ?? '').trim()
  if (receiptURL && !safeExternalUrl(receiptURL)) return { valid: false, message: 'Add a valid receipt link that starts with http:// or https://.' }
  if (!values?.paidBy) return { valid: false, message: 'Choose who paid for this expense.' }
  if (!SPLIT_MODES.some((mode) => mode.value === (values.splitMode || 'equal'))) return { valid: false, message: 'Choose a supported split method.' }
  if (memberIds && !memberIds.includes(values.paidBy)) return { valid: false, message: 'The payer must be a member of this trip.' }

  const splitAmong = Array.isArray(values.splitAmong) ? values.splitAmong : []
  const participantIds = splitAmong.map((item) => item?.uid)
  if (memberIds && participantIds.some((uid) => !memberIds.includes(uid))) {
    return { valid: false, message: 'Only current trip members can be included in an expense split.' }
  }
  const splitValues = Object.fromEntries(splitAmong.map((item) => [item.uid, String(item.value ?? '')]))
  return validateSplitConfig({
    amount: values.amount,
    currency,
    splitMode: values.splitMode || 'equal',
    selectedMemberIds: participantIds,
    splitValues,
  })
}

export const validateSettlementForWrite = ({ values, currency = 'INR', memberIds }) => {
  const amount = parseMinorUnits(values?.amount, currency)
  if (amount === null || amount <= 0) return { valid: false, message: 'Settlement amount must be greater than zero.' }
  if (!values?.from || !values?.to || values.from === values.to) {
    return { valid: false, message: 'Choose two different trip members for this settlement.' }
  }
  if (memberIds && (!memberIds.includes(values.from) || !memberIds.includes(values.to))) {
    return { valid: false, message: 'Both settlement members must belong to this trip.' }
  }
  if (!SETTLEMENT_METHODS.some((method) => method.value === values.method)) {
    return { valid: false, message: 'Choose a supported settlement method.' }
  }
  return { valid: true }
}

export const assertFinanciallyValid = (result) => {
  if (!result.valid) throw new Error(result.message)
}
