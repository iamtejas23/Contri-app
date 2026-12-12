import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { EXIT_MS } from './presence'

// Only the first rows cascade: 8 × 30ms keeps the whole entrance under 240ms.
export const MAX_STAGGER = 8
export const staggerStyle = (index) => ({ '--i': Math.min(index, MAX_STAGGER) })

// Removing more rows than this at once (a filter, a cleared trip) skips the
// exit animation and simply re-renders: one faded row reads, twenty do not.
const MAX_ANIMATED_REMOVALS = 3

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/**
 * Presentation-only list presence. Returns the rows to render: the current
 * items, plus rows that just disappeared, kept in place for their exit
 * animation and flagged `leaving`. Rows whose key was never seen before in
 * `allKeys` (the unfiltered list) are flagged `isNew` for a short highlight.
 */
export const useListPresence = (items, getKey, { allKeys } = {}) => {
  const [prevItems, setPrevItems] = useState(items)
  const [leaving, setLeaving] = useState([])
  const [seen, setSeen] = useState(() => new Set(allKeys ?? items.map(getKey)))
  const [fresh, setFresh] = useState(() => new Set())

  if (items !== prevItems) {
    const keys = new Set(items.map(getKey))
    const gone = prevItems
      .map((item, index) => ({ key: getKey(item), item, index }))
      .filter((entry) => !keys.has(entry.key))
    setPrevItems(items)
    setLeaving((current) => {
      const kept = current.filter((entry) => !keys.has(entry.key))
      return gone.length && gone.length <= MAX_ANIMATED_REMOVALS ? [...kept, ...gone] : kept
    })
    const known = allKeys ?? [...keys]
    const added = known.filter((key) => !seen.has(key))
    if (added.length) {
      setSeen(new Set([...seen, ...added]))
      setFresh(new Set(added))
    }
  }

  useEffect(() => {
    if (!leaving.length) return undefined
    const done = new Set(leaving.map((entry) => entry.key))
    const timer = window.setTimeout(() => setLeaving((current) => current.filter((entry) => !done.has(entry.key))), EXIT_MS)
    return () => window.clearTimeout(timer)
  }, [leaving])

  useEffect(() => {
    if (!fresh.size) return undefined
    const timer = window.setTimeout(() => setFresh(new Set()), 1200)
    return () => window.clearTimeout(timer)
  }, [fresh])

  const rows = items.map((item) => {
    const key = getKey(item)
    return { key, item, leaving: false, isNew: fresh.has(key) }
  })
  ;[...leaving].sort((a, b) => a.index - b.index).forEach((entry) => {
    if (rows.some((row) => row.key === entry.key)) return
    rows.splice(Math.min(entry.index, rows.length), 0, { key: entry.key, item: entry.item, leaving: true, isNew: false })
  })
  return rows
}

/**
 * FLIP for a list: when rows are added or removed, the rows that shift glide
 * to their new place using transform only (no height animation, no layout
 * work beyond one read per row). Rows are found by `data-flip-key`.
 */
export const useFlip = (containerRef, keys) => {
  const positions = useRef(new Map())
  const signature = keys.join('|')

  useLayoutEffect(() => {
    const container = containerRef.current
    if (!container) return
    const origin = container.getBoundingClientRect().top
    const next = new Map()
    const nodes = container.querySelectorAll('[data-flip-key]')
    nodes.forEach((node) => next.set(node.dataset.flipKey, node.getBoundingClientRect().top - origin))

    const previous = positions.current
    positions.current = next
    if (!previous.size || prefersReducedMotion()) return

    const moved = []
    nodes.forEach((node) => {
      const before = previous.get(node.dataset.flipKey)
      if (before === undefined) return
      const delta = before - next.get(node.dataset.flipKey)
      if (Math.abs(delta) < 1) return
      node.style.transition = 'none'
      node.style.transform = `translateY(${delta}px)`
      moved.push(node)
    })
    if (!moved.length) return
    // One reflow commits the inverted positions, then every row plays back.
    void container.offsetHeight
    moved.forEach((node) => {
      node.style.transition = 'transform var(--motion-base) var(--ease-standard)'
      node.style.transform = ''
    })
    const cleanup = window.setTimeout(() => moved.forEach((node) => { node.style.transition = '' }), EXIT_MS + 50)
    return () => window.clearTimeout(cleanup)
  }, [containerRef, signature])
}
