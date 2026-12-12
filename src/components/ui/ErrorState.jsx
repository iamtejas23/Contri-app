import { AlertTriangle, Lock, WifiOff } from 'lucide-react'

import { Button } from './Button'

const variants = {
  error: { Icon: AlertTriangle, ink: 'text-debit', surface: 'border-debit/30 bg-debit-tint/40' },
  permission: { Icon: Lock, ink: 'text-warn', surface: 'border-warn/30 bg-warn-tint/40' },
  offline: { Icon: WifiOff, ink: 'text-ink-2', surface: 'border-line bg-surface' },
}

/** Recoverable failure: says what happened, that no data changed, and how to retry. */
export const ErrorState = ({
  title = 'Something went wrong',
  description = 'We could not load this. Check your connection and try again.',
  onRetry,
  retryLabel = 'Try again',
  variant = 'error',
}) => {
  const { Icon, ink, surface } = variants[variant] ?? variants.error
  return (
    <div className={`state-in flex flex-col items-center rounded-xl border px-6 py-10 text-center ${surface}`} role="alert">
      <Icon aria-hidden="true" className={`mb-3 h-8 w-8 ${ink}`} strokeWidth={1.75} />
      <p className="font-display text-lg font-semibold text-ink">{title}</p>
      <p className="mx-auto mt-1 max-w-sm text-sm text-ink-2">{description}</p>
      {onRetry ? (
        <Button className="mt-5" onClick={onRetry} type="button" variant="secondary">
          {retryLabel}
        </Button>
      ) : null}
    </div>
  )
}
