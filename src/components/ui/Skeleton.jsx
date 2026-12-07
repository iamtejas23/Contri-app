import { cn } from '../../lib/utils'

/** Shimmering placeholder. Decorative: wrap groups in an element with role="status". */
export const Skeleton = ({ className = '' }) => (
  <div aria-hidden="true" className={cn('skeleton rounded-2xl', className)} />
)

/** A card-shaped placeholder that mirrors list rows (avatar, two lines, amount). */
export const SkeletonRow = ({ className = '' }) => (
  <div aria-hidden="true" className={cn('flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4', className)}>
    <div className="skeleton h-10 w-10 shrink-0 rounded-full" />
    <div className="min-w-0 flex-1 space-y-2">
      <div className="skeleton h-3.5 w-2/5 rounded-full" />
      <div className="skeleton h-3 w-3/5 rounded-full" />
    </div>
    <div className="skeleton h-5 w-16 rounded-full" />
  </div>
)

export const SkeletonGroup = ({ label = 'Loading', children, className = '' }) => (
  <div aria-busy="true" aria-label={label} className={className} role="status">
    {children}
  </div>
)
