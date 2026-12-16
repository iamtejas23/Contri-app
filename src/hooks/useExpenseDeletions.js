import { useEffect, useMemo, useSyncExternalStore } from 'react'

import { expenseDeletions, startExpenseDeletionTriggers } from '../services/expenseDeletions'

export const useExpenseDeletions = () =>
  useSyncExternalStore(expenseDeletions.subscribe, expenseDeletions.getSnapshot, expenseDeletions.getSnapshot)

/** Mount once. Pass the account only when the app itself is on screen, so a resumed window is seen in full. */
export const useExpenseDeletionSession = (uid) => {
  useEffect(() => { void expenseDeletions.setUser(uid || null) }, [uid])
  useEffect(startExpenseDeletionTriggers, [])
}

/** A trip's expenses without the ones being deleted on this device. */
export const useVisibleExpenses = (tripId, expenses) => {
  const deletions = useExpenseDeletions()
  return useMemo(() => {
    const hidden = new Set(deletions.filter((item) => item.tripId === tripId).map((item) => item.expenseId))
    return hidden.size ? expenses.filter((expense) => !hidden.has(expense.id)) : expenses
  }, [deletions, expenses, tripId])
}
