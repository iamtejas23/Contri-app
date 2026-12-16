import { PencilLine, Receipt, Search, Trash2 } from 'lucide-react'

import { CategoryIcon } from './categoryIcon'
import { useMemo, useRef, useState } from 'react'

import { formatCurrency } from '../../lib/currency'
import { formatDate } from '../../lib/date'
import { buildExpenseCreationActivityMap, resolveExpenseCreator } from '../../lib/expenseCreators'
import { sortExpensesNewestFirst } from '../../lib/expenseSorting'
import { findOpenExpense } from '../../lib/openExpense'
import { canViewTripReceipts } from '../../lib/receiptPermissions'
import { resolveSplitAmounts } from '../../lib/splits'
import { Button } from '../ui/Button'
import { EmptyState } from '../ui/EmptyState'
import { fieldClassName } from '../ui/Input'
import { Select } from '../ui/Select'
import { ticketRef } from '../../lib/ticket'
import { ExpenseDetailDialog } from './ExpenseDetailDialog'
import { staggerStyle, useFlip, useListPresence } from '../ui/listMotion'
import { SyncBadge } from './QueuedExpenses'
import { ExternalAnchor } from '../ui/ExternalAnchor'

const NO_IDS = new Set()
const expenseKey = (expense) => expense.id

export const ExpenseList = ({ expenses, membersMap, activity = [], currency, onEdit, onDelete, onCreate, currentUserId, currentUser, trip, canManage = false, targetExpenseId = '', onDismissTarget, syncedIds = NO_IDS }) => {
  const [search, setSearch]               = useState('')
  const [categoryFilter, setCategoryFilter] = useState('all')
  const [selectedExpenseId, setSelectedExpenseId] = useState('')
  const selectedExpense = findOpenExpense(expenses, selectedExpenseId, targetExpenseId)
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
  const allExpenseIds = useMemo(() => expenses.map(expenseKey), [expenses])
  const rows = useListPresence(newestFirst, expenseKey, { allKeys: allExpenseIds })
  const listRef = useRef(null)
  useFlip(listRef, rows.map((row) => row.key))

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
          <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3" />
          <input
            aria-label="Search expenses"
            className={`${fieldClassName} pl-9`}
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
        <p aria-live="polite" className="-mt-1 text-xs text-ink-2">Showing {filtered.length} of {expenses.length} expenses</p>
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
        <ul ref={listRef} className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
          {rows.map(({ item: expense, leaving, isNew }, index) => {
            const splitItems = resolveSplitAmounts({ ...expense, currency })
            const creator = resolveExpenseCreator(expense, membersMap, creationActivityMap)
            const payerName = membersMap[expense.paidBy]?.name || 'Unknown member'

            const splitCount = splitItems.length
            const equalSplit = splitCount > 1 && splitItems.every((item) => item.amount === splitItems[0].amount)
            const title = expense.title || 'Untitled expense'

            return (
              <li
                aria-hidden={leaving || undefined}
                className={`list-row relative ${leaving ? 'is-leaving-row' : ''} ${isNew ? 'is-new' : ''}`}
                data-flip-key={expense.id}
                inert={leaving ? '' : undefined}
                key={expense.id}
                style={staggerStyle(index)}
              >
                <article aria-label={`${title}, ${formatCurrency(expense.amount, currency)}`} className="flex min-w-0 items-start gap-3 px-4 py-3.5 transition-colors hover:bg-inset/50">
                  <span aria-hidden="true" className="mt-0.5 grid h-10 w-10 flex-shrink-0 place-items-center rounded-full bg-inset text-ink-2">
                    <CategoryIcon category={expense.category} className="h-5 w-5" strokeWidth={1.75} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 items-baseline justify-between gap-3">
                      <h3 className="min-w-0 break-words text-base font-medium text-ink [overflow-wrap:anywhere]">
                        {/* The title button stretches over the row: tapping anywhere opens details. */}
                        <button
                          aria-label={`Details for ${title}`}
                          className="text-left outline-none after:absolute after:inset-0 after:content-[''] focus-visible:after:outline focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-brand"
                          onClick={() => setSelectedExpenseId(expense.id)}
                          type="button"
                        >
                          {title}
                        </button>
                      </h3>
                      <p className="money flex-shrink-0 font-display text-lg font-semibold text-ink">
                        {formatCurrency(expense.amount, currency)}
                      </p>
                    </div>
                    <p className="mt-0.5 break-words text-sm text-ink-2 [overflow-wrap:anywhere]">
                      Paid by <span className="font-medium text-ink">{payerName}</span>
                      <span aria-hidden="true"> · </span>
                      {splitCount
                        ? <>Split {splitCount} {splitCount === 1 ? 'way' : 'ways'}{equalSplit ? <> · <span className="money">{formatCurrency(splitItems[0].amount, currency)}</span> each</> : null}</>
                        : 'No split recorded'}
                    </p>
                    {creator.uid !== expense.paidBy ? (
                      <p className="mt-0.5 text-sm text-ink-2">Added by <span className="font-medium text-ink">{creator.name}</span></p>
                    ) : null}
                    {expense.note ? (
                      <p className="mt-1 line-clamp-2 break-words text-sm text-ink-2 [overflow-wrap:anywhere]">“{expense.note}”</p>
                    ) : null}
                    {syncedIds.has(expense.id) ? <div className="mt-1.5"><SyncBadge status="synced" /></div> : null}
                    <div className="mt-1 flex min-w-0 items-center justify-between gap-2">
                      <p className="receipt-mono min-w-0 break-words text-ink-3">
                        {expense.category ? <span className="whitespace-nowrap">{expense.category} · </span> : null}
                        <span className="whitespace-nowrap">{formatDate(expense.date || expense.createdAt || expense.updatedAt, 'dd MMM yyyy')}</span>
                        <span className="whitespace-nowrap"> · #{ticketRef(expense.id)}</span>
                        {currentUserId === creator.uid ? <span className="whitespace-nowrap font-sans text-brand"> · You added</span> : null}
                      </p>
                      <div className="relative z-10 -my-1.5 -mr-2 flex flex-shrink-0 items-center">
                        {expense.receiptURL && canViewReceipts ? (
                          <ExternalAnchor
                            aria-label="Open receipt"
                            className="inline-flex h-11 w-11 items-center justify-center rounded-full text-ink-2 transition-colors hover:bg-inset hover:text-ink"
                            href={expense.receiptURL}
                            title="Open receipt"
                          >
                            <Receipt aria-hidden="true" className="h-[1.125rem] w-[1.125rem]" />
                          </ExternalAnchor>
                        ) : null}
                        {canManage ? (
                          <>
                            <Button aria-label={`Edit ${title}`} className="h-11 w-11 rounded-full px-0" onClick={() => onEdit(expense)} size="sm" title="Edit expense" type="button" variant="ghost">
                              <PencilLine aria-hidden="true" />
                            </Button>
                            <Button aria-label={`Delete ${title}`} className="h-11 w-11 rounded-full px-0" onClick={() => onDelete(expense)} size="sm" title="Delete expense" type="button" variant="danger-ghost">
                              <Trash2 aria-hidden="true" />
                            </Button>
                          </>
                        ) : null}
                      </div>
                    </div>
                  </div>
                </article>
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
          setSelectedExpenseId('')
          onDismissTarget?.()
        }}
        open={Boolean(selectedExpense)}
        trip={trip}
      />
    </div>
  )
}
