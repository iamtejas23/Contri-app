import { Users } from 'lucide-react'

import { MemberAvatar } from '../ui/MemberAvatar'

const sizeClasses = {
  compact: { avatar: 'h-6 w-6', stack: '-space-x-2', badge: 'h-6 w-6 text-2xs', text: 'text-xs' },
  regular: { avatar: 'h-9 w-9', stack: '-space-x-2.5', badge: 'h-9 w-9 text-2xs', text: 'text-sm' },
}

export const TripMembersIndicator = ({ members = [], maxVisible = 3, size = 'compact', className = '' }) => {
  const styles = sizeClasses[size] || sizeClasses.compact
  const visibleMembers = members.slice(0, maxVisible)
  const remaining = Math.max(0, members.length - visibleMembers.length)

  return (
    <span
      aria-label={`${members.length} ${members.length === 1 ? 'trip member' : 'trip members'}`}
      className={`inline-flex min-h-9 w-fit max-w-full shrink-0 items-center gap-2 ${className}`}
      role="group"
    >
      {members.length ? (
        <span className={`inline-flex shrink-0 items-center ${styles.stack}`}>
          {visibleMembers.map((member, index) => (
            <MemberAvatar
              key={member.uid || `${member.name || 'member'}-${index}`}
              className={`relative ring-2 ring-surface ${styles.avatar}`}
              label={`${member.name || 'Member'} avatar`}
              member={member}
              name={member.name}
              size={size === 'regular' ? 'sm' : 'xs'}
              src={member.photoURL}
              uid={member.uid}
            />
          ))}
          {remaining > 0 ? (
            <span className={`relative inline-flex shrink-0 items-center justify-center rounded-full bg-inset font-semibold leading-none text-ink-2 ring-2 ring-surface ${styles.badge}`}>
              +{remaining}
            </span>
          ) : null}
        </span>
      ) : (
        <Users aria-hidden="true" className="h-4 w-4 shrink-0" />
      )}
      <span className={`whitespace-nowrap font-medium leading-none text-ink-2 ${styles.text}`}>
        {members.length} {members.length === 1 ? 'member' : 'members'}
      </span>
    </span>
  )
}
