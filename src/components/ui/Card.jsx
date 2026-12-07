import { forwardRef } from 'react'

import { cn } from '../../lib/utils'

/** Base surface. `tone="raised"` lifts key financial summaries; `tone="inset"` sits inside other cards. */
export const Card = forwardRef(({ className, children, tone = 'default', as: Component = 'div', ...props }, ref) => (
  <Component
    ref={ref}
    className={cn(
      'min-w-0 rounded-2xl border p-5',
      tone === 'inset'
        ? 'border-slate-100 bg-slate-50'
        : tone === 'raised'
          ? 'surface-raised border-slate-200 bg-white shadow-elevated'
          : 'border-slate-200 bg-white shadow-card',
      className,
    )}
    {...props}
  >
    {children}
  </Component>
))

Card.displayName = 'Card'
