import { useEffect, useMemo, useSyncExternalStore } from 'react'

import { expenseOutbox, startExpenseOutboxTriggers } from '../services/expenseOutbox'

export const useExpenseOutbox = () =>
  useSyncExternalStore(expenseOutbox.subscribe, expenseOutbox.getSnapshot)

/** Mount once for the signed-in account. */
export const useExpenseOutboxSession = (uid) => {
  useEffect(() => { void expenseOutbox.setUser(uid || null) }, [uid])
  useEffect(startExpenseOutboxTriggers, [])
}

/**
 * Splits one trip's queue into expenses still only on this device and the IDs
 * of confirmed expenses that were synced moments ago.
 */
export const useTripOutbox = (tripId, confirmedExpenses) => {
  const entries = useExpenseOutbox()
  useEffect(() => {
    expenseOutbox.confirm(confirmedExpenses.map((expense) => expense.id))
  }, [confirmedExpenses, entries])

  return useMemo(() => {
    const confirmedIds = new Set(confirmedExpenses.map((expense) => expense.id))
    const tripEntries = entries.filter((entry) => entry.tripId === tripId)
    return {
      queued: tripEntries.filter((entry) => !entry.confirmed && !confirmedIds.has(entry.opId)),
      syncedIds: new Set(tripEntries.filter((entry) => entry.status === 'synced').map((entry) => entry.opId)),
    }
  }, [confirmedExpenses, entries, tripId])
}
