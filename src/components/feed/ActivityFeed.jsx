import { Activity } from 'lucide-react'

import { getActivityText } from '../../lib/activity'
import { timeAgo } from '../../lib/date'
import { MemberAvatar } from '../ui/MemberAvatar'
import { EmptyState } from '../ui/EmptyState'

export const ActivityFeed = ({ activity, membersMap, currency }) => {
  if (!activity.length) {
    return (
      <EmptyState
        description="Kharcha and settlements show up here so the group can see what changed."
        icon={Activity}
        title="No activity yet"
      />
    )
  }

  return (
    <ol aria-label="Trip activity" className="space-y-0">
      {activity.map((item, index) => (
        <li key={item.id} className="relative flex gap-3 pb-3 sm:gap-4 sm:pb-4">
          {index < activity.length - 1 ? (
            <div aria-hidden="true" className="absolute bottom-0 left-[18px] top-11 w-px bg-slate-200" />
          ) : null}

          <div className="relative z-10 mt-1 flex-shrink-0">
            <MemberAvatar
              label={`${item.actorName || membersMap?.[item.actorUid]?.name || 'Unknown member'} avatar`}
              member={{ ...membersMap?.[item.actorUid], uid: item.actorUid, name: item.actorName || membersMap?.[item.actorUid]?.name }}
              name={item.actorName || membersMap?.[item.actorUid]?.name || 'Unknown member'}
              size="sm"
              src={membersMap?.[item.actorUid]?.photoURL}
              uid={item.actorUid}
            />
          </div>

          <div className="min-w-0 flex-1 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-card">
            <p className="break-words text-sm leading-relaxed text-ink [overflow-wrap:anywhere]">
              {getActivityText(item, membersMap, currency)}
            </p>
            <p className="mt-1.5 text-xs font-medium text-dusk">
              {timeAgo(item.timestamp)}
            </p>
          </div>
        </li>
      ))}
    </ol>
  )
}
