import { Route as RouteIcon, WalletCards } from 'lucide-react'

import { Card } from '../ui/Card'
import { Skeleton, SkeletonAvatarStack, SkeletonField, SkeletonGroup, SkeletonText } from '../ui/Skeleton'

/*
 * One placeholder per trip tab, built from the same boxes as the loaded tab.
 * Headings that never depend on data are printed for real. When the trip record has
 * already arrived, `memberCount` gives member lists their true length and `canManage`
 * makes room for the actions only admins see.
 */

const times = (count, render) => Array.from({ length: count }, (_, index) => render(index))
const rowCount = (memberCount, fallback = 4) => Math.min(Math.max(memberCount || fallback, 1), 8)
const widths = ['w-2/5', 'w-1/2', 'w-1/3', 'w-3/5']
const listClass = 'divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface'

const Heading = ({ title, helper }) => (
  <>
    <p className="font-display text-lg font-semibold text-ink">{title}</p>
    {helper ? <p className="mt-0.5 text-sm text-ink-2">{helper}</p> : null}
  </>
)

/** Emoji tile, name, badges and description while the trip record is on its way. */
export const TripIdentitySkeleton = () => (
  <div aria-hidden="true" className="flex min-w-0 flex-1 items-start gap-3 sm:items-center sm:gap-4">
    <Skeleton className="h-12 w-12 shrink-0 rounded-lg" />
    <div className="min-w-0 flex-1">
      <SkeletonText className="text-2xl" width="w-3/5 sm:w-72" />
      <div className="mt-1.5 flex gap-1.5">
        <Skeleton className="h-5 w-11 rounded-sm" />
        <Skeleton className="h-5 w-16 rounded-sm" />
      </div>
      <SkeletonText className="mt-1.5 text-sm" width="w-4/5 sm:w-96" />
    </div>
  </div>
)

export const TripMembersSkeleton = () => (
  <SkeletonAvatarStack count={4} overlap="-space-x-2.5" size="h-9 w-9" textClassName="text-sm" />
)

/** The action row. It stays a placeholder until every record is in: exports need them all. */
export const TripActionsSkeleton = () => (
  <div aria-hidden="true" className="flex h-11 min-w-0 items-center gap-2 overflow-hidden">
    <Skeleton className="h-10 w-32 shrink-0" />
    {times(4, (index) => <Skeleton className="h-10 w-24 shrink-0" key={index} />)}
  </div>
)

const BudgetSkeleton = () => (
  <div className="rounded-xl border border-line bg-surface p-4">
    <SkeletonText className="text-xs" width="w-20" />
    <SkeletonText className="mt-0.5 text-lg" width="w-48" />
    <Skeleton className="mt-3 h-1.5 rounded-full" />
  </div>
)

const LedgerSkeleton = ({ rows }) => (
  <div className="min-w-0">
    <SkeletonText className="mb-2 text-lg" width="w-32" />
    <div className={listClass}>
      {times(rows, (index) => (
        <div className="flex items-baseline justify-between gap-4 px-4 py-3" key={index}>
          <div className="min-w-0 flex-1">
            <SkeletonText className="text-sm" width={widths[index % widths.length]} />
            <SkeletonText className="mt-0.5 text-2xs" width="w-3/5" />
          </div>
          <SkeletonText className="text-base" width="w-20" />
        </div>
      ))}
    </div>
  </div>
)

const barHeights = ['h-2/5', 'h-3/4', 'h-1/2', 'h-full', 'h-1/3', 'h-3/5']

const BarChartSkeleton = ({ children }) => (
  <Card>
    <SkeletonText className="text-lg" width="w-48" />
    <div className="mt-4 flex h-64 items-end gap-3 pb-8 pl-11 pr-1">
      {barHeights.map((height) => <Skeleton className={`min-w-0 flex-1 rounded-b-none rounded-t-sm ${height}`} key={height} />)}
    </div>
    {children}
  </Card>
)

