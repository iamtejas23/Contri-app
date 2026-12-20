import { Skeleton, SkeletonAvatarStack, SkeletonGroup, SkeletonText } from '../ui/Skeleton'

/** Same boxes as TripCard: cover, name, badges and description, members and dates. */
export const TripCardSkeleton = () => (
  <div className="flex h-full flex-col overflow-hidden rounded-2xl border border-line bg-surface px-3.5">
    <div className="flex items-center gap-3.5 pb-3 pt-3.5">
      <Skeleton className="h-[4.75rem] w-[4.75rem] shrink-0" />
      <div className="min-w-0 flex-1">
        <SkeletonText className="text-lg" width="w-3/5" />
        <div className="mt-1 flex gap-1.5">
          <Skeleton className="h-5 w-16 rounded-full" />
          <Skeleton className="h-5 w-14 rounded-full" />
        </div>
        <SkeletonText className="mt-1.5 text-xs" width="w-4/5" />
      </div>
    </div>
    <div className="mt-auto flex items-center justify-between gap-2 border-t border-line py-2">
      <SkeletonAvatarStack size="h-7 w-7" />
      <SkeletonText className="text-xs" width="w-28" />
    </div>
  </div>
)

export const TripCardsSkeleton = ({ count = 3 }) => (
  <SkeletonGroup className="grid gap-3 md:grid-cols-2 xl:grid-cols-3" label="Loading your trips">
    {Array.from({ length: count }, (_, index) => <TripCardSkeleton key={index} />)}
  </SkeletonGroup>
)
