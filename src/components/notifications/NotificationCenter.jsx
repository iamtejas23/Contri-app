import { Bell, Check, CircleAlert, ExternalLink, LoaderCircle, Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'
import toast from 'react-hot-toast'
import { useNavigate } from 'react-router-dom'

import { useNotifications } from '../../hooks/useNotifications'
import { formatCurrency } from '../../lib/currency'
import { timeAgo } from '../../lib/date'
import {
  clearAllNotifications,
  clearNotificationsForTrip,
  getNotificationTrips,
  markNotificationRead,
} from '../../services/notifications'
import { getConfirmedNotificationClearAction } from '../../services/notificationClearing.js'
import { Button } from '../ui/Button'
import { EmptyState } from '../ui/EmptyState'
import { Modal } from '../ui/Modal'
import { SkeletonGroup, SkeletonRow } from '../ui/Skeleton'
import { MemberAvatar } from '../ui/MemberAvatar'

export const NotificationCenter = ({ uid, currentUserPhotoURL }) => {
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [pendingId, setPendingId] = useState('')
  const [clearDialog, setClearDialog] = useState(null)
  const [tripOptions, setTripOptions] = useState([])
  const [loadingTrips, setLoadingTrips] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const deletePendingRef = useRef(false)
  const tripLoadPendingRef = useRef(false)
  const { notifications, unreadCount, loading, error, retry, dismissNotifications } = useNotifications(uid)

  const openTripPicker = async () => {
    if (tripLoadPendingRef.current || deletePendingRef.current) return
    tripLoadPendingRef.current = true
    setClearDialog({ kind: 'trip-picker' })
    setLoadingTrips(true)
    try {
      setTripOptions(await getNotificationTrips({ uid }))
    } catch {
      toast.error('Could not load trips from your notifications. Check your connection and try again.')
      setClearDialog(null)
    } finally {
      tripLoadPendingRef.current = false
      setLoadingTrips(false)
    }
  }

  const confirmClear = async () => {
    if (deletePendingRef.current || !uid) return
    const action = getConfirmedNotificationClearAction(clearDialog)
    if (!action) return
    deletePendingRef.current = true
    setDeleting(true)
    try {
      const result = action.type === 'all'
        ? await clearAllNotifications({ uid })
        : await clearNotificationsForTrip({ uid, tripId: action.tripId })
      dismissNotifications(result)
      toast.success(result.deletedCount
        ? `Removed ${result.deletedCount} notification${result.deletedCount === 1 ? '' : 's'}.`
        : 'There were no notifications to remove.')
      setClearDialog(null)
    } catch {
      toast.error('Could not remove notifications. Check your connection and try again.')
    } finally {
      deletePendingRef.current = false
      setDeleting(false)
    }
  }

  const openTrip = async (notification) => {
    if (pendingId) return
    setPendingId(notification.id)
    try {
      if (!notification.read) {
        await markNotificationRead({ uid, notificationId: notification.id })
      }
      setOpen(false)
      navigate(`/trips/${notification.tripId}?tab=expenses`)
    } catch {
      toast.error('Could not update this notification. Check your connection and try again.')
    } finally {
      setPendingId('')
    }
  }

  return (
    <>
      <button
        aria-expanded={open}
        aria-label={unreadCount ? `Notifications, ${unreadCount} unread` : 'Notifications'}
        className="relative flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full text-ink-2 transition-colors hover:bg-inset hover:text-ink"
        onClick={() => setOpen(true)}
        type="button"
      >
        <Bell aria-hidden="true" className="h-5 w-5" />
        {unreadCount > 0 ? (
          <span aria-hidden="true" className="absolute -right-1 -top-1 min-w-5 rounded-full bg-debit px-1.5 py-0.5 text-center text-2xs font-bold leading-4 text-surface ring-2 ring-surface">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        ) : null}
      </button>

      <Modal
        description={unreadCount ? `${unreadCount} unread` : 'Your trip updates will appear here.'}
        onClose={() => setOpen(false)}
        open={open}
        title="Notifications"
      >
        {!loading && notifications.length ? (
          <div className="mb-4 flex flex-wrap justify-end gap-2">
            <Button
              disabled={deleting || Boolean(pendingId)}
              onClick={() => setClearDialog({ kind: 'all-confirm' })}
              size="sm"
              type="button"
              variant="danger-ghost"
            >
              <Trash2 aria-hidden="true" className="h-4 w-4" />
              Clear all
            </Button>
            <Button
              disabled={deleting || Boolean(pendingId) || loadingTrips}
              onClick={openTripPicker}
              size="sm"
              type="button"
              variant="secondary"
            >
              Clear by trip
            </Button>
          </div>
        ) : null}

        {error ? (
          <div className="mb-4 flex items-center gap-3 rounded-xl border border-debit/30 bg-debit-tint p-3 text-sm text-debit" role="alert">
            <CircleAlert aria-hidden="true" className="h-5 w-5 flex-shrink-0" />
            <span className="min-w-0 flex-1">{error}</span>
            <Button onClick={retry} size="sm" type="button" variant="secondary">Retry</Button>
          </div>
        ) : null}

        {loading ? (
          <SkeletonGroup className="overflow-hidden rounded-xl border border-line" label="Loading notifications">
            {[0, 1, 2].map((item) => <SkeletonRow key={item} />)}
          </SkeletonGroup>
        ) : notifications.length ? (
          <ul className="content-in divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
            {notifications.map((notification) => {
              const isOwnNotification = notification.actorUid === uid
              const amount = formatCurrency(notification.amount, notification.currency)
              return (
              <li
                className={`relative flex min-h-20 w-full min-w-0 items-start gap-3 px-4 py-3.5 text-left transition-colors hover:bg-inset/60 ${notification.read ? '' : 'bg-brand-tint/50'}`}
                key={notification.id}
              >
                <span className="relative mt-1 flex-shrink-0">
                  <MemberAvatar
                    label={`${notification.actorName || 'Trip member'} avatar`}
                    member={{ uid: notification.actorUid, name: notification.actorName || 'Trip member', photoURL: notification.actorPhotoURL || (notification.actorUid === uid ? currentUserPhotoURL : '') }}
                    name={notification.actorName || 'Trip member'}
                    size="sm"
                    src={notification.actorPhotoURL || (notification.actorUid === uid ? currentUserPhotoURL : '')}
                    uid={notification.actorUid}
                  />
                  <span className={`absolute -bottom-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full ring-2 ring-canvas ${notification.read ? 'bg-line-strong text-ink-2' : 'bg-brand text-on-brand'}`}>
                    {notification.read ? <Check aria-hidden="true" className="h-2.5 w-2.5" /> : <Bell aria-hidden="true" className="h-2.5 w-2.5" />}
                  </span>
                </span>
                <button
                  className="min-w-0 flex-1 text-left outline-none after:absolute after:inset-0 after:content-[''] focus-visible:after:ring-2 focus-visible:after:ring-brand disabled:opacity-60"
                  disabled={pendingId === notification.id}
                  onClick={() => openTrip(notification)}
                  type="button"
                >
                  <span className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                    <span className="font-semibold text-ink">
                      {isOwnNotification ? `You added ${amount} for ${notification.expenseTitle}` : `${notification.actorName} added an expense`}
                    </span>
                    <span className="whitespace-nowrap text-xs text-ink-2">{timeAgo(notification.createdAt)}</span>
                  </span>
                  <span className="mt-1 block break-words text-sm text-ink-2">
                    {isOwnNotification ? `in ${notification.tripName}` : `${notification.expenseTitle} · ${amount} in ${notification.tripName}`}
                  </span>
                </button>
                <ExternalLink aria-hidden="true" className="mt-1 h-4 w-4 flex-shrink-0 text-ink-3" />
              </li>
              )
            })}
          </ul>
        ) : error ? null : (
          <EmptyState compact description="New expenses added by your trip members will show up here." icon={Bell} title="You’re all caught up" />
        )}
      </Modal>

      <Modal
        description={clearDialog?.kind === 'trip-picker'
          ? 'Only notifications with a saved trip ID are listed.'
          : 'This permanently removes the selected notifications from your account.'}
        onClose={() => { if (!deleting) setClearDialog(null) }}
        open={Boolean(clearDialog)}
        title={clearDialog?.kind === 'trip-picker' ? 'Clear by trip' : 'Confirm deletion'}
      >
        {clearDialog?.kind === 'trip-picker' ? (
          loadingTrips ? (
            <div className="flex items-center justify-center gap-2 py-8 text-sm text-ink-2" role="status">
              <LoaderCircle aria-hidden="true" className="h-5 w-5 animate-spin" />
              Loading trips…
            </div>
          ) : tripOptions.length ? (
            <div className="space-y-2">
              {tripOptions.map((tripOption) => (
                <button
                  className="flex min-h-14 w-full items-center justify-between gap-3 rounded-xl border border-line px-4 py-3 text-left transition hover:border-brand/40 hover:bg-brand-tint/60"
                  key={tripOption.tripId}
                  onClick={() => setClearDialog({ kind: 'trip-confirm', trip: tripOption })}
                  type="button"
                >
                  <span className="min-w-0">
                    <span className="block break-words font-semibold text-ink">{tripOption.tripName}</span>
                    <span className="mt-0.5 block text-xs text-ink-2">{tripOption.count} notification{tripOption.count === 1 ? '' : 's'}</span>
                  </span>
                  <Trash2 aria-hidden="true" className="h-4 w-4 flex-shrink-0 text-ink-2" />
                </button>
              ))}
              <p className="pt-2 text-xs leading-5 text-ink-2">
                Older notifications without a trip ID are left untouched by this action.
              </p>
            </div>
          ) : (
            <EmptyState
              description="Notifications without a saved trip ID are kept safe and cannot be grouped by trip."
              title="No trips to clear"
            />
          )
        ) : clearDialog?.kind === 'all-confirm' ? (
          <div className="space-y-5">
            <p className="text-sm leading-6 text-ink-2">
              All notifications in your account will be removed. Trips, expenses, settlements, members, and other users’ notifications will not be affected.
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <Button disabled={deleting} onClick={() => setClearDialog(null)} type="button" variant="secondary">Cancel</Button>
              <Button loading={deleting} onClick={confirmClear} type="button" variant="danger">
                Delete all notifications
              </Button>
            </div>
          </div>
        ) : clearDialog?.kind === 'trip-confirm' ? (
          <div className="space-y-5">
            <p className="break-words text-sm leading-6 text-ink-2">
              Remove {clearDialog.trip.count} notification{clearDialog.trip.count === 1 ? '' : 's'} for <strong className="text-ink">{clearDialog.trip.tripName}</strong>? Notifications without this exact trip ID and all other account data will remain untouched.
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <Button disabled={deleting} onClick={() => setClearDialog({ kind: 'trip-picker' })} type="button" variant="secondary">Back</Button>
              <Button loading={deleting} onClick={confirmClear} type="button" variant="danger">
                Delete trip notifications
              </Button>
            </div>
          </div>
        ) : null}
      </Modal>
    </>
  )
}
