import { Inbox } from 'lucide-react'

import { cn } from '../../lib/utils'
import { Button } from './Button'

/**
 * Guidance for empty screens: what this area is for and the next useful step.
 * `compact` fits inside cards; the default is a full section placeholder.
 */
export const EmptyState = ({
  title,
  description,
  actionLabel,
  onAction,
  secondaryActionLabel,
  onSecondaryAction,
  icon: Icon = Inbox,
  compact = false,
  className,
}) => (
  <div
    className={cn(
      'empty-state relative flex flex-col items-center overflow-hidden rounded-2xl border border-dashed border-slate-200 bg-white text-center',
      compact ? 'px-5 py-8' : 'px-6 py-14 sm:py-16',
      className,
    )}
  >
    <div aria-hidden="true" className={cn('empty-state__icon relative mb-4 flex items-center justify-center rounded-2xl text-teal', compact ? 'h-12 w-12' : 'h-14 w-14')}>
      <Icon className={compact ? 'h-5 w-5' : 'h-6 w-6'} strokeWidth={1.9} />
    </div>
    <p className={cn('font-display font-semibold tracking-tight text-ink', compact ? 'text-base' : 'text-xl')}>{title}</p>
    {description ? <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-dusk">{description}</p> : null}
    {(actionLabel && onAction) || (secondaryActionLabel && onSecondaryAction) ? (
      <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
        {actionLabel && onAction ? <Button onClick={onAction} type="button">{actionLabel}</Button> : null}
        {secondaryActionLabel && onSecondaryAction ? <Button onClick={onSecondaryAction} type="button" variant="secondary">{secondaryActionLabel}</Button> : null}
      </div>
    ) : null}
  </div>
)
