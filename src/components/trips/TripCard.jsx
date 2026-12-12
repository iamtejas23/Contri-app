import { CalendarDays, ChevronRight, MapPinned } from 'lucide-react'
import { memo } from 'react'
import { Link } from 'react-router-dom'

import { formatDate } from '../../lib/date'
import { Badge } from '../ui/Badge'
import { TripMembersIndicator } from './TripMembersIndicator'

const getTripStatus = (startDate, endDate) => {
  const today = new Date().toISOString().slice(0, 10)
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
      <div className="relative flex h-full flex-col overflow-hidden rounded-xl border border-line bg-surface transition-colors group-hover:border-line-strong group-active:bg-inset/40">
        <div className="flex items-start gap-3 p-4 pb-3">
          <div className="grid h-11 w-11 flex-shrink-0 place-items-center rounded-lg bg-inset">
            {trip.emoji === 'shivneri-fort' ? (
              <img alt="" className="h-9 w-9 object-contain" src="/shivneri-fort.png" />
            ) : (
              trip.emoji
                ? <span aria-hidden="true" className="text-2xl leading-none">{trip.emoji}</span>
                : <MapPinned aria-hidden="true" className="h-5 w-5 text-ink-3" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="truncate font-display text-lg font-semibold text-ink">
              <Link
                className="rounded-sm outline-none after:absolute after:inset-0 after:rounded-xl after:content-[''] focus-visible:after:ring-2 focus-visible:after:ring-brand"
                to={`/trips/${trip.id}`}
              >
                {trip.name}
              </Link>
            </h3>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {status ? <Badge dot={status.tone === 'green'} tone={status.tone}>{status.label}</Badge> : null}
              <Badge>{trip.currency === 'INR' ? '₹ INR' : trip.currency}</Badge>
              {trip.budget ? <Badge>Budget</Badge> : null}
            </div>
          </div>
          <ChevronRight aria-hidden="true" className="mt-2.5 h-5 w-5 flex-shrink-0 text-ink-3 group-hover:text-ink-2" />
        </div>

        <p className="line-clamp-2 px-4 pb-3 text-sm text-ink-2">
          {trip.description || 'Diesel, toll, food, hotel — one hisab for the whole group.'}
        </p>

        <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-3">
          <TripMembersIndicator members={members} maxVisible={3} size="compact" />
          <span className="money inline-flex items-center gap-1.5 text-xs text-ink-2">
            <CalendarDays aria-hidden="true" className="h-3.5 w-3.5" />
            {dateLabel}
          </span>
        </div>
      </div>
    </article>
  )
}

export const TripCard = memo(TripCardComponent)