const DashboardShape = ({ memberCount, categoryCount }) => (
  <div className="space-y-5">
    <div className="rounded-xl border border-line bg-surface px-4 py-5 sm:px-6">
      <SkeletonText className="text-sm" width="w-28" />
      <SkeletonText className="mt-1 text-3xl" width="w-44" />
    </div>
    <div className="grid gap-5 lg:grid-cols-2">
      <LedgerSkeleton rows={5} />
      <LedgerSkeleton rows={2} />
    </div>
    <div className="grid gap-5 lg:grid-cols-2">
      <Card>
        <SkeletonText className="text-lg" width="w-48" />
        {/* The donut: 84px outer and 56px inner radius, as the chart draws it. */}
        <div className="mt-4 grid h-56 place-items-center">
          <div className="relative h-[10.5rem] w-[10.5rem]">
            <Skeleton className="h-full w-full rounded-full" />
            <div className="absolute inset-7 rounded-full bg-surface" />
          </div>
        </div>
        <div className="divide-y divide-line">
          {times(categoryCount, (index) => (
            <div className="flex items-center gap-2.5 py-2" key={index}>
              <Skeleton className="h-2.5 w-2.5 shrink-0 rounded-sm" />
              <SkeletonText className="min-w-0 flex-1 text-sm" width={widths[index % widths.length]} />
              <SkeletonText className="text-sm" width="w-16" />
            </div>
          ))}
        </div>
      </Card>
    </div>
    <div className="grid gap-5 xl:grid-cols-2">
      <BarChartSkeleton>
        <div className="mt-4 divide-y divide-line border-t border-line">
          {times(memberCount, (index) => (
            <div className="grid grid-cols-2 gap-x-3 gap-y-1 py-3 sm:grid-cols-4" key={index}>
              <SkeletonText className="col-span-2 text-sm sm:col-span-4" width="w-32" />
              {times(4, (figure) => (
                <div key={figure}>
                  <SkeletonText className="text-2xs" width="w-12" />
                  <SkeletonText className="text-sm" width="w-20" />
                </div>
              ))}
            </div>
          ))}
        </div>
      </BarChartSkeleton>
      <BarChartSkeleton />
    </div>
  </div>
)

/** Stands in while the charts code loads. With no expenses yet, only the empty note is coming. */
export const DashboardSkeleton = ({ memberCount, categoryCount = 4, empty = false }) => (
  <SkeletonGroup label="Loading the trip hisab">
    {empty ? <Skeleton className="h-72" /> : <DashboardShape categoryCount={categoryCount} memberCount={rowCount(memberCount)} />}
  </SkeletonGroup>
)

const OverviewShape = ({ memberCount, hasBudget }) => (
  <div className="space-y-5">
    {hasBudget ? <BudgetSkeleton /> : null}
    <DashboardShape categoryCount={4} memberCount={rowCount(memberCount)} />
  </div>
)

const ExpensesShape = ({ canManage }) => (
  <div className="space-y-4">
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
      <SkeletonField className="w-full min-w-0 sm:flex-1" />
      <SkeletonField className="w-full sm:w-52" />
    </div>
    <div className={listClass}>
      {times(6, (index) => (
        <div className="flex items-start gap-3 px-4 py-3.5" key={index}>
          <Skeleton className="mt-0.5 h-10 w-10 shrink-0 rounded-full" />
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-3">
              <SkeletonText className="min-w-0 flex-1 text-base" width={widths[index % widths.length]} />
              <SkeletonText className="font-display text-lg" width="w-20" />
            </div>
            <SkeletonText className="mt-0.5 text-sm" width="w-3/5" />
            <div className={`mt-1 flex items-center justify-between gap-2 ${canManage ? 'min-h-9 sm:min-h-8' : ''}`}>
              <SkeletonText className="min-w-0 flex-1 text-xs" width="w-3/5" />
              {canManage ? <div className="flex gap-6 pr-1.5">{times(2, (action) => <Skeleton className="h-5 w-5 rounded-sm" key={action} />)}</div> : null}
            </div>
          </div>
        </div>
      ))}
    </div>
  </div>
)

