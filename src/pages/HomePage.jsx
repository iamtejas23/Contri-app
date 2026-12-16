import { Link2, Map, Plus, Search } from 'lucide-react'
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
import { fieldClassName } from '../components/ui/Input'
import { SkeletonField, SkeletonText } from '../components/ui/Skeleton'
import { TripCardsSkeleton } from '../components/skeletons/TripCardSkeleton'
import { TripCard } from '../components/trips/TripCard'
import { TripFormModal } from '../components/trips/TripFormModal'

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
    <div className="space-y-8">
      <div className="space-y-3">
      <h1 className="truncate font-display text-xl font-semibold text-ink">Welcome back, {firstName}</h1>

      {/* Brand block: the one place the petrol panel appears on Home. */}
      <section className="overflow-hidden rounded-xl bg-panel text-white">
        <div className="px-5 py-6 sm:px-8 sm:py-8">
          <h2 className="font-display text-2xl font-semibold tracking-[-0.02em] text-white sm:text-3xl">
            Trip khatam.<br />
            <span className="text-panel-ink/75">Hisab bhi khatam.</span>
          </h2>
          <p className="mt-3 max-w-xl text-[0.9375rem] leading-relaxed text-panel-ink/85">
            Log diesel, toll, food, and hotel as they happen. See who owes whom,
            pay with UPI, and send the hisab on WhatsApp.
          </p>
          <div className="mt-6 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:gap-3">
            <Button onClick={() => setShowCreateModal(true)} size="lg" type="button" variant="white">
              <Plus aria-hidden="true" className="h-4 w-4" />
              Create trip
            </Button>
            <Button
              className="border border-white/40 text-white hover:bg-white/10 hover:text-white active:bg-white/15"
              onClick={() => navigate('/join')}
              size="lg"
              type="button"
              variant="ghost"
            >
              <Link2 aria-hidden="true" className="h-4 w-4" />
              Join trip
            </Button>
          </div>
          {loading ? (
            <SkeletonText className="mt-5 text-sm" panel width="w-36" />
          ) : !online && !trips.length ? null : (
            <p className="mt-5 text-sm text-panel-ink/75">
              <span className="money font-semibold text-white">{stats.tripCount}</span> {stats.tripCount === 1 ? 'trip' : 'trips'}
              <span aria-hidden="true"> · </span>
              <span className="money font-semibold text-white">{stats.memberCount}</span> {stats.memberCount === 1 ? 'traveler' : 'travelers'}
            </p>
          )}
        </div>
      </section>
      </div>

      {/* Trips */}
      <section aria-labelledby="home-trips-heading">
        <div className="mb-4 flex flex-col gap-3 sm:mb-5 sm:flex-row sm:items-end sm:justify-between">
          <h2 className="font-display text-xl font-semibold text-ink" id="home-trips-heading">
            Open a hisab
          </h2>
          <div className="flex w-full items-center gap-2 sm:w-auto">
            {waiting ? <SkeletonField className="min-w-0 flex-1 sm:w-56 sm:flex-none" /> : null}
            {trips.length > 0 && (
              <div className="relative min-w-0 flex-1 sm:flex-none">
                <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3" />
                <input
                  aria-label="Search trips"
                  className={`${fieldClassName} min-h-11 py-2 pl-9 sm:w-56`}
                  enterKeyHint="search"
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search trips…"
                  type="search"
                  value={search}
                />
              </div>
            )}
            <Button className="hidden sm:inline-flex" onClick={() => navigate('/join')} size="sm" type="button" variant="secondary">
              <Link2 aria-hidden="true" className="h-4 w-4" />
              Join trip
            </Button>
            <Button className="h-11 flex-shrink-0" onClick={() => setShowCreateModal(true)} size="sm" type="button">
              <Plus aria-hidden="true" className="h-4 w-4" />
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
