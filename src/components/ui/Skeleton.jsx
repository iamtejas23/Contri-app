import { cn } from '../../lib/utils'

/** Pulsing placeholder. Decorative: wrap groups in SkeletonGroup (role="status"). */
export const Skeleton = ({ className = '' }) => (
  <div aria-hidden="true" className={cn('skeleton rounded-xl', className)} />
)

/** Mirrors a list row: avatar, two lines, amount. Stack rows inside a bordered SkeletonGroup. */
export const SkeletonRow = ({ className = '' }) => (
  <div aria-hidden="true" className={cn('flex items-center gap-3 border-b border-line bg-surface px-4 py-3.5 last:border-b-0', className)}>
    <div className="skeleton h-10 w-10 shrink-0 rounded-full" />
    <div className="min-w-0 flex-1 space-y-2">
      <div className="skeleton h-3.5 w-2/5 rounded-sm" />
      <div className="skeleton h-3 w-3/5 rounded-sm" />
    </div>
    <div className="skeleton h-4 w-16 rounded-sm" />
  </div>
)

export const SkeletonGroup = ({ label = 'Loading', children, className = '' }) => (
  <div aria-busy="true" aria-label={label} className={cn('skeleton-in', className)} role="status">
    {children}
  </div>
)
