import { AlertTriangle, Lock, WifiOff } from 'lucide-react'

import { Button } from './Button'

const variants = {
  error: { Icon: AlertTriangle, tile: 'bg-red-50 text-red-600', border: 'border-red-200' },
  permission: { Icon: Lock, tile: 'bg-amber-50 text-amber-700', border: 'border-amber-200' },
  offline: { Icon: WifiOff, tile: 'bg-slate-100 text-slate-600', border: 'border-slate-200' },
}

/** Recoverable failure: says what happened, that no data changed, and how to retry. */
export const ErrorState = ({
  title = 'Something went wrong',
  description = 'We could not load this. Check your connection and try again.',
  onRetry,
  retryLabel = 'Try again',
  variant = 'error',
}) => {
  const { Icon, tile, border } = variants[variant] ?? variants.error
  return (
    <div className={`flex flex-col items-center rounded-2xl border bg-white px-6 py-12 text-center shadow-card ${border}`} role="alert">
      <div aria-hidden="true" className={`mb-4 flex h-14 w-14 items-center justify-center rounded-2xl ${tile}`}>
        <Icon className="h-6 w-6" />
      </div>
      <p className="font-display text-xl font-semibold tracking-tight text-ink">{title}</p>
      <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-dusk">{description}</p>
      {onRetry ? (
        <Button className="mt-6" onClick={onRetry} type="button" variant="secondary">
          {retryLabel}
        </Button>
      ) : null}
    </div>
  )
}
