import { ArrowUpRight, CircleCheck, CloudOff, Download, FlaskConical, RefreshCw } from 'lucide-react'

import { useAppVersion } from '../../hooks/useAppVersion'
import { RELEASES_PAGE_URL } from '../../lib/appVersion'
import { openExternalLink } from '../../lib/creatorLink'
import { formatDate } from '../../lib/date'
import { Card } from '../ui/Card'
import { SkeletonText } from '../ui/Skeleton'

const errorText = {
  offline: 'You’re offline.',
  'rate-limited': 'GitHub is busy right now.',
  timeout: 'GitHub took too long to answer.',
  network: 'Couldn’t reach GitHub.',
  http: 'Couldn’t check GitHub.',
  invalid: 'Couldn’t read the latest release.',
}

const statusView = {
  'up-to-date': { icon: CircleCheck, tone: 'bg-credit-tint text-credit', label: 'You’re up to date' },
  'update-available': { icon: Download, tone: 'bg-warn-tint text-warn', label: 'Update available' },
  ahead: { icon: FlaskConical, tone: 'bg-brand-tint text-brand', label: 'Newer than the latest release' },
}

export const AppVersionCard = () => {
  const { installed, isNative, release, loading, error, status, refresh } = useAppVersion()
  const view = statusView[status]
  const releaseUrl = release?.url || RELEASES_PAGE_URL

  return (
    <Card className="p-4 sm:p-5">
      <div className="flex min-w-0 items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-2xs font-semibold text-ink-2">Installed</p>
          <p className="mt-1 font-display text-xl font-semibold text-ink">
            {isNative ? (installed ? `v${installed.version}` : '…') : 'Web app'}
          </p>
          {isNative && installed?.build ? <p className="receipt-mono mt-0.5 text-ink-2">BUILD {installed.build}</p> : null}
          {!isNative ? <p className="mt-0.5 text-xs text-ink-2">The web app always runs the latest deployed version.</p> : null}
        </div>
        <div className="flex-none whitespace-nowrap text-right">
          <p className="text-2xs font-semibold text-ink-2">Latest release</p>
          {loading && !release ? (
            <>
              <SkeletonText align="end" className="mt-1 font-display text-xl" width="w-20" />
              <SkeletonText align="end" className="mt-0.5 text-xs" width="w-24" />
            </>
          ) : (
            <p className="mt-1 font-display text-xl font-semibold text-ink">{release ? `v${release.version}` : '—'}</p>
          )}
          {release?.publishedAt ? <p className="mt-0.5 text-xs text-ink-2">{formatDate(release.publishedAt, 'dd MMM yyyy')}</p> : null}
        </div>
      </div>

      <div aria-live="polite" className="mt-4 flex min-w-0 flex-wrap items-center gap-2">
        {isNative && view ? (
          <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${view.tone}`}>
            <view.icon aria-hidden="true" className="h-3.5 w-3.5" />
            {view.label}
          </span>
        ) : null}
        {error ? (
          <span className="inline-flex min-w-0 items-center gap-1.5 text-xs text-ink-2">
            <CloudOff aria-hidden="true" className="h-3.5 w-3.5 flex-none" />
            {errorText[error] || errorText.network}
            {release ? ' Showing the last result.' : ''}
          </span>
        ) : null}
      </div>

      <div className="mt-4 flex min-w-0 flex-wrap gap-2 border-t border-line pt-3">
        <a
          className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-line bg-surface px-3.5 text-sm font-semibold text-ink transition hover:border-line-strong hover:bg-inset/60 sm:h-9"
          href={releaseUrl}
          onClick={(event) => openExternalLink(event, releaseUrl)}
          rel="noopener noreferrer"
          target="_blank"
        >
          {status === 'update-available' ? 'Get the update' : 'Release notes'}
          <ArrowUpRight aria-hidden="true" className="h-4 w-4" />
        </a>
        <button
          className="inline-flex h-10 items-center gap-1.5 rounded-xl px-3 text-sm font-semibold text-ink-2 transition hover:bg-inset hover:text-ink disabled:opacity-45 sm:h-9"
          disabled={loading}
          onClick={refresh}
          type="button"
        >
          <RefreshCw aria-hidden="true" className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          {loading ? 'Checking…' : 'Check again'}
        </button>
      </div>
    </Card>
  )
}
