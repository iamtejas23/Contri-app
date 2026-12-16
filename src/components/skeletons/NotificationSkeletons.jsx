import { Skeleton, SkeletonGroup, SkeletonText } from '../ui/Skeleton'

/** Matches the notification sheet: the two clear actions, then avatar rows. */
export const NotificationListSkeleton = ({ count = 4 }) => (
  <SkeletonGroup label="Loading notifications">
    <div className="mb-4 flex justify-end gap-2">
      <Skeleton className="h-10 w-28" />
      <Skeleton className="h-10 w-32" />
    </div>
    <div className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
      {Array.from({ length: count }, (_, index) => (
        <div className="flex min-h-20 items-start gap-3 px-4 py-3.5" key={index}>
          <Skeleton className="mt-1 h-9 w-9 shrink-0 rounded-full" />
          <div className="min-w-0 flex-1">
            {/* On phones the time drops under the title and the detail takes two lines. */}
            <div className="flex flex-col gap-x-2 gap-y-1 sm:flex-row sm:items-center sm:justify-between">
              <SkeletonText className="min-w-0 text-base sm:flex-1" width={index % 2 ? 'w-3/5' : 'w-4/5'} />
              <SkeletonText className="text-xs" width="w-12" />
            </div>
            <SkeletonText className="mt-1 text-sm" width={index % 2 ? 'w-4/5' : 'w-full sm:w-3/5'} />
            <SkeletonText className="text-sm sm:hidden" width="w-2/5" />
          </div>
        </div>
      ))}
    </div>
  </SkeletonGroup>
)

/** Matches the "Clear by trip" choices. */
export const TripChoicesSkeleton = ({ count = 3 }) => (
  <SkeletonGroup className="space-y-2" label="Loading trips">
    {Array.from({ length: count }, (_, index) => (
      <div className="flex min-h-14 items-center justify-between gap-3 rounded-xl border border-line px-4 py-3" key={index}>
        <div className="min-w-0 flex-1">
          <SkeletonText className="text-base" width="w-2/5" />
          <SkeletonText className="mt-0.5 text-xs" width="w-24" />
        </div>
        <Skeleton className="h-4 w-4 shrink-0 rounded-sm" />
      </div>
    ))}
  </SkeletonGroup>
)
