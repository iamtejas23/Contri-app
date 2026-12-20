import { LoaderCircle } from 'lucide-react'

import { cn } from '../../lib/utils'

// One shape (16px radius), flat fills, a single amber accent. Pressed state is a
// darker fill, not a scale bounce.
const variants = {
  primary: 'bg-brand text-on-brand hover:bg-brand/90 active:bg-brand/80',
  secondary: 'border border-line bg-surface text-ink hover:bg-inset/60 active:bg-inset',
  subtle: 'bg-brand-tint text-brand hover:bg-brand/15 active:bg-brand/20',
  ghost: 'text-ink-2 hover:bg-inset hover:text-ink active:bg-line',
  danger: 'bg-debit text-surface hover:bg-debit/90 active:bg-debit/80',
  'danger-ghost': 'text-debit hover:bg-debit-tint active:bg-debit/15',
  'danger-outline': 'border border-debit/30 bg-surface text-debit hover:bg-debit-tint active:bg-debit/15',
  plain: '', // the caller brings its own fill, on dark panels
  white: 'bg-white text-[#141518] hover:bg-white/90 active:bg-white/80', // on dark panels only
}

const sizes = {
  sm: 'h-10 px-3.5 text-sm gap-1.5',
  md: 'h-12 px-4 text-[0.9375rem] gap-2',
  lg: 'h-12 px-5 text-base gap-2',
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
      'inline-flex select-none items-center justify-center whitespace-nowrap rounded-xl font-semibold press [&_svg]:h-[1.125rem] [&_svg]:w-[1.125rem] [&_svg]:shrink-0',
      'disabled:pointer-events-none disabled:opacity-40',
      variants[variant] ?? variants.primary,
      sizes[size] ?? sizes.md,
      className,
    )}
    disabled={disabled || loading}
    {...props}
  >
    {loading ? <LoaderCircle aria-hidden="true" className="animate-spin motion-reduce:animate-none" /> : null}
    {children}
  </button>
)
