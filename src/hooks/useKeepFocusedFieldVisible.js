import { useEffect } from 'react'

const FIELD_SELECTOR = 'input:not([type="checkbox"]):not([type="radio"]):not([type="button"]), textarea, select, [contenteditable="true"]'

/**
 * When the on-screen keyboard opens over a sheet or dialog, scroll the focused
 * field back into view once the viewport has finished resizing.
 */
export const useKeepFocusedFieldVisible = (containerRef, active = true) => {
  useEffect(() => {
    const container = containerRef.current
    if (!active || !container) return undefined
    let timer = 0
    const reveal = (field) => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        if (!field.isConnected || document.activeElement !== field) return
        const rect = field.getBoundingClientRect()
        const viewportHeight = window.visualViewport?.height ?? window.innerHeight
        if (rect.top < 64 || rect.bottom > viewportHeight - 16) {
          field.scrollIntoView({ block: 'center', behavior: 'smooth' })
        }
      }, 280)
    }
    const onFocusIn = (event) => {
      if (event.target instanceof Element && event.target.matches(FIELD_SELECTOR)) reveal(event.target)
    }
    const onViewportResize = () => {
      const field = document.activeElement
      if (field instanceof Element && container.contains(field) && field.matches(FIELD_SELECTOR)) reveal(field)
    }
    container.addEventListener('focusin', onFocusIn)
    window.visualViewport?.addEventListener('resize', onViewportResize)
    return () => {
      window.clearTimeout(timer)
      container.removeEventListener('focusin', onFocusIn)
      window.visualViewport?.removeEventListener('resize', onViewportResize)
    }
  }, [active, containerRef])
}
