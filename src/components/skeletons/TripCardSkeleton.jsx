import { Skeleton, SkeletonAvatarStack, SkeletonGroup, SkeletonText } from '../ui/Skeleton'

/** Same boxes as TripCard: emoji tile, name and badges, description, members and dates. */
export const TripCardSkeleton = () => (
  <div className="flex h-full flex-col overflow-hidden rounded-xl border border-line bg-surface">
    <div className="flex items-start gap-3 p-4 pb-3">
      <Skeleton className="h-11 w-11 shrink-0 rounded-lg" />
      <div className="min-w-0 flex-1">
        <SkeletonText className="text-lg" width="w-3/5" />
        <div className="mt-1.5 flex gap-1.5">
          <Skeleton className="h-5 w-16 rounded-sm" />
          <Skeleton className="h-5 w-12 rounded-sm" />
        </div>
      </div>
    </div>
    <SkeletonText className="px-4 pb-3 text-sm" width="w-4/5" />
    <div className="mt-auto flex items-center justify-between gap-2 border-t border-line px-4 py-3">
      <SkeletonAvatarStack />
      <SkeletonText className="text-xs" width="w-28" />
    </div>
  </div>
)

export const TripCardsSkeleton = ({ count = 3 }) => (
  <SkeletonGroup className="grid gap-3 md:grid-cols-2 xl:grid-cols-3" label="Loading your trips">
    {Array.from({ length: count }, (_, index) => <TripCardSkeleton key={index} />)}
  </SkeletonGroup>
)
