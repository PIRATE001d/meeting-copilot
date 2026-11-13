import { useCallback } from 'react'

// One observer for every mark on the page: each element draws once, the first time it is mostly in view.
const drawn = new WeakSet<Element>()
let observer: IntersectionObserver | null = null

function getObserver() {
  if (!observer) {
    observer = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue
        e.target.setAttribute('data-draw', 'on')
        drawn.add(e.target)
        observer!.unobserve(e.target)
      }
    }, { rootMargin: '0px 0px -10% 0px', threshold: 0.5 })
  }
  return observer
}

/**
 * Ref callback for a `.mark` element: the highlighter stroke draws in when it scrolls into view.
 * Without IntersectionObserver the mark is simply shown.
 */
export function useDrawOnView() {
  return useCallback((el: HTMLElement | null) => {
    if (!el || drawn.has(el)) return
    if (typeof IntersectionObserver === 'undefined') { el.setAttribute('data-draw', 'on'); return }
    el.setAttribute('data-draw', 'off')
    const obs = getObserver()
    obs.observe(el)
    return () => obs.unobserve(el)
  }, [])
}
