import { cn } from '../../lib/utils'

const tones = {
  default: 'bg-slate-100 text-slate-600 ring-slate-200/70',
  teal:    'bg-teal/10 text-teal ring-teal/20',
  coral:   'bg-orange-100 text-orange-700 ring-orange-200/70',
  mint:    'bg-teal/10 text-teal ring-teal/20',
  amber:   'bg-amber-100 text-amber-800 ring-amber-200/70',
  green:   'bg-green-100 text-green-700 ring-green-200/70',
  red:     'bg-red-100 text-red-700 ring-red-200/70',
  blue:    'bg-blue-100 text-blue-700 ring-blue-200/70',
  violet:  'bg-purple-100 text-purple-700 ring-purple-200/70',
}

/** Compact status label. `dot` adds a leading status indicator for scannability. */
export const Badge = ({ children, className, tone = 'default', dot = false }) => (
  <span
    className={cn(
      'badge inline-flex min-w-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase leading-5 tracking-[0.06em] ring-1 ring-inset',
      tones[tone] ?? tones.default,
      className,
    )}
  >
    {dot ? <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-current" /> : null}
    {children}
  </span>
)
