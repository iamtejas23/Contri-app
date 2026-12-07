import { ArrowRight, CalendarDays } from 'lucide-react'
import { memo } from 'react'
import { Link } from 'react-router-dom'

import { formatDate } from '../../lib/date'
import { Badge } from '../ui/Badge'
import { TripMembersIndicator } from './TripMembersIndicator'

const getTripStatus = (startDate, endDate) => {
  const today = new Date().toISOString().slice(0, 10)
  if (!startDate || !endDate) return null
  if (today < startDate) return { label: 'Upcoming', tone: 'blue' }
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
      <div className="relative flex h-full flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-card transition duration-200 group-hover:-translate-y-0.5 group-hover:border-slate-300 group-hover:shadow-elevated group-active:scale-[0.99] motion-reduce:transform-none">
        <div className="flex items-start gap-3.5 p-5 pb-4">
          <div className="grid h-12 w-12 flex-shrink-0 place-items-center rounded-2xl border border-slate-200 bg-slate-50">
            {trip.emoji === 'shivneri-fort' ? (
              <img alt="" className="h-9 w-9 object-contain" src="/shivneri-fort.png" />
            ) : (
              <span aria-hidden="true" className="text-2xl leading-none">{trip.emoji || '🏝️'}</span>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="truncate font-display text-lg font-semibold leading-tight tracking-tight text-ink">
              <Link
                className="rounded-sm outline-none after:absolute after:inset-0 after:rounded-3xl after:content-[''] focus-visible:after:ring-2 focus-visible:after:ring-teal"
                to={`/trips/${trip.id}`}
              >
                {trip.name}
              </Link>
            </h3>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {status ? <Badge dot={status.tone === 'green'} tone={status.tone}>{status.label}</Badge> : null}
              <Badge>{trip.currency === 'INR' ? '₹ INR' : trip.currency}</Badge>
              {trip.budget ? <Badge tone="violet">Budget</Badge> : null}
            </div>
          </div>
          <ArrowRight aria-hidden="true" className="mt-1 h-4 w-4 flex-shrink-0 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-teal" />
        </div>

        <p className="line-clamp-2 px-5 pb-4 text-sm leading-relaxed text-dusk">
          {trip.description || 'Diesel, toll, food, hotel — one hisab for the whole group.'}
        </p>

        <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-5 py-3.5">
          <TripMembersIndicator className="bg-slate-100" members={members} maxVisible={3} size="compact" />
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-dusk">
            <CalendarDays aria-hidden="true" className="h-3.5 w-3.5" />
            {dateLabel}
          </span>
        </div>
      </div>
    </article>
  )
}

export const TripCard = memo(TripCardComponent)
