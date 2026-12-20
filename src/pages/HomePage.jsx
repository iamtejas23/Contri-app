import { Link2, Map, Plus, Search, Users } from 'lucide-react'
import { useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { useNavigate } from 'react-router-dom'

import { ErrorState } from '../components/ui/ErrorState'
import { useAuth } from '../context/useAuth'
import { useOnlineStatus } from '../hooks/useOnlineStatus'
import { useUserTrips } from '../hooks/useUserTrips'
import { DEFAULT_TRIP_FORM } from '../lib/constants'
import { buildActor, getDisplayName } from '../lib/utils'
import { createTrip } from '../services/trips'
import { Button } from '../components/ui/Button'
import { Presence } from '../components/ui/presence'
import { staggerStyle } from '../components/ui/listMotion'
import { EmptyState } from '../components/ui/EmptyState'
import { SkeletonField, SkeletonText } from '../components/ui/Skeleton'
import { TripCardsSkeleton } from '../components/skeletons/TripCardSkeleton'
import { TripCard } from '../components/trips/TripCard'
import { TripFormModal } from '../components/trips/TripFormModal'

/** Faint contour lines behind the greeting, like a trail map. */
const TrailLines = () => (
  <svg aria-hidden="true" className="pointer-events-none absolute -right-4 -top-5 h-28 w-56 text-brand opacity-25" fill="none" stroke="currentColor" strokeDasharray="1.5 3" viewBox="0 0 224 112">
    <path d="M224 14c-22-10-40 6-58 2s-30-10-44 0-4 26-22 32-40 2-54 14-24 22-40 20" />
    <path d="M224 30c-18-8-34 6-52 4s-28-8-38 2 0 22-18 30-36 4-48 14-18 20-34 20" />
    <path d="M224 46c-16-6-30 6-46 5s-24-6-32 3 2 18-14 26-32 6-42 14-14 14-22 14" />
    <path d="M224 62c-14-5-26 5-40 4s-20-3-26 4 0 14-12 21-24 6-32 13" />
    <path d="M224 78c-12-4-22 4-34 4s-15 0-20 5-2 10-12 15" />
  </svg>
)

export const HomePage = () => {
  const navigate = useNavigate()
  const { user, profile } = useAuth()
  const { trips, loading, error, retry } = useUserTrips(user?.uid)
  const online = useOnlineStatus()
  // Trips arrive from two lists. Whatever is here already is shown, never covered.
  const waiting = loading && trips.length === 0
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [search, setSearch] = useState('')

  const stats = useMemo(() => ({
    tripCount: trips.length,
    memberCount: trips.reduce((sum, t) => sum + (t.members?.length || 0), 0),
  }), [trips])

  const filtered = useMemo(() => {
    if (!search.trim()) return trips
    const q = search.toLowerCase()
    return trips.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        (t.description || '').toLowerCase().includes(q),
    )
  }, [trips, search])

  const actor = buildActor(user, profile)
  const currentUserCard = useMemo(() => ({
    uid: user?.uid,
    name: profile?.name || user?.displayName,
    photoURL: profile?.photoURL || user?.photoURL,
  }), [profile?.name, profile?.photoURL, user?.displayName, user?.photoURL, user?.uid])

  const handleCreateTrip = async (values) => {
    const tripId = await createTrip({ values, actor })
    toast.success('Trip created.')
    navigate(`/trips/${tripId}`)
  }

  const firstName = getDisplayName(profile || user).split(' ')[0]

  return (
    <div className="space-y-6 sm:space-y-8">
      <div className="space-y-4">
        <div className="relative -mt-2 sm:mt-0">
          <TrailLines />
          <h1 className="relative min-w-0 text-2xl font-bold tracking-[-0.02em] text-ink">
            <span className="block text-lg font-normal tracking-normal text-ink-2">Welcome back,</span>
            <span className="flex min-w-0 items-center gap-2">
              <span className="truncate">{firstName}</span>
              <span aria-hidden="true">👋</span>
            </span>
          </h1>
        </div>

        {/* Brand block: the one illustrated surface on Home. */}
        <section className="trip-hero text-white">
          <div className="trip-hero__scene px-[1.125rem] pb-[8.75rem] pt-5 sm:px-8 sm:pb-12 sm:pt-8">
            <img alt="" className="trip-hero__art" decoding="async" fetchPriority="high" height="730" src="/images/trip-hero.webp" width="777" />
            <h2 className="relative w-fit text-[1.625rem] font-bold leading-[1.15] tracking-[-0.02em] text-white sm:text-3xl">
              Trip khatam.<br />
              <span className="text-[#F7991F]">Hisab bhi khatam.</span>
              <svg aria-hidden="true" className="absolute -right-4 top-1 h-6 w-7" fill="none" stroke="#F7991F" strokeLinecap="round" strokeWidth="3" viewBox="0 0 28 24">
                <path d="M4 3 5 12M17 5l-5 8M25 14l-7 4" />
              </svg>
            </h2>
            <p className="mt-2.5 max-w-[18.5rem] text-[0.8125rem] leading-[1.4] text-white/90 sm:max-w-sm sm:text-base sm:leading-relaxed">
              Log diesel, toll, food, and hotel as they happen. See who owes whom,
              pay with UPI, and send the hisab on WhatsApp.
            </p>
          </div>
          <div className="relative -mt-4 grid grid-cols-2 gap-2 px-3.5 pb-3.5 sm:flex sm:flex-wrap sm:gap-3 sm:px-8">
            <Button onClick={() => setShowCreateModal(true)} type="button" variant="white">
              <Plus aria-hidden="true" />
              Create trip
            </Button>
            <Button
              className="border border-white/25 bg-[#1B1F26] text-white hover:bg-[#262B33] active:bg-[#30353E]"
              onClick={() => navigate('/join')}
              type="button"
              variant="plain"
            >
              <Link2 aria-hidden="true" />
              Join trip
            </Button>
          </div>
          {loading ? (
            <SkeletonText className="px-5 pb-4 text-sm sm:px-8 sm:pb-6" panel width="w-36" />
          ) : !online && !trips.length ? null : (
            <p className="flex items-center gap-2 px-5 pb-4 text-sm text-panel-ink/75 sm:px-8 sm:pb-6">
              <Users aria-hidden="true" className="h-4 w-4 flex-none" />
              <span>
                <span className="money font-semibold text-white">{stats.tripCount}</span> {stats.tripCount === 1 ? 'trip' : 'trips'}
                <span aria-hidden="true" className="px-1.5">•</span>
                <span className="money font-semibold text-white">{stats.memberCount}</span> {stats.memberCount === 1 ? 'traveler' : 'travelers'}
              </span>
            </p>
          )}
        </section>
      </div>

      {/* Trips */}
      <section aria-labelledby="home-trips-heading">
        <div className="mb-3.5 flex flex-col gap-3 sm:mb-5 sm:flex-row sm:items-end sm:justify-between">
          <h2 className="text-xl font-bold tracking-[-0.02em] text-ink" id="home-trips-heading">
            Open a hisab
          </h2>
          <div className="flex w-full items-center gap-2 sm:w-auto">
            {waiting ? <SkeletonField className="min-w-0 flex-1 sm:w-56 sm:flex-none" /> : null}
            {trips.length > 0 && (
              <div className="relative min-w-0 flex-1 sm:flex-none">
                <Search aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 h-[1.125rem] w-[1.125rem] -translate-y-1/2 text-ink-2" />
                <input
                  aria-label="Search trips"
                  className="h-12 w-full min-w-0 rounded-xl border border-line bg-surface pl-11 pr-3 text-base text-ink outline-none transition-[border-color,box-shadow] placeholder:text-ink-3 focus:border-brand focus:ring-2 focus:ring-brand/25 sm:w-64"
                  enterKeyHint="search"
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search trips…"
                  type="search"
                  value={search}
                />
              </div>
            )}
            <Button className="hidden sm:inline-flex" onClick={() => navigate('/join')} type="button" variant="secondary">
              <Link2 aria-hidden="true" className="h-4 w-4" />
              Join trip
            </Button>
            <Button className="flex-shrink-0" onClick={() => setShowCreateModal(true)} type="button">
              <Plus aria-hidden="true" />
              New trip
            </Button>
          </div>
        </div>

        {waiting ? (
          <TripCardsSkeleton />
        ) : trips.length === 0 && !online ? (
          <ErrorState
            description="No trips are saved on this device yet. Connect to the internet and your trips will show up here."
            onRetry={retry}
            title="You’re offline"
            variant="offline"
          />
        ) : trips.length === 0 && error ? (
          <ErrorState description={error} onRetry={retry} title="Trips did not load" />
        ) : trips.length === 0 ? (
          <EmptyState
            actionLabel="Create your first trip"
            description="Start a trip, add the group, and log the first bill before the WhatsApp math begins. Got an invite link or code instead?"
            icon={Map}
            onAction={() => setShowCreateModal(true)}
            onSecondaryAction={() => navigate('/join')}
            secondaryActionLabel="Join with a code"
            title="No trips yet"
          />
        ) : filtered.length === 0 ? (
          <EmptyState
            actionLabel="Clear search"
            compact
            description={`No trips match “${search.trim()}”. Try another name or word from the description.`}
            icon={Search}
            onAction={() => setSearch('')}
            title="No matching trips"
          />
        ) : (
          <>
            {error ? (
              <div className="mb-4 flex flex-col gap-3 rounded-xl border border-warn/30 bg-warn-tint p-4 text-sm text-warn sm:flex-row sm:items-center sm:justify-between" role="alert">
                <p>Some trip records may be missing. {error}</p>
                <Button onClick={retry} size="sm" type="button" variant="secondary">Retry</Button>
              </div>
            ) : null}
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {filtered.map((trip, index) => (
                <div className="list-row min-w-0" key={trip.id} style={staggerStyle(index)}>
                  <TripCard
                    currentUser={currentUserCard}
                    trip={trip}
                  />
                </div>
              ))}
            </div>
          </>
        )}
      </section>

      <Presence when={showCreateModal}>
        <TripFormModal
          initialValues={DEFAULT_TRIP_FORM}
          onClose={() => setShowCreateModal(false)}
          onSubmit={handleCreateTrip}
          open={showCreateModal}
          submitLabel="Create trip"
          title="Create a new trip"
        />
      </Presence>

    </div>
  )
}