const RouteShape = ({ canManage }) => (
  <div className="space-y-4">
    <div className="overflow-hidden rounded-xl bg-panel text-white">
      <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div className="min-w-0">
          <p className="flex items-center gap-2 font-display text-2xl font-semibold"><RouteIcon className="h-5 w-5 shrink-0 text-panel-ink/75" />Trip route</p>
          <p className="mt-1 text-sm text-panel-ink/85">A shared plan for every stop along the way.</p>
        </div>
        {canManage ? (
          <div className="flex flex-wrap gap-2">
            <Skeleton className="h-12 w-[10.5rem]" panel />
            <Skeleton className="h-12 w-[10.5rem]" panel />
          </div>
        ) : <Skeleton className="h-7 w-44 rounded-sm" panel />}
      </div>
      <div className="border-t border-white/10 px-4 py-4 sm:px-6">
        <div className="flex justify-between gap-3">
          <SkeletonText className="text-xs" panel width="w-28" />
          <SkeletonText className="text-xs" panel width="w-32" />
        </div>
        <Skeleton className="mt-2 h-1.5 rounded-full" panel />
      </div>
    </div>
    <div className="route-canvas-card">
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-3">
        <div className="w-full sm:w-auto">
          <p className="font-display text-lg font-semibold text-ink">Shared journey</p>
          <SkeletonText className="mt-1 text-xs leading-5" width="w-full sm:w-96" />
          <SkeletonText className="text-xs leading-5 sm:hidden" width="w-3/5" />
        </div>
        <div className="flex gap-1">{times(5, (index) => <Skeleton className="h-11 w-11" key={index} />)}</div>
      </div>
      <Skeleton className="route-canvas" />
      <div className="flex justify-between gap-3">
        <SkeletonText className="text-xs" width="w-48" />
        <SkeletonText className="text-xs" width="w-8" />
      </div>
      <div className="flex gap-3 overflow-hidden py-2">
        {times(4, (index) => (
          <div className="flex min-w-48 flex-1 gap-3" key={index}>
            <Skeleton className="h-10 w-10 shrink-0 rounded-full" />
            <div className="min-w-0 flex-1">
              <SkeletonText className="text-2xs" width="w-16" />
              <SkeletonText className="text-sm" width="w-24" />
              <SkeletonText className="text-2xs" width="w-14" />
              <SkeletonText className="text-2xs" width="w-28" />
            </div>
          </div>
        ))}
      </div>
    </div>
    <Card className="p-4 sm:p-6">
      <Heading title="Directions" />
      <div className="mt-5 space-y-6">
        {times(3, (index) => (
          <div className="flex gap-3" key={index}>
            <Skeleton className="h-10 w-10 shrink-0 rounded-full" />
            <div className="min-w-0 flex-1">
              <SkeletonText className="text-2xs" width="w-24" />
              <SkeletonText className="mt-1 text-base" width={widths[index % widths.length]} />
              <SkeletonText className="mt-2 text-xs" width="w-32" />
              {canManage ? <div className="mt-2 flex h-11 items-center gap-7 pl-3 sm:hidden">{times(2, (action) => <Skeleton className="h-5 w-5 rounded-sm" key={action} />)}</div> : null}
            </div>
          </div>
        ))}
      </div>
    </Card>
  </div>
)

/** Also stands in inside the Route tab, which loads its own record. */
export const TripRouteSkeleton = ({ canManage = false }) => (
  <SkeletonGroup label="Loading the shared trip route"><RouteShape canManage={canManage} /></SkeletonGroup>
)

const FieldSkeleton = ({ className = '' }) => (
  <div className={`space-y-1.5 ${className}`}>
    <SkeletonText className="text-sm" width="w-16" />
    <SkeletonField />
  </div>
)

const MemberLine = ({ index, children }) => (
  <div className="flex min-w-0 flex-1 items-center gap-3">
    <Skeleton className="h-9 w-9 shrink-0 rounded-full" />
    <div className="min-w-0 flex-1">
      <SkeletonText className="text-base" width={widths[index % widths.length]} />
      {children}
    </div>
  </div>
)

const FigurePair = ({ helperWidth = 'w-12' }) => (
  <div className="shrink-0">
    <SkeletonText align="end" className="font-display text-lg" width="w-20" />
    <SkeletonText align="end" className="text-2xs" width={helperWidth} />
  </div>
)

