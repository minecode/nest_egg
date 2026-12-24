import { useSyncExternalStore } from 'react'

/** Media queries cannot read tokens, so the values are repeated here, as in the CSS (shell.css). */
export const PHONE = '(max-width: 767px)' // below --breakpoint-min: bottom navigation, compact top bar (telemovel.md §2)
export const NARROW = '(max-width: 479px)' // a phone upright: fewer columns and axis labels (telemovel.md §6–§7)

/** True while the media query matches; follows its changes. False where there is no matchMedia. */
export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (cb) => {
      const m = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(query) : null
      m?.addEventListener('change', cb)
      return () => m?.removeEventListener('change', cb)
    },
    () => typeof window !== 'undefined' && !!window.matchMedia?.(query).matches,
    () => false,
  )
}
