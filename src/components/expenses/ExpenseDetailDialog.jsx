import { ExternalLink } from 'lucide-react'

import { formatCurrency } from '../../lib/currency'
import { formatDate } from '../../lib/date'
import { resolveExpenseCreator } from '../../lib/expenseCreators'
import { canViewTripReceipts, RECEIPT_VIEW_DENIED_MESSAGE } from '../../lib/receiptPermissions'
import { resolveSplitAmounts } from '../../lib/splits'
import { CategoryIcon } from './categoryIcon'
import { ticketRef } from '../../lib/ticket'
import { Avatar } from '../ui/Avatar'
import { Ticket, TicketTear } from '../ui/Ticket'
import { ExternalAnchor } from '../ui/ExternalAnchor'
import { Modal } from '../ui/Modal'
import { ReceiptAttachments } from './ReceiptAttachments'

export const ExpenseDetailDialog = ({ expense, open, onClose, currency, membersMap, creationActivityMap, trip, currentUser, canManage = false }) => {
  if (!expense) return null

  const creator = resolveExpenseCreator(expense, membersMap, creationActivityMap)
  const payer = membersMap[expense.paidBy]
  const splitAmounts = resolveSplitAmounts({ ...expense, currency })
  const canViewReceipts = canViewTripReceipts(trip, currentUser)

  const payerName = payer?.name || 'Unknown member'
  const reference = ticketRef(expense.id)

  return (
    <Modal description="Expense details" onClose={onClose} open={open} size="profile" title={expense.title || 'Expense details'}>
      <div className="space-y-5">
        {/* Featured ticket */}
        <div>
          <Ticket featured>
            <div className="ticket__body">
              <div className="flex min-w-0 items-center justify-between gap-3">
                <span className="inline-flex min-w-0 items-center gap-1.5 rounded-sm bg-white/10 px-2 py-1 text-xs font-semibold text-white">
                  <CategoryIcon aria-hidden="true" category={expense.category} className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{expense.category || 'Other'}</span>
                </span>
                <span className="receipt-mono flex-shrink-0 text-white/75">No. {reference}</span>
              </div>
              <p className="mt-4 text-xs text-white/75">Total amount</p>
              <p className="money mt-1 font-display text-3xl font-semibold tracking-[-0.01em] text-white">
                {formatCurrency(expense.amount, currency)}
              </p>
              <div className="mt-4 grid min-w-0 grid-cols-2 gap-3 text-sm">
                <div className="min-w-0">
                  <p className="text-2xs text-white/75">Paid by</p>
                  <p className="mt-1.5 flex min-w-0 items-center gap-2 font-semibold text-white">
                    <Avatar label={`${payerName} profile photo`} name={payerName} size="sm" src={payer?.photoURL} uid={expense.paidBy} />
                    <span className="min-w-0 break-words [overflow-wrap:anywhere]">{payerName}</span>
                  </p>
                </div>
                <div className="min-w-0">
                  <p className="text-2xs text-white/75">Date</p>
                  <p className="mt-1.5 font-semibold text-white">{formatDate(expense.date || expense.createdAt, 'dd MMM yyyy')}</p>
                  <p className="receipt-mono mt-0.5 text-white/75">{formatDate(expense.date || expense.createdAt, 'EEEE')}</p>
                </div>
              </div>
            </div>
            <TicketTear />
            <div className="ticket__stub flex min-w-0 items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-white">Recorded</p>
                <p className="mt-0.5 truncate text-xs text-white/75">Added by {creator.name}</p>
              </div>
            </div>
          </Ticket>
        </div>

        {expense.note ? (
          <p className="break-words rounded-2xl border border-line bg-inset/60 px-4 py-3 text-sm text-ink-2 [overflow-wrap:anywhere]">“{expense.note}”</p>
        ) : null}

        {/* Receipt: individual shares */}
        <section aria-labelledby="expense-shares-heading" className="rounded-xl border border-line bg-surface">
          <div className="flex items-center justify-between gap-3 px-4 pb-2 pt-3.5">
            <h3 className="text-sm font-semibold text-ink" id="expense-shares-heading">Shares</h3>
            {splitAmounts.length ? <span className="text-xs text-ink-2">{splitAmounts.length} {splitAmounts.length === 1 ? 'person' : 'people'}</span> : null}
          </div>
          {splitAmounts.length ? null : <p className="px-4 pb-2 text-sm text-ink-2">No shares recorded for this expense.</p>}
          <ul className="divide-y divide-line px-4">
            {splitAmounts.map((share) => {
              const member = membersMap[share.uid]
              const name = member?.name || 'Unknown member'
              const isPayer = share.uid === expense.paidBy
              return (
                <li className="flex min-w-0 items-center gap-3 py-2.5" key={share.uid}>
                  <Avatar label={`${name} profile photo`} name={name} size="sm" src={member?.photoURL} uid={share.uid} />
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-sm font-medium text-ink [overflow-wrap:anywhere]">{name}</p>
                    <p className={`text-xs ${isPayer ? 'text-credit' : 'text-ink-2'}`}>
                      {isPayer ? 'Paid the bill' : `Covered by ${payerName}`}
                    </p>
                  </div>
                  <span className="money shrink-0 text-sm font-semibold text-ink">{formatCurrency(share.amount, currency)}</span>
                </li>
              )
            })}
          </ul>
          <TicketTear className="mx-4 mt-1" />
          <div className="flex items-center justify-between gap-3 px-4 pb-3.5 pt-3">
            <span className="text-sm font-semibold text-ink">Total</span>
            <span className="money font-display text-lg font-semibold text-ink">{formatCurrency(expense.amount, currency)}</span>
          </div>
        </section>

        {expense.receiptURL && canViewReceipts ? (
          <ExternalAnchor className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line bg-surface px-3.5 text-sm font-semibold text-ink transition hover:bg-inset/60" href={expense.receiptURL}>
            <ExternalLink aria-hidden="true" className="h-4 w-4" /> View receipt
          </ExternalAnchor>
        ) : null}
        {expense.receiptURL && !canViewReceipts ? (
          <p className="rounded-xl bg-canvas px-3 py-2 text-sm leading-5 text-ink-2">{RECEIPT_VIEW_DENIED_MESSAGE}</p>
        ) : null}
        <ReceiptAttachments canManage={canManage} currentUser={currentUser} expense={expense} trip={trip} />
      </div>
    </Modal>
  )
}
