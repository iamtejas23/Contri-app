import { useId } from 'react'

import { cn } from '../../lib/utils'

export const fieldClassName = 'min-h-11 w-full min-w-0 max-w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-[15px] text-ink shadow-sm outline-none transition-[border-color,box-shadow,background-color] duration-150 placeholder:text-slate-400 hover:border-slate-300 focus:border-teal focus:ring-4 focus:ring-teal/15 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-400 sm:text-sm'

export const fieldErrorClassName = 'border-red-400 focus:border-red-500 focus:ring-red-500/15'

/**
 * Text field with label, optional hint and optional error message.
 * Inputs use 15px text on phones to stop Android/iOS zooming on focus.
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
      {error ? <span className="block text-xs font-medium text-red-600" id={`${inputId}-error`} role="alert">{error}</span>
        : hint ? <span className="block text-xs leading-5 text-dusk" id={`${inputId}-hint`}>{hint}</span> : null}
    </label>
  )
}
