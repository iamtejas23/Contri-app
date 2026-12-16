import Papa from 'papaparse'

import { formatDate } from './date.js'

/**
 * Titles and notes are written by any member, so text that a spreadsheet would
 * run as a formula is neutralised. The byte order mark makes Excel read Marathi.
 */
export const buildExpensesCsv = ({ trip, expenses = [], membersMap = {} }) => {
  const rows = expenses.map((expense) => ({
    Title: expense.title,
    Amount: expense.amount,
    Currency: trip.currency,
    Category: expense.category,
    PaidBy: membersMap[expense.paidBy]?.name || expense.paidBy,
    Date: expense.date || formatDate(expense.createdAt || expense.updatedAt),
    SplitMode: expense.splitMode,
    Note: expense.note || '',
    ReceiptURL: expense.receiptURL || '',
  }))
  return `\uFEFF${Papa.unparse(rows, { escapeFormulae: true })}`
}
