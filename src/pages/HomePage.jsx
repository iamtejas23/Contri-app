import { Link2, Map, Plus, Search, Sparkles, Users } from 'lucide-react'
import { useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { useNavigate } from 'react-router-dom'

import { ErrorState } from '../components/ui/ErrorState'
import { useAuth } from '../context/useAuth'
import { useUserTrips } from '../hooks/useUserTrips'
import { DEFAULT_TRIP_FORM } from '../lib/constants'
import { buildActor, getDisplayName } from '../lib/utils'
import { createTrip } from '../services/trips'
import { Button } from '../components/ui/Button'
import { EmptyState } from '../components/ui/EmptyState'
import { fieldClassName } from '../components/ui/Input'
import { Skeleton, SkeletonGroup } from '../components/ui/Skeleton'
import { TripCard } from '../components/trips/TripCard'
import { TripFormModal } from '../components/trips/TripFormModal'

export const HomePage = () => {
  const navigate = useNavigate()
  const { user, profile } = useAuth()
  const { trips, loading, error, retry } = useUserTrips(user?.uid)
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
    <div className="space-y-7 sm:space-y-8">
      {/* Hero */}
      <section className="mesh-brand-panel overflow-hidden rounded-3xl text-white">
        <div className="px-5 pb-6 pt-6 sm:px-8 sm:pb-8 sm:pt-9">
          <p className="truncate text-xs font-semibold uppercase tracking-[0.16em] text-slate-300/80">
            Welcome back, {firstName}
          </p>
          <h1 className="mt-2 font-display text-[1.9rem] font-bold leading-[1.1] tracking-tight text-white sm:text-4xl">
            Trip khatam.<br className="hidden sm:block" />{' '}
            <span className="text-slate-300">Hisab bhi khatam.</span>
          </h1>
          <p className="mt-3 max-w-xl text-sm leading-relaxed text-slate-300/90">
            Log diesel, toll, food, and hotel as they happen. See who owes whom,
            pay with UPI, and send the hisab on WhatsApp.
          </p>
          <div className="mt-6 grid grid-cols-2 gap-2.5 sm:flex sm:flex-wrap sm:gap-3">
            <Button onClick={() => setShowCreateModal(true)} size="lg" type="button">
              <Plus aria-hidden="true" className="h-4 w-4" />
              Create trip
            </Button>
            <Button
              className="border border-white/20 bg-white/10 text-white hover:bg-white/15 hover:text-white"
              onClick={() => navigate('/join')}
              size="lg"
              type="button"
              variant="ghost"
            >
              <Link2 aria-hidden="true" className="h-4 w-4" />
              Join trip
            </Button>
          </div>
        </div>

        <dl className="grid grid-cols-3 divide-x divide-white/10 border-t border-white/10 bg-black/10">
          {[
            { label: 'Trips', value: loading ? '–' : stats.tripCount, icon: Map },
            { label: 'Travelers', value: loading ? '–' : stats.memberCount, icon: Users },
            { label: 'Settle in', value: '₹ + UPI', icon: Sparkles, small: true },
          ].map(({ label, value, icon: Icon, small }) => (
            <div key={label} className="flex min-w-0 items-center gap-2.5 px-3 py-3.5 sm:px-6 sm:py-4">
              <span className="hidden h-9 w-9 flex-shrink-0 place-items-center rounded-xl bg-white/10 min-[420px]:grid">
                <Icon aria-hidden="true" className="h-4 w-4 text-white/90" />
              </span>
              <div className="min-w-0">
                <dt className="truncate text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">{label}</dt>
                <dd className={`amount truncate font-display font-bold text-white ${small ? 'mt-0.5 text-sm' : 'text-xl sm:text-2xl'}`}>{value}</dd>
              </div>
            </div>
          ))}
        </dl>
      </section>

      {/* Trips */}
      <section aria-labelledby="home-trips-heading">
        <div className="mb-4 flex flex-col gap-3 sm:mb-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-dusk">Your trips</p>
            <h2 className="mt-1 font-display text-2xl font-bold tracking-tight text-ink" id="home-trips-heading">
              Open a hisab
            </h2>
          </div>
          <div className="flex w-full items-center gap-2 sm:w-auto">
            {trips.length > 0 && (
              <div className="relative min-w-0 flex-1 sm:flex-none">
                <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  aria-label="Search trips"
                  className={`${fieldClassName} h-10 pl-9 sm:w-56`}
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
            <Button className="flex-shrink-0" onClick={() => setShowCreateModal(true)} size="sm" type="button">
              <Plus aria-hidden="true" className="h-4 w-4" />
              New trip
            </Button>
          </div>
        </div>

        {error && !loading && trips.length === 0 ? (
          <ErrorState description={error} onRetry={retry} title="Trips did not load" />
        ) : loading ? (
          <SkeletonGroup className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" label="Loading your trips">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="rounded-3xl border border-slate-200 bg-white p-5">
                <div className="flex items-center gap-3">
                  <Skeleton className="h-12 w-12 rounded-2xl" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-4 w-2/3" />
                    <Skeleton className="h-3 w-1/3" />
                  </div>
                </div>
                <Skeleton className="mt-5 h-16 rounded-2xl" />
                <Skeleton className="mt-4 h-8 w-1/2" />
              </div>
            ))}
          </SkeletonGroup>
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
              <div className="mb-4 flex flex-col gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 sm:flex-row sm:items-center sm:justify-between" role="alert">
                <p>Some trip records may be missing. {error}</p>
                <Button onClick={retry} size="sm" type="button" variant="secondary">Retry</Button>
              </div>
            ) : null}
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {filtered.map((trip) => (
                <TripCard
                  key={trip.id}
                  currentUser={currentUserCard}
                  trip={trip}
                />
              ))}
            </div>
          </>
        )}
      </section>

      {showCreateModal ? (
        <TripFormModal
          initialValues={DEFAULT_TRIP_FORM}
          onClose={() => setShowCreateModal(false)}
          onSubmit={handleCreateTrip}
          open={showCreateModal}
          submitLabel="Create trip"
          title="Create a new trip"
        />
      ) : null}

    </div>
  )
}
