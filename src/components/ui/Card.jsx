import { forwardRef } from 'react'

import { cn } from '../../lib/utils'

/**
 * Base surface: paper on the grey counter, separated by a hairline, never a shadow.
 * `tone="inset"` is a quiet fill for blocks inside another surface (no nested borders).
 * `tone="raised"` is kept for API compatibility and renders the same as default.
 */
// cn() does not merge conflicting utilities, so a caller's own padding replaces the default.
const hasOwnPadding = (className) => /(^|\s)p-[^\s]+/.test(String(className || ''))

export const Card = forwardRef(({ className, children, tone = 'default', as: Component = 'div', ...props }, ref) => (
  <Component
    ref={ref}
    className={cn(
      'min-w-0 rounded-2xl',
      !hasOwnPadding(className) && 'p-4 sm:p-5',
      tone === 'inset' ? 'bg-inset/60' : 'border border-line bg-surface',
      className,
    )}
    {...props}
  >
    {children}
  </Component>
))

Card.displayName = 'Card'
