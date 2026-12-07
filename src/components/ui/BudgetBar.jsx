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
  const barTone = over ? 'bg-negative' : nearLimit ? 'bg-amber-500' : 'bg-teal'

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-card sm:p-5">
      <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-1">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-dusk">Trip budget</p>
          <p className="mt-1 font-display text-lg font-bold text-ink">
            <span className="money">{formatCurrency(spent, currency)}</span>
            <span className="text-sm font-medium text-dusk"> of <span className="money">{formatCurrency(budget, currency)}</span></span>
          </p>
        </div>
        <p className={`money text-sm font-semibold ${over ? 'text-negative' : nearLimit ? 'text-amber-700' : 'text-positive'}`}>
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
        className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100"
        role="progressbar"
      >
        <div
          className={`h-full rounded-full transition-all duration-500 ${barTone}`}
          style={{ width: `${Math.max(ratio * 100, spent > 0 ? 4 : 0)}%` }}
        />
      </div>
    </div>
  )
}
