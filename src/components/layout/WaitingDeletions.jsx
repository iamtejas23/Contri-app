import { Trash2 } from 'lucide-react'
import toast from 'react-hot-toast'

import { useExpenseDeletions } from '../../hooks/useExpenseDeletions'
import { useOnlineStatus } from '../../hooks/useOnlineStatus'
import { DELETION_PHASE } from '../../lib/expenseDeletions'
import { expenseDeletions } from '../../services/expenseDeletions'

/** Deletions that outlived their undo window but have not reached the server. */
export const WaitingDeletions = () => {
  const online = useOnlineStatus()
  const waiting = useExpenseDeletions().filter((item) => (
    item.phase === DELETION_PHASE.WAITING || (item.phase === DELETION_PHASE.SENDING && item.attempts > 0)
  ))

  const keep = async (item) => {
    try {
      if (!(await expenseDeletions.keep(item.key))) toast.error(`“${item.title}” is already being deleted.`)
    } catch (error) {
      toast.error(error.message)
    }
  }

  return waiting.map((item) => (
    <div className="mb-4 flex min-w-0 items-center gap-2.5 rounded-xl border border-line bg-surface px-4 py-2.5 text-sm text-ink" key={item.key} role="status">
      <Trash2 aria-hidden="true" className="h-4 w-4 shrink-0 text-warn" />
      <p className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">
        {item.unsure ? `Contri could not confirm yet that “${item.title}” was deleted. ${online ? 'Trying again.' : 'It will check when you’re back online.'}` : online ? `“${item.title}” is not deleted yet. Trying again.` : `“${item.title}” will be deleted when you’re back online.`}
      </p>
      <button
        className="-my-2.5 inline-flex min-h-11 shrink-0 items-center font-semibold text-brand disabled:opacity-60"
        disabled={item.phase === DELETION_PHASE.SENDING}
        onClick={() => keep(item)}
        type="button"
      >
        Keep expense
      </button>
    </div>
  ))
}
