import { AlertTriangle, CircleCheck, Clock3, LoaderCircle, PencilLine, RotateCw, Trash2 } from 'lucide-react'

import { formatCurrency } from '../../lib/currency'
import { formatDate } from '../../lib/date'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { CategoryIcon } from './categoryIcon'

const STATUS = {
  pending: { label: 'Pending sync', tone: 'amber', Icon: Clock3 },
  syncing: { label: 'Syncing', tone: 'teal', Icon: LoaderCircle },
  synced: { label: 'Synced', tone: 'green', Icon: CircleCheck },
  failed: { label: 'Failed', tone: 'red', Icon: AlertTriangle },
}

// Editing cannot help when the trip itself is gone or the original already landed.
const NOT_EDITABLE = new Set(['trip-unavailable', 'original-already-saved', 'currency-changed', 'id-taken'])
const NOT_RETRYABLE = new Set(['original-already-saved', 'id-taken'])

export const SyncBadge = ({ status }) => {
  const { label, tone, Icon } = STATUS[status] || STATUS.pending
  return (
    <Badge tone={tone}>
      <Icon aria-hidden="true" className={`h-3 w-3 shrink-0 ${status === 'syncing' ? 'animate-spin motion-reduce:animate-none' : ''}`} />
      {label}
    </Badge>
  )
}

const statusNote = (entry, online) => {
  if (entry.status === 'failed') return entry.error?.message || 'This expense could not be saved.'
  if (entry.status === 'pending' && !online) return 'Saved on this device. It will sync when you’re back online.'
  if (entry.status === 'pending' && entry.error) return `${entry.error.message} Trying again automatically.`
  return ''
}

/** Expenses that exist only on this device, kept apart from the confirmed list. */
export const QueuedExpenses = ({ entries, membersMap, online, onRetry, onEdit, onDiscard }) => {
  if (!entries.length) return null

  return (
    <section aria-labelledby="queued-expenses-heading" className="rounded-xl border border-dashed border-line-strong bg-surface">
      <div className="px-4 pb-3 pt-3.5">
        <h3 className="text-sm font-semibold text-ink" id="queued-expenses-heading">Only on this device</h3>
        <p className="mt-0.5 text-xs text-ink-2">Not counted in the hisab and not visible to others until synced.</p>
      </div>
      <ul className="divide-y divide-line border-t border-line">
        {entries.map((entry) => {
          const { values } = entry
          const title = values.title || 'Untitled expense'
          const note = statusNote(entry, online)
          const failed = entry.status === 'failed'
          const idle = failed || entry.status === 'pending'
          return (
            <li className="flex min-w-0 items-start gap-3 px-4 py-3.5" data-sync-status={entry.status} key={entry.opId}>
              <span aria-hidden="true" className="mt-0.5 grid h-10 w-10 flex-shrink-0 place-items-center rounded-full bg-inset text-ink-2">
                <CategoryIcon category={values.category} className="h-5 w-5" strokeWidth={1.75} />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex min-w-0 items-baseline justify-between gap-3">
                  <h4 className="min-w-0 break-words text-base font-medium text-ink [overflow-wrap:anywhere]">{title}</h4>
                  <p className="money flex-shrink-0 font-display text-lg font-semibold text-ink-2">{formatCurrency(values.amount, entry.currency)}</p>
                </div>
                <p className="mt-0.5 break-words text-sm text-ink-2 [overflow-wrap:anywhere]">
                  Paid by <span className="font-medium text-ink">{membersMap[values.paidBy]?.name || 'Unknown member'}</span>
                  <span aria-hidden="true"> · </span>
                  <span className="whitespace-nowrap">{formatDate(values.date, 'dd MMM yyyy')}</span>
                </p>
                <div className="mt-1.5" role="status"><SyncBadge status={entry.status} /></div>
                {note ? <p className={`mt-1.5 text-sm ${failed ? 'text-debit' : 'text-ink-2'}`}>{note}</p> : null}
                {idle ? (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {(failed ? !NOT_RETRYABLE.has(entry.error?.code) : online) ? (
                      <Button aria-label={`Retry syncing ${title}`} onClick={() => onRetry(entry)} size="sm" type="button" variant="secondary">
                        <RotateCw aria-hidden="true" /> Retry
                      </Button>
                    ) : null}
                    {failed && !NOT_EDITABLE.has(entry.error?.code) ? (
                      <Button aria-label={`Edit ${title}`} onClick={() => onEdit(entry)} size="sm" type="button" variant="secondary">
                        <PencilLine aria-hidden="true" /> Edit
                      </Button>
                    ) : null}
                    <Button aria-label={`Discard ${title}`} onClick={() => onDiscard(entry)} size="sm" type="button" variant="danger-ghost">
                      <Trash2 aria-hidden="true" /> Discard
                    </Button>
                  </div>
                ) : null}
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
