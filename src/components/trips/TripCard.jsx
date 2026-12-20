import { CalendarDays, ChevronRight, MapPinned } from 'lucide-react'
import { memo } from 'react'
import { Link } from 'react-router-dom'

import { formatDate, toDateStamp } from '../../lib/date'
import { Badge } from '../ui/Badge'
import { TripMembersIndicator } from './TripMembersIndicator'

const getTripStatus = (startDate, endDate) => {
  const today = toDateStamp()
  if (!startDate || !endDate) return null
  if (today < startDate) return { label: 'Upcoming', tone: 'teal' }
  if (today > endDate)   return { label: 'Ended',    tone: 'default' }
  return { label: 'Active', tone: 'green' }
}

const TripCardComponent = ({ trip, currentUser }) => {
  const status = getTripStatus(trip.startDate, trip.endDate)
  const members = (trip.members || []).map((member) => member.uid === currentUser?.uid
    ? {
        ...member,
        name: currentUser.name || member.name,
        photoURL: currentUser.photoURL || member.photoURL || '',
      }
    : member)

  const dateLabel = trip.startDate
    ? `${formatDate(trip.startDate, 'dd MMM')} – ${formatDate(trip.endDate, 'dd MMM yy')}`
    : 'Dates not set'

  return (
    <article className="group relative h-full">
      <div className="relative flex h-full flex-col overflow-hidden rounded-2xl border border-line bg-surface px-3.5 transition-colors group-hover:border-line-strong group-active:bg-inset/40">
        <div className="flex items-center gap-3.5 pb-3 pt-3.5">
          <div className="grid h-[4.75rem] w-[4.75rem] flex-shrink-0 place-items-center overflow-hidden rounded-xl bg-inset">
            {trip.emoji === 'shivneri-fort' ? (
              <img alt="" className="h-full w-full object-cover" decoding="async" height="288" loading="lazy" src="/images/fort-cover.webp" width="288" />
            ) : (
              trip.emoji
                ? <span aria-hidden="true" className="text-4xl leading-none">{trip.emoji}</span>
                : <MapPinned aria-hidden="true" className="h-7 w-7 text-ink-3" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <h3 className="truncate text-lg font-bold tracking-[-0.01em] text-ink">
                  <Link
                    className="rounded-sm outline-none after:absolute after:inset-0 after:rounded-2xl after:content-[''] focus-visible:after:ring-2 focus-visible:after:ring-brand"
                    to={`/trips/${trip.id}`}
                  >
                    {trip.name}
                  </Link>
                </h3>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {status ? <Badge dot={status.tone === 'green'} tone={status.tone}>{status.label}</Badge> : null}
                  <Badge tone="green">{trip.currency === 'INR' ? '₹ INR' : trip.currency}</Badge>
                  {trip.budget ? <Badge>Budget</Badge> : null}
                </div>
              </div>
              <span aria-hidden="true" className="grid h-7 w-7 flex-shrink-0 place-items-center rounded-full bg-inset text-ink">
                <ChevronRight className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-1.5 truncate text-xs text-ink-2">
              {trip.description || 'Diesel, toll, food, hotel — one hisab for the whole group.'}
            </p>
          </div>
        </div>

        <div className="mt-auto flex flex-wrap items-center justify-between gap-x-2 border-t border-line py-2">
          <TripMembersIndicator members={members} maxVisible={3} size="compact" />
          <span className="money inline-flex items-center gap-1.5 text-xs text-ink-2">
            <CalendarDays aria-hidden="true" className="h-4 w-4" />
            {dateLabel}
          </span>
        </div>
      </div>
    </article>
  )
}

export const TripCard = memo(TripCardComponent)
