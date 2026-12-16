import { AlertTriangle, CloudOff, RefreshCw } from 'lucide-react'
import { Link } from 'react-router-dom'

import { useExpenseOutbox } from '../../hooks/useExpenseOutbox'
import { useOnlineStatus } from '../../hooks/useOnlineStatus'

const countLabel = (count) => `${count} ${count === 1 ? 'expense' : 'expenses'}`

/** One line at the top of every screen while something is offline, waiting or failed. */
export const SyncStatusBanner = () => {
  const entries = useExpenseOutbox()
  const online = useOnlineStatus()
  const failed = entries.filter((entry) => entry.status === 'failed')
  const waiting = entries.filter((entry) => entry.status === 'pending' || entry.status === 'syncing')
  if (online && !failed.length && !waiting.length) return null

  const target = failed[0] || waiting[0]
  const { Icon, ink, text } = failed.length
    ? { Icon: AlertTriangle, ink: 'text-debit', text: `${countLabel(failed.length)} could not sync and ${failed.length === 1 ? 'needs' : 'need'} your attention.` }
    : !online
      ? {
          Icon: CloudOff,
          ink: 'text-warn',
          text: waiting.length
            ? `You’re offline. ${countLabel(waiting.length)} saved on this device will sync later.`
            : 'You’re offline. Showing what was last saved on this device.',
        }
      : { Icon: RefreshCw, ink: 'text-brand', text: `${countLabel(waiting.length)} waiting to sync.` }

  return (
    <div className="mb-4 flex min-w-0 items-center gap-2.5 rounded-xl border border-line bg-surface px-4 py-2.5 text-sm text-ink" role="status">
      <Icon aria-hidden="true" className={`h-4 w-4 shrink-0 ${ink}`} />
      <p className="min-w-0 flex-1">{text}</p>
      {target ? (
        <Link className="-my-2.5 inline-flex min-h-11 shrink-0 items-center font-semibold text-brand" to={`/trips/${target.tripId}?tab=expenses`}>View</Link>
      ) : null}
    </div>
  )
}
