import { ArrowDownLeft, ArrowUpRight, CheckCircle2, Receipt } from 'lucide-react'
import {
  Bar, BarChart, CartesianGrid, Cell, Pie, PieChart,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts'

import { formatCurrency } from '../../lib/currency'
import { EmptyState } from '../ui/EmptyState'
import { Card } from '../ui/Card'

// Categorical inks for charts; each theme defines its own set in index.css.
const COLORS = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)', 'var(--chart-6)']

const chartStyle = {
  contentStyle: {
    borderRadius: '12px',
    border: '1px solid var(--chart-grid)',
    boxShadow: 'var(--shadow-float)',
    fontSize: '13px',
    backgroundColor: 'rgb(var(--c-surface))',
    color: 'rgb(var(--c-ink))',
  },
  itemStyle: { color: 'rgb(var(--c-ink))' },
  labelStyle: { color: 'rgb(var(--c-ink-2))' },
  cursor: { fill: 'rgb(var(--c-inset))' },
}
const axisTick = { fontSize: 12, fill: 'var(--chart-label)' }

const compactNumber = new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 })
const compactAxis = (value) => compactNumber.format(value)
const shortName = (value = '') => (value.length > 9 ? `${value.slice(0, 8)}…` : value)

/** One labelled figure in the ledger list: label and helper left, amount right. */
const LedgerRow = ({ label, helper, value, className = '' }) => (
  <div className="flex min-w-0 items-baseline justify-between gap-4 px-4 py-3">
    <div className="min-w-0">
      <p className="text-sm text-ink">{label}</p>
      {helper ? <p className="mt-0.5 text-2xs text-ink-3">{helper}</p> : null}
    </div>
    <p className={`money shrink-0 text-base font-semibold ${className || 'text-ink'}`}>{value}</p>
  </div>
)

/** Your position on this trip: direction shown by ink, word and arrow together. */
const PositionPanel = ({ owe, receive, currency }) => {
  const direction = receive > owe ? 'receive' : owe > 0 ? 'owe' : 'settled'
  const { Icon, label, ink, amount } = {
    receive: { Icon: ArrowDownLeft, label: 'You get back', ink: 'text-credit', amount: receive },
    owe: { Icon: ArrowUpRight, label: 'You owe', ink: 'text-debit', amount: owe },
    settled: { Icon: CheckCircle2, label: 'You are settled up', ink: 'text-ink-2', amount: 0 },
  }[direction]
  return (
    <section aria-label="Your position" className="rounded-xl border border-line bg-surface px-4 py-5 sm:px-6">
      <p className={`flex items-center gap-1.5 text-sm font-medium ${ink}`}>
        <Icon aria-hidden="true" className="h-4 w-4" />
        {label}
      </p>
      {direction !== 'settled' ? (
        <p className={`money mt-1 font-display text-3xl font-semibold tracking-[-0.01em] ${ink}`}>{formatCurrency(amount, currency)}</p>
      ) : (
        <p className="mt-1 text-sm text-ink-2">Nothing to pay or collect on this trip.</p>
      )}
      {direction === 'receive' && owe > 0 ? <p className="mt-1 text-sm text-ink-2">You also owe <span className="money font-semibold text-debit">{formatCurrency(owe, currency)}</span></p> : null}
      {direction === 'owe' && receive > 0 ? <p className="mt-1 text-sm text-ink-2">You also get back <span className="money font-semibold text-credit">{formatCurrency(receive, currency)}</span></p> : null}
    </section>
  )
}

