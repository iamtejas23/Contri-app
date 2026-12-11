import { LoaderCircle } from 'lucide-react'

import { cn } from '../../lib/utils'

const variants = {
  primary:   'bg-teal text-on-teal shadow-[0_1px_0_rgb(255_255_255/0.18)_inset,0_8px_20px_-10px_rgb(var(--color-teal)/0.7)] hover:brightness-[1.06] active:brightness-95',
  secondary: 'border border-slate-200 bg-white text-ink shadow-sm hover:border-slate-300 hover:bg-slate-50 active:bg-slate-100',
  subtle:    'bg-teal/10 text-teal hover:bg-teal/15 active:bg-teal/20',
  ghost:     'text-dusk hover:bg-slate-100 hover:text-ink active:bg-slate-200',
  danger:    'bg-red-600 text-white shadow-sm hover:bg-red-700 active:bg-red-800',
  'danger-ghost': 'text-red-600 hover:bg-red-50 active:bg-red-100',
  'danger-outline': 'border border-red-200 bg-white text-red-600 shadow-sm hover:border-red-300 hover:bg-red-50 active:bg-red-100',
  white:     'border border-slate-100 bg-white text-ink shadow-sm hover:bg-slate-50',
}

const sizes = {
  sm: 'h-10 px-3.5 text-sm gap-1.5 sm:h-9',
  md: 'h-11 px-4 text-sm gap-2',
  lg: 'h-12 px-5 text-[15px] gap-2',
  icon: 'h-11 w-11 p-0',
}

export const Button = ({
  children,
  className,
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled = false,
  ...props
}) => (
  <button
    aria-busy={loading || undefined}
    className={cn(
      'inline-flex select-none items-center justify-center whitespace-nowrap rounded-xl [&_svg]:shrink-0 font-semibold tracking-[-0.005em] transition-[background-color,border-color,color,box-shadow,transform,filter] duration-150 ease-out',
      'active:scale-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2',
      'disabled:pointer-events-none disabled:opacity-45 disabled:shadow-none',
      variants[variant] ?? variants.primary,
      sizes[size] ?? sizes.md,
      className,
    )}
    disabled={disabled || loading}
    {...props}
  >
    {loading ? <LoaderCircle aria-hidden="true" className="h-4 w-4 shrink-0 animate-spin" /> : null}
    {children}
  </button>
)