const SettlementsShape = ({ memberCount, canSettle }) => (
  <div className="space-y-5">
    <div>
      <Heading helper="The fewest payments that clear this trip." title="Settlement suggestions" />
      <div className="mt-4 space-y-3">
        {times(Math.max(1, Math.min(memberCount - 1, 2)), (index) => (
          <div className="rounded-xl border border-line bg-surface" key={index}>
            <div className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <Skeleton className="h-5 w-16 rounded-sm" />
                  <SkeletonText className="text-xs" width="w-40" />
                </div>
                <div className="mt-2 flex items-center gap-3">
                  <Skeleton className="h-9 w-9 shrink-0 rounded-full" />
                  <SkeletonText className="text-sm" width="w-20" />
                  <Skeleton className="h-9 w-9 shrink-0 rounded-full" />
                  <SkeletonText className="text-sm" width="w-20" />
                </div>
              </div>
              <SkeletonText className="text-2xl" width="w-28" />
            </div>
            <div className="flex gap-2 rounded-b-xl bg-inset/60 px-5 py-2.5">
              <Skeleton className="h-10 w-32" />
              <Skeleton className="h-10 w-28" />
            </div>
          </div>
        ))}
      </div>
    </div>
    <div className="grid gap-5 xl:grid-cols-[1.1fr,0.9fr]">
      <Card>
        <Heading helper="Who should receive and who should pay." title="Current balances" />
        <div className="-mx-4 mt-3 divide-y divide-line border-t border-line sm:-mx-5">
          {times(memberCount, (index) => (
            <div className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5" key={index}>
              <MemberLine index={index}><SkeletonText className="text-xs" width="w-4/5" /></MemberLine>
              <FigurePair />
            </div>
          ))}
        </div>
      </Card>
      <Card>
        <Heading helper="Mark a payment as done." title="Record settlement" />
        {canSettle === false ? <Skeleton className="mt-5 h-24" /> : (
          <div className="mt-4 space-y-3">
            <Skeleton className="mb-5 h-10 w-44" />
            <div className="grid gap-3 sm:grid-cols-2">{times(2, (index) => <FieldSkeleton key={index} />)}</div>
            <div className="grid gap-3 sm:grid-cols-3">{times(3, (index) => <FieldSkeleton key={index} />)}</div>
            <FieldSkeleton />
            <Skeleton className="h-12 w-40" />
          </div>
        )}
      </Card>
    </div>
    <div>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div><Heading helper="Every payment already recorded." title="Settlement history" /></div>
        <SkeletonField className="w-full sm:w-56" />
      </div>
      <div className="mt-4 space-y-3">
        {times(2, (index) => (
          <div className="rounded-xl border border-line bg-surface" key={index}>
            <div className="flex items-start justify-between gap-3 px-5 py-4">
              <SkeletonText className="min-w-0 flex-1 text-sm" width="w-3/5" />
              <FigurePair helperWidth="w-14" />
            </div>
            <div className={`flex items-center rounded-b-xl bg-inset/60 px-5 py-2.5 ${canSettle ? 'min-h-16' : ''}`}><SkeletonText className="min-w-0 flex-1 text-xs" width="w-2/5" /></div>
          </div>
        ))}
      </div>
    </div>
  </div>
)

const AdvancesShape = ({ memberCount }) => (
  <div className="space-y-4">
    <Card>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="flex items-center gap-2 font-display text-lg font-semibold text-ink">
            <WalletCards className="h-5 w-5 text-brand" />Advance contributions
          </p>
          <p className="mt-1 text-sm leading-5 text-ink-2">Money collected before expenses are settled. These payments are not trip expenses.</p>
        </div>
        <Skeleton className="h-12 w-full shrink-0 sm:w-36" />
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
        {['Total advance collected', 'Contributed', 'No advance yet'].map((label, index) => (
          <div className={`rounded-2xl border border-line bg-inset/60 px-3.5 py-3 ${index ? '' : 'col-span-2 sm:col-span-1'}`} key={label}>
            <p className="text-2xs font-semibold text-ink-2">{label}</p>
            <SkeletonText className="mt-1 text-xl" width={index ? 'w-8' : 'w-28'} />
          </div>
        ))}
      </div>
    </Card>
    <div className={listClass}>
      {times(memberCount, (index) => (
        <div className="flex items-start gap-3 px-4 py-3" key={index}>
          <MemberLine index={index}><SkeletonText className="mt-1 text-xs" width="w-28" /></MemberLine>
          <FigurePair helperWidth="w-24" />
        </div>
      ))}
    </div>
  </div>
)

