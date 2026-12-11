import { LoaderCircle } from 'lucide-react'

import { cn } from '../../lib/utils'

/**
 * Compact on/off switch. The visual track is 44×24px; the button itself is at
 * least 44px tall so it stays an easy touch target. `loading` keeps the current
 * state visible and shows a spinner in the thumb.
 */
export const Switch = ({ checked = false, onChange, disabled = false, loading = false, label, className, ...props }) => (
  <button
    aria-busy={loading || undefined}
    aria-checked={checked}
    aria-label={label}
    className={cn(
      'group relative inline-flex min-h-11 flex-none items-center justify-center rounded-full px-0.5 outline-none disabled:cursor-not-allowed',
      loading && 'cursor-wait',
      className,
    )}
    disabled={disabled || loading}
    onClick={() => onChange?.(!checked)}
    role="switch"
    type="button"
    {...props}
  >
    <span
      aria-hidden="true"
      className={cn(
        'relative inline-flex h-6 w-11 items-center rounded-full border transition-colors duration-200 group-focus-visible:ring-2 group-focus-visible:ring-teal group-focus-visible:ring-offset-2 group-disabled:opacity-50',
        checked ? 'border-teal bg-teal' : 'border-slate-300 bg-slate-200',
      )}
    >
      <span
        className={cn(
          'grid h-5 w-5 place-items-center rounded-full bg-white shadow-sm transition-transform duration-200 motion-reduce:transition-none',
          checked ? 'translate-x-[1.25rem]' : 'translate-x-0.5',
        )}
      >
        {loading ? <LoaderCircle className="h-3 w-3 animate-spin text-slate-500" /> : null}
      </span>
    </span>
  </button>
)

/** Label + description + control in one aligned row that never wraps the control away. */
export const SettingRow = ({ icon: Icon, iconClassName, title, description, children, className }) => (
  <div className={cn('flex min-w-0 items-center gap-3', className)}>
    {Icon ? (
      <span aria-hidden="true" className={cn('grid h-10 w-10 flex-none place-items-center rounded-xl bg-slate-100 text-dusk', iconClassName)}>
        <Icon className="h-5 w-5" />
      </span>
    ) : null}
    <div className="min-w-0 flex-1">
      <p className="text-sm font-semibold text-ink">{title}</p>
      {description ? <div className="mt-0.5 text-xs leading-5 text-dusk">{description}</div> : null}
    </div>
    {children ? <div className="flex flex-none items-center">{children}</div> : null}
  </div>
)
