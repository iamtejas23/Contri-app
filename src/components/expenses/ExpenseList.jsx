import { Eye, PencilLine, Receipt, Search, Trash2 } from 'lucide-react'

import { getCategoryMeta } from '../../lib/categories'
import { useMemo, useState } from 'react'

import { formatCurrency } from '../../lib/currency'
import { formatDate } from '../../lib/date'
import { buildExpenseCreationActivityMap, resolveExpenseCreator } from '../../lib/expenseCreators'
import { sortExpensesNewestFirst } from '../../lib/expenseSorting'
import { canViewTripReceipts } from '../../lib/receiptPermissions'
import { resolveSplitAmounts } from '../../lib/splits'
import { MemberAvatar } from '../ui/MemberAvatar'
import { Button } from '../ui/Button'
import { EmptyState } from '../ui/EmptyState'
import { fieldClassName } from '../ui/Input'
import { Select } from '../ui/Select'
import { Ticket, TicketTear } from '../ui/Ticket'
import { ticketRef } from '../../lib/ticket'
import { ExpenseDetailDialog } from './ExpenseDetailDialog'

export const ExpenseList = ({ expenses, membersMap, activity = [], currency, onEdit, onDelete, onCreate, currentUserId, currentUser, trip, canManage = false, targetExpenseId = '', onDismissTarget }) => {
  const [search, setSearch]               = useState('')
  const [categoryFilter, setCategoryFilter] = useState('all')
  const [selectedExpenseState, setSelectedExpenseState] = useState(null)
  const selectedExpense = selectedExpenseState || expenses.find((expense) => expense.id === targetExpenseId) || null
  const creationActivityMap = useMemo(() => buildExpenseCreationActivityMap(activity), [activity])

  const categories = useMemo(() => [...new Set(expenses.map((e) => e.category))].sort(), [expenses])

  const filtered = useMemo(() => {
    let result = expenses
    if (search.trim()) {
      const q = search.toLowerCase()
      result = result.filter((e) =>
        (e.title || '').toLowerCase().includes(q) ||
        (membersMap[e.paidBy]?.name || '').toLowerCase().includes(q) ||
        (e.note || '').toLowerCase().includes(q),
      )
    }
    if (categoryFilter !== 'all') result = result.filter((e) => e.category === categoryFilter)
    return result
  }, [expenses, search, categoryFilter, membersMap])
  const newestFirst = useMemo(() => sortExpensesNewestFirst(filtered, creationActivityMap), [filtered, creationActivityMap])
  const canViewReceipts = canViewTripReceipts(trip, currentUser || { uid: currentUserId })

  if (!expenses.length) {
    return (
      <EmptyState
        actionLabel={onCreate ? 'Add first kharcha' : undefined}
        description="Diesel, toll, dinner, hotel — log it in a few taps and the hisab updates for everyone."
        icon={Receipt}
        onAction={onCreate}
        title="No kharcha yet"
      />
    )
  }

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative min-w-0 flex-1">
          <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            aria-label="Search expenses"
            className={`${fieldClassName} h-11 pl-9`}
            enterKeyHint="search"
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search title, payer or note…"
            type="search"
            value={search}
          />
        </div>
        <Select
          aria-label="Filter expenses by category"
          className="sm:w-52"
          onChange={(e) => setCategoryFilter(e.target.value)}
          options={[{ value: 'all', label: 'All categories' }, ...categories.map((category) => ({ value: category, label: category }))]}
          value={categoryFilter}
        />
      </div>
      {(search || categoryFilter !== 'all') && filtered.length > 0 ? (
        <p aria-live="polite" className="-mt-1 text-xs text-dusk">Showing {filtered.length} of {expenses.length} expenses</p>
      ) : null}

      {filtered.length === 0 ? (
        <EmptyState
          actionLabel="Clear filters"
          compact
          description="Nothing matches this search or category."
          icon={Search}
          onAction={() => { setSearch(''); setCategoryFilter('all') }}
          title="No matching expenses"
        />
      ) : (
        <ul className="space-y-3">
          {newestFirst.map((expense) => {
            const meta = getCategoryMeta(expense.category)
            const splitItems = resolveSplitAmounts({ ...expense, currency })
            const creator = resolveExpenseCreator(expense, membersMap, creationActivityMap)
            const payerName = membersMap[expense.paidBy]?.name || 'Unknown member'

            const splitCount = splitItems.length
            const equalSplit = splitCount > 1 && splitItems.every((item) => item.amount === splitItems[0].amount)

            return (
              <li className="ticket-enter" key={expense.id}>
                <Ticket as="article" aria-label={`${expense.title || 'Untitled expense'}, ${formatCurrency(expense.amount, currency)}`}>
                  <div className="ticket__body flex min-w-0 items-start gap-3">
                    <span aria-hidden="true" className={`grid h-11 w-11 flex-shrink-0 place-items-center rounded-2xl text-xl ${meta.tone}`}>
                      {meta.emoji}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex min-w-0 items-start justify-between gap-3">
                        <h3 className="min-w-0 break-words font-display text-base font-semibold leading-snug text-ink [overflow-wrap:anywhere] sm:text-lg">
                          {expense.title || 'Untitled expense'}
                        </h3>
                        <p className="money flex-shrink-0 font-display text-lg font-bold leading-snug text-ink sm:text-xl">
                          {formatCurrency(expense.amount, currency)}
                        </p>
                      </div>
                      <p className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-dusk">
                        <span className={`rounded-md px-1.5 py-0.5 font-semibold ${meta.tone}`}>{expense.category}</span>
                        <span className="min-w-0 break-words [overflow-wrap:anywhere]">
                          Paid by <span className="font-semibold text-ink">{payerName}</span>
                        </span>
                      </p>
                      {creator.uid !== expense.paidBy ? (
                        <p className="mt-1.5 inline-flex min-w-0 items-center gap-1.5 text-xs text-dusk">
                          <MemberAvatar label={`${creator.name}, expense creator`} member={{ ...membersMap[creator.uid], ...creator }} name={creator.name} size="xs" src={creator.photoURL} uid={creator.uid} />
                          <span className="min-w-0 break-words">Added by <span className="font-semibold text-ink">{creator.name}</span></span>
                        </p>
                      ) : null}
                      {expense.note ? (
                        <p className="mt-2 line-clamp-2 break-words text-sm text-dusk [overflow-wrap:anywhere]">
                          “{expense.note}”
                        </p>
                      ) : null}
                    </div>
                  </div>

                  <TicketTear />

                  <div className="ticket__stub flex min-w-0 items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      {splitCount ? (
                        <span className="hidden flex-shrink-0 -space-x-1.5 min-[400px]:flex">
                          {splitItems.slice(0, 4).map((item) => (
                            <MemberAvatar className="ring-2 ring-white" key={item.uid} label={`${membersMap[item.uid]?.name || 'Member'}, ${formatCurrency(item.amount, currency)}`} member={membersMap[item.uid]} name={membersMap[item.uid]?.name} size="xs" src={membersMap[item.uid]?.photoURL} uid={item.uid} />
                          ))}
                        </span>
                      ) : null}
                      <div className="min-w-0">
                        <p className="break-words text-xs font-medium text-ink">
                          {splitCount
                            ? <>Split {splitCount} {splitCount === 1 ? 'way' : 'ways'}{equalSplit ? <> · <span className="money">{formatCurrency(splitItems[0].amount, currency)}</span> each</> : null}</>
                            : 'No split recorded'}
                        </p>
                        <p className="receipt-mono mt-0.5 break-words uppercase leading-4 text-dusk">
                          {formatDate(expense.date || expense.createdAt || expense.updatedAt, 'dd MMM yyyy')} · #{ticketRef(expense.id)}
                          {currentUserId === creator.uid ? <span className="normal-case tracking-normal text-teal"> · You added</span> : null}
                        </p>
                      </div>
                    </div>

                    <div className="-mr-1.5 flex flex-shrink-0 items-center gap-0.5">
                      <Button aria-label={`Details for ${expense.title || 'expense'}`} className="w-10 px-0 min-[420px]:w-auto min-[420px]:px-3.5" onClick={() => setSelectedExpenseState(expense)} size="sm" title="Expense details" type="button" variant="ghost">
                        <Eye aria-hidden="true" className="h-4 w-4" />
                        <span className="hidden min-[420px]:inline">Details</span>
                      </Button>
                      {expense.receiptURL && canViewReceipts ? (
                        <a
                          aria-label="Open receipt"
                          className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-dusk transition hover:bg-slate-100 hover:text-ink sm:h-9 sm:w-9"
                          href={expense.receiptURL}
                          rel="noreferrer"
                          target="_blank"
                          title="Open receipt"
                        >
                          <Receipt aria-hidden="true" className="h-4 w-4" />
                        </a>
                      ) : null}
                      {canManage ? (
                        <>
                          <Button aria-label={`Edit ${expense.title || 'expense'}`} className="w-10 px-0 sm:w-9" onClick={() => onEdit(expense)} size="sm" title="Edit expense" type="button" variant="ghost">
                            <PencilLine aria-hidden="true" className="h-4 w-4" />
                          </Button>
                          <Button aria-label={`Delete ${expense.title || 'expense'}`} className="w-10 px-0 sm:w-9" onClick={() => onDelete(expense)} size="sm" title="Delete expense" type="button" variant="danger-ghost">
                            <Trash2 aria-hidden="true" className="h-4 w-4" />
                          </Button>
                        </>
                      ) : null}
                    </div>
                  </div>
                </Ticket>
              </li>
            )
          })}
        </ul>
      )}

      <ExpenseDetailDialog
        canManage={canManage}
        creationActivityMap={creationActivityMap}
        currency={currency}
        currentUser={currentUser}
        expense={selectedExpense}
        membersMap={membersMap}
        onClose={() => {
          setSelectedExpenseState(null)
          onDismissTarget?.()
        }}
        open={Boolean(selectedExpense)}
        trip={trip}
      />
    </div>
  )
}
