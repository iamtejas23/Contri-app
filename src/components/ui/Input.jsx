import { useId } from 'react'

import { cn } from '../../lib/utils'

export const fieldClassName = 'min-h-12 w-full min-w-0 max-w-full rounded-xl border border-line-strong bg-surface px-3.5 py-3 text-base text-ink outline-none transition-[border-color,box-shadow] placeholder:text-ink-3 focus:border-brand focus:ring-2 focus:ring-brand/25 disabled:cursor-not-allowed disabled:bg-inset disabled:text-ink-3'

export const fieldErrorClassName = 'border-debit focus:border-debit focus:ring-debit/20'

/**
 * Text field with label, optional hint and optional error message.
 * Inputs use 16px text so phones never zoom on focus.
 */
export const Input = ({ label, hint, error, className, id, ...props }) => {
  const generatedId = useId()
  const inputId = id || generatedId
  const describedBy = error ? `${inputId}-error` : hint ? `${inputId}-hint` : undefined
  return (
    <label className="block min-w-0 space-y-1.5" htmlFor={inputId}>
      {label ? <span className="text-sm font-medium text-ink">{label}</span> : null}
      <input
        aria-describedby={describedBy}
        aria-invalid={error ? true : undefined}
        className={cn(fieldClassName, error && fieldErrorClassName, className)}
        id={inputId}
        {...props}
      />
      {error ? <span className="block text-xs font-medium text-debit" id={`${inputId}-error`} role="alert">{error}</span>
        : hint ? <span className="block text-xs leading-5 text-ink-2" id={`${inputId}-hint`}>{hint}</span> : null}
    </label>
  )
}
