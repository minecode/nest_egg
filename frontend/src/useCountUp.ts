import { useLayoutEffect, useRef, type RefObject } from 'react'
import { useMotionOK } from './motion'
import { durationMs } from './styles/tokens'
import { PHONE } from './useMedia'

/** On a phone, a number below the first screen does not count: nobody sees it (telemovel.md D8). */
const belowPhoneScreen = (el: Element) => !!window.matchMedia?.(PHONE).matches && el.getBoundingClientRect().top >= window.innerHeight

const easeOutCubic = (t: number) => 1 - (1 - t) ** 3

export interface CountUpOptions {
  /** Text for a number, e.g. fmt.eur. Need not be stable between renders. */
  format: (n: number) => string
  /** Identifies what is loaded (page, period, account…): when it changes, the count restarts from 0. */
  resetKey?: unknown
  /** Defaults to the motion-duration-count token. */
  duration?: number
  /** Count against the page budget of MAX_COUNT_UPS headline numbers (movimento.md §3): beyond it the
   *  value shows at once. MoneyDisplay sets it. */
  budget?: boolean
  /** Count from the old to the new value when `value` changes with the same `resetKey` (default). Off on
   *  the no-scroll dashboard: there a number counts only when the page or period loads, never when the
   *  file is read again on its own (painel.md §6.2): the value swaps at once. */
  countChanges?: boolean
}

/** At most this many headline numbers count on a page (movimento.md §3, §8). */
export const MAX_COUNT_UPS = 6
/** Elements that take part in the budget, in the order they mounted (first come, first served). */
const budgeted = new Set<Element>()
/** How many budgeted count-ups are mounted (tests, gallery). */
export const countUpsMounted = () => budgeted.size

/**
 * Animates a number's text towards `value` and returns the ref for the element that shows it.
 *
 * - Counts **from 0** when the element mounts and whenever `resetKey` changes (a page or period loads).
 *   It never starts from a stored "last visit" value (product decision, 2026-12-15).
 * - A later change of `value` with the same `resetKey` (e.g. after the user adds an expense) counts
 *   from the number on screen.
 * - Shows the final value at once under reduced motion (useMotionOK), beyond the page budget of
 *   MAX_COUNT_UPS (with `budget`), below the first screen of a phone, when the element has focus
 *   (never move what is being read) or when nothing changes.
 *
 * The hook owns the element's text: render the element **without React children**. `aria-busy` is set
 * while counting so screen readers announce only the final value; numbers should use
 * `font-variant-numeric: tabular-nums` so the width does not jump.
 */
export function useCountUp<T extends HTMLElement = HTMLElement>(value: number, { format, resetKey, duration = durationMs['motion-duration-count'], budget = false, countChanges = true }: CountUpOptions): RefObject<T | null> {
  const ref = useRef<T>(null)
  const formatRef = useRef(format)
  const shown = useRef<number | null>(null)  // the number on screen (mid-count included)
  const loaded = useRef<{ key: unknown } | null>(null)
  const motionOK = useMotionOK()

  useLayoutEffect(() => { formatRef.current = format })

  // declared before the counting effect so the element holds its place in the budget when that runs
  useLayoutEffect(() => {
    const el = ref.current
    if (!budget || !el) return
    budgeted.add(el)
    return () => { budgeted.delete(el) }
  }, [budget])

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const restart = !loaded.current || !Object.is(loaded.current.key, resetKey)
    loaded.current = { key: resetKey }
    const from = restart ? 0 : shown.current ?? value
    const paint = (n: number) => {
      el.textContent = formatRef.current(n)
      shown.current = n
    }
    const overBudget = budget && [...budgeted].indexOf(el) >= MAX_COUNT_UPS
    if (!motionOK || overBudget || duration <= 0 || from === value || el.contains(document.activeElement) || (!restart && !countChanges) || belowPhoneScreen(el)) {
      paint(value)
      return
    }
    paint(from)  // before the browser paints: no flash of the final value
    el.setAttribute('aria-busy', 'true')
    const start = performance.now()
    let frame = requestAnimationFrame(function tick(now) {
      const t = Math.min(1, Math.max(0, (now - start) / duration))
      paint(t >= 1 ? value : from + (value - from) * easeOutCubic(t))
      if (t >= 1) el.removeAttribute('aria-busy')
      else frame = requestAnimationFrame(tick)
    })
    return () => {
      cancelAnimationFrame(frame)
      el.removeAttribute('aria-busy')
    }
  }, [value, resetKey, motionOK, duration, budget, countChanges])

  return ref
}
