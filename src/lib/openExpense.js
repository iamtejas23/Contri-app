/** The live record behind an open details dialog, so new receipts and edits show up in it. */
export const findOpenExpense = (expenses, ...ids) => {
  const id = ids.find(Boolean)
  return (id && expenses.find((expense) => expense.id === id)) || null
}