export const TripDashboard = ({ trip, metrics, onAddExpense }) => {
  if (!metrics.totalSpent) {
    return (
      <EmptyState
        actionLabel="Add first expense"
        description="Log the first diesel, toll, meal, or hotel bill. Totals and the hisab show up right after."
        icon={Receipt}
        onAction={onAddExpense}
        title="No kharcha yet"
      />
    )
  }

  return (
    <div className="space-y-5">
      <PositionPanel currency={trip.currency} owe={metrics.yourOwed || 0} receive={metrics.yourReceivable || 0} />

      <div className="grid gap-5 lg:grid-cols-2">
        {/* Ledger summary */}
        <section aria-labelledby="hisab-summary" className="min-w-0">
          <h3 className="mb-2 font-display text-lg font-semibold text-ink" id="hisab-summary">Trip hisab</h3>
          <div className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
            <LedgerRow label="Total expenses" helper="Recorded expenses; settlements excluded" value={formatCurrency(metrics.totalSpent, trip.currency)} />
            <LedgerRow label="Paid by you" helper="Upfront payments you made" value={formatCurrency(metrics.yourPaid, trip.currency)} />
            <LedgerRow label="Your expense share" helper="Your allocated part of expenses" value={formatCurrency(metrics.yourShare, trip.currency)} />
            <LedgerRow label="Settled" helper="Recorded transfers, not expenses" value={formatCurrency(metrics.settledAmount, trip.currency)} />
            <LedgerRow label="Trip outstanding" helper="Unsettled amount across the group" value={formatCurrency(metrics.outstandingAmount, trip.currency)} />
          </div>
        </section>

        {/* Highlights */}
        <section aria-labelledby="hisab-highlights" className="min-w-0">
          <h3 className="mb-2 font-display text-lg font-semibold text-ink" id="hisab-highlights">Who led the ledger?</h3>
          <div className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
            <LedgerRow label={metrics.topSpender?.name || '—'} helper="Paid most upfront" value={formatCurrency(metrics.topSpender?.amount || 0, trip.currency)} />
            <LedgerRow className="text-credit" label={metrics.mostOwed?.name || '—'} helper="Most owed" value={formatCurrency(metrics.mostOwed?.net || 0, trip.currency)} />
          </div>
        </section>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        {/* Category pie */}
        <Card>
          <h3 className="font-display text-lg font-semibold text-ink">Where the money went</h3>
          <div className="mt-4 h-56">
            <ResponsiveContainer height="100%" width="100%">
              <PieChart>
                <Pie data={metrics.categoryData} dataKey="value" innerRadius={56} outerRadius={84} paddingAngle={2} stroke="rgb(var(--c-surface))" strokeWidth={2}>
                  {metrics.categoryData.map((entry, i) => (
                    <Cell key={entry.name} fill={COLORS[i % COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip formatter={(v) => formatCurrency(v, trip.currency)} {...chartStyle} />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <ul className="divide-y divide-line">
            {metrics.categoryData.map((entry, i) => (
              <li key={entry.name} className="flex min-w-0 items-center gap-2.5 py-2 text-sm">
                <span aria-hidden="true" className="h-2.5 w-2.5 flex-shrink-0 rounded-sm" style={{ backgroundColor: COLORS[i % COLORS.length] }} />
                <span className="min-w-0 flex-1 truncate text-ink-2">{entry.name}</span>
                <span className="money font-semibold text-ink">{formatCurrency(entry.value, trip.currency)}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        {/* Daily timeline */}
        <Card>
          <h3 className="font-display text-lg font-semibold text-ink">Peaks across the trip</h3>
          <div className="mt-4 h-64">
            <ResponsiveContainer height="100%" width="100%">
              <BarChart data={metrics.dailyData}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
                <XAxis dataKey="label" tickLine={false} axisLine={false} tick={axisTick} />
                <YAxis tickFormatter={compactAxis} tickLine={false} axisLine={false} tick={axisTick} width={44} />
                <Tooltip formatter={(v) => formatCurrency(v, trip.currency)} {...chartStyle} />
                <Bar dataKey="value" fill="var(--chart-1)" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-4 divide-y divide-line border-t border-line" aria-label="Member financial summaries">
            {metrics.contributionsData.map((member) => (
              <div key={member.uid} className="grid min-w-0 grid-cols-2 gap-x-3 gap-y-1 py-3 text-sm sm:grid-cols-4">
                <p className="col-span-2 truncate font-semibold text-ink sm:col-span-4" title={member.name}>{member.name}</p>
                <p className="min-w-0 text-ink-2"><span className="block text-2xs text-ink-3">Paid</span><span className="money block truncate font-medium text-ink">{formatCurrency(member.paid || 0, trip.currency)}</span></p>
                <p className="min-w-0 text-ink-2"><span className="block text-2xs text-ink-3">Share</span><span className="money block truncate font-medium text-ink">{formatCurrency(member.share || 0, trip.currency)}</span></p>
                <p className="min-w-0 text-ink-2"><span className="block text-2xs text-ink-3">Settled sent / received</span><span className="money block truncate font-medium text-ink">{formatCurrency(member.settledOut || 0, trip.currency)} / {formatCurrency(member.settledIn || 0, trip.currency)}</span></p>
                <p className="min-w-0 text-ink-2"><span className="block text-2xs text-ink-3">Net balance</span><span className={`money block truncate font-semibold ${(member.net || 0) > 0 ? 'text-credit' : (member.net || 0) < 0 ? 'text-debit' : 'text-ink'}`}>{formatCurrency(member.net || 0, trip.currency)}</span></p>
              </div>
            ))}
          </div>
        </Card>

        {/* Member contributions */}
        <Card>
          <h3 className="font-display text-lg font-semibold text-ink">Who paid the most upfront</h3>
          <div className="mt-4 h-64">
            <ResponsiveContainer height="100%" width="100%">
              <BarChart data={metrics.contributionsData}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
                <XAxis dataKey="name" interval={0} tickFormatter={shortName} tickLine={false} axisLine={false} tick={axisTick} />
                <YAxis tickFormatter={compactAxis} tickLine={false} axisLine={false} tick={axisTick} width={44} />
                <Tooltip formatter={(v) => formatCurrency(v, trip.currency)} {...chartStyle} />
                <Bar dataKey="amount" fill="var(--chart-1)" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>
    </div>
  )
}
