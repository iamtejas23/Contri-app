import { getCategoryMeta } from '../../lib/categories'
import { EXPENSE_CATEGORIES } from '../../lib/constants'
import { cn } from '../../lib/utils'

/** Shared category grid for the full expense form and the quick-add sheet. */
export const CategoryPicker = ({ value, onChange, label = 'Category', className }) => (
  <div aria-label={label} className={cn('grid grid-cols-4 gap-1.5 sm:gap-2', className)} role="group">
    {EXPENSE_CATEGORIES.map((item) => {
      const meta = getCategoryMeta(item)
      const active = value === item
      return (
        <button
          aria-pressed={active}
          className={cn(
            'flex min-h-[3.75rem] min-w-0 flex-col items-center justify-center gap-0.5 rounded-2xl border px-1 py-2 text-center transition active:scale-95',
            active ? 'border-teal bg-teal/10 shadow-sm' : 'border-slate-200 bg-white hover:border-slate-300',
          )}
          key={item}
          onClick={() => onChange(item)}
          type="button"
        >
          <span aria-hidden="true" className="text-xl leading-none">{meta.emoji}</span>
          <span className={cn('block w-full truncate text-[11px] font-semibold', active ? 'text-teal' : 'text-ink')}>{meta.label}</span>
        </button>
      )
    })}
  </div>
)
