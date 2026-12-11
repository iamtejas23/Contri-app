import { ExternalLink } from 'lucide-react'

import { formatCurrency } from '../../lib/currency'
import { formatDate } from '../../lib/date'
import { resolveExpenseCreator } from '../../lib/expenseCreators'
import { canViewTripReceipts, RECEIPT_VIEW_DENIED_MESSAGE } from '../../lib/receiptPermissions'
import { resolveSplitAmounts } from '../../lib/splits'
import { getCategoryMeta } from '../../lib/categories'
import { ticketRef } from '../../lib/ticket'
import { Avatar } from '../ui/Avatar'
import { Ticket, TicketBarcode, TicketTear } from '../ui/Ticket'
import { Modal } from '../ui/Modal'
import { ReceiptAttachments } from './ReceiptAttachments'

export const ExpenseDetailDialog = ({ expense, open, onClose, currency, membersMap, creationActivityMap, trip, currentUser, canManage = false }) => {
  if (!expense) return null

  const creator = resolveExpenseCreator(expense, membersMap, creationActivityMap)
  const payer = membersMap[expense.paidBy]
  const splitAmounts = resolveSplitAmounts({ ...expense, currency })
  const canViewReceipts = canViewTripReceipts(trip, currentUser)

  const payerName = payer?.name || 'Unknown member'
  const meta = getCategoryMeta(expense.category)
  const reference = ticketRef(expense.id)

  return (
    <Modal description="Expense details" onClose={onClose} open={open} size="profile" title={expense.title || 'Expense details'}>
      <div className="space-y-5">
        {/* Featured ticket */}
        <div className="ticket-stack">
          <Ticket featured>
            <div className="ticket__body">
              <div className="flex min-w-0 items-center justify-between gap-3">
                <span className="inline-flex min-w-0 items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-xs font-semibold text-white/90">
                  <span aria-hidden="true">{meta.emoji}</span>
                  <span className="truncate">{expense.category || 'Other'}</span>
                </span>
                <span className="receipt-mono flex-shrink-0 text-white/60">No. {reference}</span>
              </div>
              <p className="mt-4 text-[11px] font-semibold uppercase tracking-[0.16em] text-white/60">Total amount</p>
              <p className="money mt-1 font-display text-[2.1rem] font-bold leading-none tracking-tight text-white sm:text-[2.4rem]">
                {formatCurrency(expense.amount, currency)}
              </p>
              <div className="mt-4 grid min-w-0 grid-cols-2 gap-3 text-sm">
                <div className="min-w-0">
                  <p className="text-[11px] uppercase tracking-[0.12em] text-white/55">Paid by</p>
                  <p className="mt-1.5 flex min-w-0 items-center gap-2 font-semibold text-white">
                    <Avatar label={`${payerName} profile photo`} name={payerName} size="sm" src={payer?.photoURL} uid={expense.paidBy} />
                    <span className="min-w-0 break-words [overflow-wrap:anywhere]">{payerName}</span>
                  </p>
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] uppercase tracking-[0.12em] text-white/55">Date</p>
                  <p className="mt-1.5 font-semibold text-white">{formatDate(expense.date || expense.createdAt, 'dd MMM yyyy')}</p>
                  <p className="receipt-mono mt-0.5 text-white/55">{formatDate(expense.date || expense.createdAt, 'EEEE')}</p>
                </div>
              </div>
            </div>
            <TicketTear />
            <div className="ticket__stub flex min-w-0 items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-emerald-300">Recorded</p>
                <p className="mt-0.5 truncate text-xs text-white/60">Added by {creator.name}</p>
              </div>
              <TicketBarcode className="w-28 flex-shrink-0 text-white/80 sm:w-36" value={expense.id} />
            </div>
          </Ticket>
        </div>

        {expense.note ? (
          <p className="break-words rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-dusk [overflow-wrap:anywhere]">“{expense.note}”</p>
        ) : null}

        {/* Receipt: individual shares */}
        <section aria-labelledby="expense-shares-heading" className="rounded-2xl border border-slate-200 bg-white">
          <div className="flex items-center justify-between gap-3 px-4 pb-2 pt-3.5">
            <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-dusk" id="expense-shares-heading">Shares</h3>
            {splitAmounts.length ? <span className="text-xs text-dusk">{splitAmounts.length} {splitAmounts.length === 1 ? 'person' : 'people'}</span> : null}
          </div>
          {splitAmounts.length ? null : <p className="px-4 pb-2 text-sm text-dusk">No shares recorded for this expense.</p>}
          <ul className="divide-y divide-slate-100 px-4">
            {splitAmounts.map((share) => {
              const member = membersMap[share.uid]
              const name = member?.name || 'Unknown member'
              const isPayer = share.uid === expense.paidBy
              return (
                <li className="flex min-w-0 items-center gap-3 py-2.5" key={share.uid}>
                  <Avatar label={`${name} profile photo`} name={name} size="sm" src={member?.photoURL} uid={share.uid} />
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-sm font-medium text-ink [overflow-wrap:anywhere]">{name}</p>
                    <p className={`text-xs ${isPayer ? 'text-positive' : 'text-dusk'}`}>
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
            <span className="money font-display text-lg font-bold text-ink">{formatCurrency(expense.amount, currency)}</span>
          </div>
        </section>

        {expense.receiptURL && canViewReceipts ? (
          <a className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-semibold text-ink shadow-sm transition hover:bg-slate-50" href={expense.receiptURL} rel="noreferrer" target="_blank">
            <ExternalLink aria-hidden="true" className="h-4 w-4" /> View receipt
          </a>
        ) : null}
        {expense.receiptURL && !canViewReceipts ? (
          <p className="rounded-xl bg-sand px-3 py-2 text-sm leading-5 text-dusk">{RECEIPT_VIEW_DENIED_MESSAGE}</p>
        ) : null}
        <ReceiptAttachments canManage={canManage} currentUser={currentUser} expense={expense} trip={trip} />
      </div>
    </Modal>
  )
}
