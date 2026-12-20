import { formatCurrency } from '../../lib/currency'
import { fromMinorUnits, toMinorUnits } from '../../lib/money.js'

export const BudgetBar = ({ spent = 0, budget = 0, currency = 'INR' }) => {
  if (!budget) {
    return null
  }

  const budgetMinor = toMinorUnits(budget, currency)
  const spentMinor = toMinorUnits(spent, currency)
  const ratio = budgetMinor > 0 ? Math.min(spentMinor / budgetMinor, 1) : 0
  const over = spentMinor > budgetMinor
  const left = fromMinorUnits(budgetMinor - spentMinor, currency)

  const percent = Math.round(ratio * 100)
  const nearLimit = !over && ratio >= 0.85
  const barTone = over ? 'bg-debit' : nearLimit ? 'bg-warn' : 'bg-credit'

  return (
    <div className="rounded-xl border border-line bg-surface p-4">
      <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-1">
        <div className="min-w-0">
          <p className="text-xs text-ink-2">Trip budget</p>
          <p className="mt-0.5 font-display text-lg font-semibold text-ink">
            <span className="money">{formatCurrency(spent, currency)}</span>
            <span className="text-sm font-medium text-ink-2"> of <span className="money">{formatCurrency(budget, currency)}</span></span>
          </p>
        </div>
        <p className={`money text-sm font-semibold ${over ? 'text-debit' : nearLimit ? 'text-warn' : 'text-ink-2'}`}>
          {over
            ? `${formatCurrency(Math.abs(left), currency)} over`
            : `${formatCurrency(left, currency)} left`}
        </p>
      </div>
      <div
        aria-label="Budget used"
        aria-valuemax={100}
        aria-valuemin={0}
        aria-valuenow={over ? 100 : percent}
        aria-valuetext={over ? 'Over budget' : `${percent}% used`}
        className="mt-3 h-1.5 overflow-hidden rounded-full bg-inset"
        role="progressbar"
      >
        <div
          className={`h-full rounded-full transition-[width] duration-300 ${barTone}`}
          style={{ width: `${Math.max(ratio * 100, spent > 0 ? 4 : 0)}%` }}
        />
      </div>
    </div>
  )
}
