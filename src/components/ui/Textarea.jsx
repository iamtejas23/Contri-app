import { useId } from 'react'

import { cn } from '../../lib/utils'
import { fieldClassName, fieldErrorClassName } from './Input'

export const Textarea = ({ label, hint, error, className, id, ...props }) => {
  const generatedId = useId()
  const inputId = id || generatedId
  const describedBy = error ? `${inputId}-error` : hint ? `${inputId}-hint` : undefined
  return (
    <label className="block space-y-1.5" htmlFor={inputId}>
      {label ? <span className="text-sm font-medium text-ink">{label}</span> : null}
      <textarea
        aria-describedby={describedBy}
        aria-invalid={error ? true : undefined}
        className={cn(fieldClassName, 'min-h-[100px] resize-none leading-6', error && fieldErrorClassName, className)}
        id={inputId}
        {...props}
      />
      {error ? <span className="block text-xs font-medium text-red-600" id={`${inputId}-error`} role="alert">{error}</span>
        : hint ? <span className="block text-xs leading-5 text-dusk" id={`${inputId}-hint`}>{hint}</span> : null}
    </label>
  )
}
