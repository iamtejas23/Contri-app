import { cn } from '../../lib/utils'

// Meaning, not decoration: neutral, brand (selected / info), credit, debit, warn.
// Legacy tone names map onto those five.
const tones = {
  default: 'bg-inset text-ink-2',
  teal: 'bg-brand-tint text-brand',
  mint: 'bg-brand-tint text-brand',
  blue: 'bg-brand-tint text-brand',
  violet: 'bg-brand-tint text-brand',
  green: 'bg-credit-tint text-credit',
  red: 'bg-debit-tint text-debit',
  coral: 'bg-warn-tint text-warn',
  amber: 'bg-warn-tint text-warn',
}

/** Compact status label. `dot` adds a leading status mark for scanning. */
export const Badge = ({ children, className, tone = 'default', dot = false }) => (
  <span
    className={cn(
      'inline-flex min-w-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-2xs font-semibold',
      tones[tone] ?? tones.default,
      className,
    )}
  >
    {dot ? <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-current" /> : null}
    {children}
  </span>
)
