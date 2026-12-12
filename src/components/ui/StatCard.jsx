import { cn } from '../../lib/utils'

/**
 * A labelled figure. No icon tile, no accent stripe: the number carries the block.
 * `tone` is accepted for compatibility; only "credit"/"debit" change the figure's ink.
 */
export const StatCard = ({ label, value, tone, helper, icon: Icon, className }) => (
  <div className={cn('min-w-0 rounded-xl border border-line bg-surface p-4', className)}>
    <p className="flex min-w-0 items-center gap-1.5 text-xs text-ink-2">
      {Icon ? <Icon aria-hidden="true" className="h-4 w-4 shrink-0 text-ink-3" /> : null}
      <span className="min-w-0 truncate">{label}</span>
    </p>
    <p className={cn('money mt-1 font-display text-xl font-semibold text-ink [overflow-wrap:anywhere] [white-space:normal]', tone === 'credit' && 'text-credit', tone === 'debit' && 'text-debit')}>{value}</p>
    {helper ? <p className="mt-0.5 text-2xs text-ink-3">{helper}</p> : null}
  </div>
)
