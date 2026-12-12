import { getCategoryMeta } from '../../lib/categories'
import { EXPENSE_CATEGORIES } from '../../lib/constants'
import { cn } from '../../lib/utils'
import { CategoryIcon } from './categoryIcon'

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
            'flex min-h-[3.75rem] min-w-0 flex-col items-center justify-center gap-1 rounded-xl border px-1 py-2 text-center transition-colors',
            active ? 'border-brand bg-brand-tint text-brand' : 'border-line bg-surface text-ink-2 hover:border-line-strong',
          )}
          key={item}
          onClick={() => onChange(item)}
          type="button"
        >
          <CategoryIcon aria-hidden="true" category={item} className="h-5 w-5" strokeWidth={1.75} />
          <span className={cn('block w-full truncate text-2xs font-medium', active ? 'font-semibold text-brand' : 'text-ink')}>{meta.label}</span>
        </button>
      )
    })}
  </div>
)
