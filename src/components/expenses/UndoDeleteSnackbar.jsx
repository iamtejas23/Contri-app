import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Undo2 } from 'lucide-react'

import { useExpenseDeletions } from '../../hooks/useExpenseDeletions'
import { formatCurrency } from '../../lib/currency'
import { DELETION_PHASE, UNDO_WINDOW_MS } from '../../lib/expenseDeletions'
import { expenseDeletions } from '../../services/expenseDeletions'
import { useListPresence } from '../ui/listMotion'

const keyOf = (item) => item.key

const UndoTicket = ({ item, leaving }) => {
  // The bar follows the real deadline, even if it mounts late.
  const [elapsed] = useState(() => Math.max(0, performance.now() - item.startedAt))
  return (
    <div
      aria-hidden={leaving || undefined}
      className={`undo-ticket ${leaving ? 'is-leaving' : ''} pointer-events-auto relative overflow-hidden rounded-xl bg-panel text-panel-ink shadow-float`}
      inert={leaving ? '' : undefined}
    >
      <div className="flex items-center gap-3 py-2.5 pl-4 pr-2.5">
        <div className="min-w-0 flex-1">
          <p className="flex min-w-0 items-baseline gap-2 text-sm font-semibold">
            <span className="undo-strike min-w-0 truncate">{item.title}</span>
            <span className="money shrink-0">{formatCurrency(item.amount, item.currency)}</span>
          </p>
          <p className="mt-0.5 text-xs text-panel-ink/80">
            {item.resumed ? 'Contri closed before this was deleted' : 'Deleting for everyone'}
          </p>
        </div>
        <button
          aria-label={`Undo deleting ${item.title}`}
          className="undo-action press inline-flex h-11 shrink-0 items-center gap-2 rounded-lg bg-panel-ink px-4 text-sm font-semibold text-panel hover:bg-panel-ink/90"
          onClick={() => expenseDeletions.undo(item.key)}
          type="button"
        >
          <Undo2 aria-hidden="true" className="h-4 w-4" />
          Undo
        </button>
      </div>
      <span
        aria-hidden="true"
        className="undo-time absolute inset-x-0 bottom-0 h-[3px] bg-panel-ink/60"
        style={{ animationDuration: `${UNDO_WINDOW_MS}ms`, animationDelay: `-${elapsed}ms` }}
      />
    </div>
  )
}

/** Undo for expenses deleted in the last five seconds. Mounted once, above every screen. */
export const UndoDeleteSnackbar = () => {
  const deletions = useExpenseDeletions()
  const open = useMemo(() => deletions.filter((item) => item.phase === DELETION_PHASE.WINDOW), [deletions])
  const rows = useListPresence(open, keyOf)
  const stackRef = useRef(null)
  const isOpen = open.length > 0

  // The "Add kharcha" button steps up while the snackbar is in its place.
  useEffect(() => {
    if (!isOpen) return undefined
    const root = document.documentElement
    const update = () => root.style.setProperty('--undo-lift', `${-Math.ceil(stackRef.current.offsetHeight) - 12}px`)
    update()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update)
    observer?.observe(stackRef.current)
    return () => {
      observer?.disconnect()
      root.style.removeProperty('--undo-lift')
    }
  }, [isOpen])

  const latest = open.at(-1)
  return createPortal((
    <div className="undo-region pointer-events-none fixed inset-x-0 z-[70]">
      <p className="sr-only" role="status">
        {latest ? `Deleting ${latest.title}. Undo is available for 5 seconds.` : ''}
      </p>
      <div className="mx-auto grid max-w-md gap-2" ref={stackRef}>
        {rows.map(({ key, item, leaving }) => <UndoTicket item={item} key={`${key}:${item.startedAt}`} leaving={leaving} />)}
      </div>
    </div>
  ), document.body)
}
