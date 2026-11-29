'use client'

import { useEffect, useRef } from 'react'

type VisibilityDoc = Pick<Document, 'hidden' | 'addEventListener' | 'removeEventListener'>
type IntervalTimers = {
  setInterval: (fn: () => void, ms: number) => unknown
  clearInterval: (id: unknown) => void
}

/**
 * Run `fn` every `ms` while the document is visible. Ticks are skipped while
 * the tab is hidden, and `fn` runs once as soon as the tab becomes visible
 * again so the data isn't stale. Returns a cleanup function.
 */
export function startVisibleInterval(
  fn: () => void,
  ms: number,
  doc: VisibilityDoc = document,
  timers: IntervalTimers = window as unknown as IntervalTimers,
): () => void {
  const id = timers.setInterval(() => {
    if (!doc.hidden) fn()
  }, ms)
  const onVisibility = () => {
    if (!doc.hidden) fn()
  }
  doc.addEventListener('visibilitychange', onVisibility)
  return () => {
    timers.clearInterval(id)
    doc.removeEventListener('visibilitychange', onVisibility)
  }
}

/**
 * React hook form of startVisibleInterval. `fn` may change between renders;
 * the latest one is always called without restarting the interval.
 */
export function useVisibleInterval(fn: () => void, ms: number, enabled = true): void {
  const fnRef = useRef(fn)
  useEffect(() => { fnRef.current = fn }, [fn])

  useEffect(() => {
    if (!enabled || typeof document === 'undefined') return
    return startVisibleInterval(() => fnRef.current(), ms)
  }, [ms, enabled])
}