const ActivityShape = () => (
  <div>
    {times(6, (index) => (
      <div className="relative flex gap-3 pb-3 sm:gap-4 sm:pb-4" key={index}>
        {index < 5 ? <div className="absolute bottom-0 left-[18px] top-11 w-px bg-line" /> : null}
        <Skeleton className="relative z-10 mt-1 h-9 w-9 shrink-0 rounded-full" />
        <div className="min-w-0 flex-1 rounded-2xl border border-line bg-surface px-4 py-3">
          <SkeletonText className="text-sm leading-relaxed" width={index % 2 ? 'w-3/5' : 'w-4/5'} />
          <SkeletonText className="mt-1.5 text-xs" width="w-20" />
        </div>
      </div>
    ))}
  </div>
)

const PermissionRows = ({ count, canManage }) => (
  <div className="mt-4 divide-y divide-line overflow-hidden rounded-xl border border-line">
    {times(count, (index) => (
      <div className="flex min-h-[4.25rem] items-center justify-between gap-3 px-4 py-3" key={index}>
        <MemberLine index={index}><SkeletonText className="text-xs" width="w-4/5" /></MemberLine>
        {canManage && index ? <Skeleton className="h-11 w-28 shrink-0" /> : null}
      </div>
    ))}
  </div>
)

const GroupShape = ({ memberCount, canManage }) => (
  <div className="grid gap-6 xl:grid-cols-2">
    <Card>
      <div className="flex items-center gap-2">
        <Skeleton className="h-9 w-9 shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="font-display text-lg font-semibold leading-tight text-ink">Group</p>
          <SkeletonText className="text-sm" width="w-20" />
        </div>
      </div>
      <div className="-mx-4 mt-4 divide-y divide-line border-t border-line sm:-mx-5">
        {times(memberCount, (index) => (
          <div className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5" key={index}>
            <div className="flex min-w-0 flex-1 items-start gap-3">
              <Skeleton className="h-9 w-9 shrink-0 rounded-full" />
              <div className="min-w-0 flex-1">
                <SkeletonText className="text-sm" width={widths[index % widths.length]} />
                <Skeleton className="mt-1.5 h-5 w-16 rounded-sm" />
                <SkeletonText className="mt-1.5 text-xs leading-5" width="w-full sm:w-4/5" />
                <SkeletonText className="text-xs leading-5 sm:hidden" width="w-20" />
              </div>
            </div>
            {canManage ? <Skeleton className="h-11 w-32 shrink-0" /> : null}
          </div>
        ))}
      </div>
    </Card>
    <Card>
      <Heading title="Settlement permissions" />
      <p className="mt-1 text-sm text-ink-2">Trip admins can record, edit and remove settlement records. Access granted here does not give other trip-admin permissions.</p>
      <PermissionRows canManage={canManage} count={memberCount} />
    </Card>
    <Card>
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0 flex-1">
          <Heading title="Receipt upload permissions" />
          <p className="mt-1 text-sm text-ink-2">When enabled, members of this trip can attach receipt images to expenses.</p>
          <p className="mt-1 text-xs text-ink-2">Guest accounts cannot upload receipts. Viewing is controlled separately below.</p>
        </div>
        <Skeleton className="h-8 w-14 shrink-0 rounded-full" />
      </div>
    </Card>
    <Card>
      <Heading title="Receipt viewing permissions" />
      <p className="mt-1 text-sm text-ink-2">Choose which members can open receipt images. This does not allow them to upload receipts.</p>
      <PermissionRows canManage={canManage} count={memberCount} />
    </Card>
  </div>
)

const tabs = {
  overview: { label: 'Loading the trip hisab', Shape: OverviewShape },
  expenses: { label: 'Loading kharcha', Shape: ExpensesShape },
  route: { label: 'Loading the shared trip route', Shape: RouteShape },
  settlements: { label: 'Loading settlements', Shape: SettlementsShape },
  advances: { label: 'Loading advance contributions', Shape: AdvancesShape },
  activity: { label: 'Loading trip activity', Shape: ActivityShape },
  settings: { label: 'Loading the group', Shape: GroupShape },
}

export const TripTabSkeleton = ({ tab = 'overview', memberCount, hasBudget = false, canManage = false, canSettle }) => {
  const { label, Shape } = tabs[tab] ?? tabs.overview
  return (
    <SkeletonGroup label={label}>
      <Shape canManage={canManage} canSettle={canSettle} hasBudget={hasBudget} memberCount={rowCount(memberCount)} />
    </SkeletonGroup>
  )
}
