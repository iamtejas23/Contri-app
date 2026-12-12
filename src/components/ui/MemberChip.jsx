import { Check } from 'lucide-react'

import { cn } from '../../lib/utils'
import { Avatar } from './Avatar'

/**
 * Selectable member pill used by the expense forms. The whole pill is the
 * touch target; `selected` is announced with aria-pressed.
 */
export const MemberChip = ({ member, label, selected = false, onClick, className }) => {
  const name = label || member?.name || 'Member'
  return (
    <button
      aria-pressed={selected}
      className={cn(
        'inline-flex min-h-11 max-w-full flex-shrink-0 items-center gap-2 rounded-full border py-1 pl-1 pr-3.5 text-sm font-medium transition',
        selected
          ? 'border-brand bg-brand text-on-brand '
          : 'border-line bg-surface text-ink-2 hover:border-line-strong hover:text-ink',
        className,
      )}
      onClick={onClick}
      type="button"
    >
      <span aria-hidden="true" className="flex-shrink-0">
        <Avatar name={member?.name || name} size="xs" src={member?.photoURL} uid={member?.uid} />
      </span>
      <span className="min-w-0 truncate">{name}</span>
      {selected ? <Check aria-hidden="true" className="-ml-0.5 h-3.5 w-3.5 flex-shrink-0" /> : null}
    </button>
  )
}
