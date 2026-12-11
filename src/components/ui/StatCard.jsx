import { cn } from '../../lib/utils'

const toneStyles = {
  coral:  'stat-tone--coral',
  teal:   'stat-tone--teal',
  mint:   'stat-tone--teal',
  blue:   'stat-tone--blue',
  violet: 'stat-tone--violet',
}

/** Headline figure with a label and helper line. Values use tabular numerals for scanning. */
export const StatCard = ({ label, value, tone = 'teal', helper, icon: Icon, className }) => (
  <div className={cn('stat-card relative min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white p-4 shadow-card sm:p-5', toneStyles[tone] ?? toneStyles.teal, className)}>
    <div className="flex items-start justify-between gap-2">
      <p className="min-w-0 text-[11px] font-semibold uppercase leading-4 tracking-[0.08em] text-dusk sm:tracking-[0.12em]">{label}</p>
      {Icon ? (
        <span aria-hidden="true" className="stat-card__icon hidden h-7 w-7 min-[400px]:flex flex-shrink-0 items-center justify-center rounded-lg sm:h-9 sm:w-9 sm:rounded-xl">
          <Icon className="h-4 w-4" />
        </span>
      ) : null}
    </div>
    <p className="amount mt-2 break-words font-display text-[1.3rem] font-semibold min-[420px]:text-[1.45rem] sm:text-[1.65rem] leading-tight tracking-tight text-ink [overflow-wrap:anywhere]">{value}</p>
    {helper ? <p className="mt-1 text-[11px] leading-4 text-dusk sm:text-xs sm:leading-5">{helper}</p> : null}
  </div>
)
