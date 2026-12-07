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
import { Card } from '../ui/Card'
import { EmptyState } from '../ui/EmptyState'
import { fieldClassName } from '../ui/Input'
import { Select } from '../ui/Select'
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

            return (
              <li key={expense.id}>
                <Card className="min-w-0 overflow-hidden p-0">
                  <div className="flex min-w-0 items-start gap-3 p-4 sm:gap-4 sm:p-5">
                    <span aria-hidden="true" className={`grid h-11 w-11 flex-shrink-0 place-items-center rounded-2xl text-xl ${meta.tone}`}>
                      {meta.emoji}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex min-w-0 items-start justify-between gap-3">
                        <h3 className="min-w-0 break-words font-display text-base font-semibold leading-snug text-ink [overflow-wrap:anywhere] sm:text-lg">
                          {expense.title || 'Untitled expense'}
                        </h3>
                        <p className="money flex-shrink-0 font-display text-lg font-bold text-ink sm:text-xl">
                          {formatCurrency(expense.amount, currency)}
                        </p>
                      </div>
                      <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-dusk">
                        <span className={`rounded-md px-1.5 py-0.5 font-semibold ${meta.tone}`}>{expense.category}</span>
                        <span>{formatDate(expense.date || expense.createdAt || expense.updatedAt)}</span>
                        {currentUserId === creator.uid ? <span className="font-medium text-teal">· You added this</span> : null}
                      </p>

                      <div className="mt-3 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-dusk">
                        <span className="min-w-0 break-words [overflow-wrap:anywhere]">
                          Paid by <span className="font-semibold text-ink">{payerName}</span>
                        </span>
                        {creator.uid !== expense.paidBy ? (
                          <span className="inline-flex min-w-0 items-center gap-1.5">
                            <MemberAvatar label={`${creator.name}, expense creator`} member={{ ...membersMap[creator.uid], ...creator }} name={creator.name} size="xs" src={creator.photoURL} uid={creator.uid} />
                            <span className="min-w-0 break-words text-xs">Added by <span className="font-semibold text-ink">{creator.name}</span></span>
                          </span>
                        ) : null}
                      </div>

                      {expense.note ? (
                        <p className="mt-2.5 break-words rounded-xl bg-slate-50 px-3 py-2 text-sm text-dusk [overflow-wrap:anywhere]">
                          {expense.note}
                        </p>
                      ) : null}

                      {splitItems.length ? (
                        <ul aria-label="Split" className="mt-3 flex min-w-0 flex-wrap gap-1.5">
                          {splitItems.map((item) => (
                            <li key={item.uid} className="inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-full bg-slate-100 py-0.5 pl-0.5 pr-2.5 text-xs text-dusk">
                              <MemberAvatar label={`${membersMap[item.uid]?.name || 'Member'} avatar`} member={membersMap[item.uid]} name={membersMap[item.uid]?.name} size="xs" src={membersMap[item.uid]?.photoURL} uid={item.uid} />
                              <span className="min-w-0 truncate">{membersMap[item.uid]?.name || 'Unknown member'}</span>
                              <span className="money font-semibold text-ink">{formatCurrency(item.amount, currency)}</span>
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex min-w-0 flex-wrap items-center justify-end gap-2 border-t border-slate-100 bg-slate-50 px-3 py-2 sm:px-4">
                    <Button onClick={() => setSelectedExpenseState(expense)} size="sm" type="button" variant="ghost">
                      <Eye aria-hidden="true" className="h-4 w-4" />
                      Details
                    </Button>
                    {expense.receiptURL && canViewReceipts ? (
                      <a
                        className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl sm:h-9 px-3 text-sm font-semibold text-dusk transition hover:bg-slate-100 hover:text-ink"
                        href={expense.receiptURL}
                        rel="noreferrer"
                        target="_blank"
                      >
                        <Receipt aria-hidden="true" className="h-4 w-4" />
                        Receipt
                      </a>
                    ) : null}
                    {canManage ? (
                      <>
                        <Button onClick={() => onEdit(expense)} size="sm" type="button" variant="ghost">
                          <PencilLine aria-hidden="true" className="h-4 w-4" />
                          Edit
                        </Button>
                        <Button aria-label={`Delete ${expense.title || 'expense'}`} onClick={() => onDelete(expense)} size="sm" title="Delete expense" type="button" variant="danger-ghost">
                          <Trash2 aria-hidden="true" className="h-4 w-4" />
                        </Button>
                      </>
                    ) : null}
                  </div>
                </Card>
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
