import { cn } from '../../lib/utils'

// cn() does not merge conflicting utilities, so a caller's own radius replaces the default.
const hasOwnRadius = (className) => /(^|\s)rounded/.test(String(className || ''))

/**
 * Placeholder block. Decorative: wrap groups in SkeletonGroup, which announces them.
 * `panel` is for blocks on the always-dark brand panel.
 */
export const Skeleton = ({ className = '', panel = false }) => (
  <div
    aria-hidden="true"
    className={cn('skeleton', panel && 'skeleton--panel', !hasOwnRadius(className) && 'rounded-xl', className)}
  />
)

/**
 * One line of text. Give it the real text's size class (`text-lg`): it takes that
 * line's exact height, so swapping in the text moves nothing. `width` sizes the bar.
 */
export const SkeletonText = ({ className = 'text-sm', width = 'w-full', panel = false, align = 'start' }) => (
  <div aria-hidden="true" className={cn('skeleton-text', align === 'end' && 'justify-end', className)}>
    <Skeleton className={cn('h-[0.7em] max-w-full rounded-sm', width)} panel={panel} />
  </div>
)

/** A text field or select: the same 50px box as Input. */
export const SkeletonField = ({ className = 'w-full' }) => <Skeleton className={cn('h-[3.125rem]', className)} />

/** Overlapping member avatars with the count beside them. */
export const SkeletonAvatarStack = ({ count = 3, size = 'h-6 w-6', overlap = '-space-x-2', textClassName = 'text-xs' }) => (
  <div aria-hidden="true" className="flex min-h-9 items-center gap-2">
    <div className={cn('flex', overlap)}>
      {Array.from({ length: count }, (_, index) => (
        <Skeleton className={cn('rounded-full ring-2 ring-surface', size)} key={index} />
      ))}
    </div>
    <SkeletonText className={textClassName} width="w-16" />
  </div>
)

/**
 * A loading region. The label is read out once; the placeholders stay silent.
 * `className` lays out the placeholders, exactly as it would the loaded content.
 */
export const SkeletonGroup = ({ label = 'Loading', children, className = '' }) => (
  <div className="relative min-w-0" role="status">
    <span className="sr-only">{label}</span>
    <div aria-hidden="true" className={cn('skeleton-in', className)}>{children}</div>
  </div>
)
