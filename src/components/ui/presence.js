import { memo, useEffect, useState } from 'react'

// Exit length shared by sheets and dialogs (matches --motion-base).
export const EXIT_MS = 200

/**
 * Keeps an overlay mounted for its exit animation after `open` turns false.
 * Purely presentational: callers keep running their own open/close effects
 * (scroll lock, Escape, focus restore, keyboard hooks) off the real `open`.
 */
export const usePresence = (open, exitMs = EXIT_MS) => {
  const [mounted, setMounted] = useState(open)
  const [prevOpen, setPrevOpen] = useState(open)

  // Mount in the same render that opens, so the entrance is never delayed.
  if (open !== prevOpen) {
    setPrevOpen(open)
    if (open && !mounted) setMounted(true)
  }

  useEffect(() => {
    if (open || !mounted) return undefined
    const timer = window.setTimeout(() => setMounted(false), exitMs)
    return () => window.clearTimeout(timer)
  }, [open, mounted, exitMs])

  return { mounted: open || mounted, leaving: !open && mounted }
}

/**
 * Renders its children normally, but stops re-rendering while `frozen`, so a
 * leaving overlay keeps showing its last content instead of the cleared state.
 */
export const Frozen = memo(({ children }) => children, (_prev, next) => next.frozen)
Frozen.displayName = 'Frozen'

/**
 * For overlays the parent mounts conditionally (`{open ? <Sheet open /> : null}`):
 * keeps the child mounted through its exit animation, then unmounts it so the
 * next open still starts with fresh state.
 */
export const Presence = ({ when, children }) => {
  const { mounted } = usePresence(Boolean(when))
  return mounted ? children : null
}
