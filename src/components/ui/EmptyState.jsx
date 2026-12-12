import { Inbox } from 'lucide-react'

import { cn } from '../../lib/utils'
import { Button } from './Button'

/**
 * Empty screens say what belongs here and offer the next step.
 * `compact` sits inside an existing surface; the default is a full section.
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
      'state-in flex flex-col items-center rounded-xl border border-dashed border-line-strong/60 text-center',
      compact ? 'px-5 py-8' : 'px-6 py-12',
      className,
    )}
  >
    <Icon aria-hidden="true" className={cn('mb-3 text-ink-3', compact ? 'h-6 w-6' : 'h-8 w-8')} strokeWidth={1.75} />
    <p className={cn('font-display font-semibold text-ink', compact ? 'text-base' : 'text-lg')}>{title}</p>
    {description ? <p className="mx-auto mt-1 max-w-sm text-sm text-ink-2">{description}</p> : null}
    {(actionLabel && onAction) || (secondaryActionLabel && onSecondaryAction) ? (
      <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
        {actionLabel && onAction ? <Button onClick={onAction} type="button">{actionLabel}</Button> : null}
        {secondaryActionLabel && onSecondaryAction ? <Button onClick={onSecondaryAction} type="button" variant="secondary">{secondaryActionLabel}</Button> : null}
      </div>
    ) : null}
  </div>
)
