import { useSyncExternalStore } from 'react'

/** Per-device animation preference (Definições › Aparência › Animações), stored in this browser like
 *  the theme, never in the workbook. 'system' follows prefers-reduced-motion. */
export type MotionPref = 'system' | 'reduced' | 'full'
export type MotionMode = 'reduced' | 'full'

export const MOTION_KEY = 'financial-tool:motion'
const QUERY = '(prefers-reduced-motion: reduce)'

/** The rule shared with public/boot/theme.js, which sets <html data-motion> before the first paint. */
export function resolveMotion(pref: MotionPref, systemReduced: boolean): MotionMode {
  return pref === 'reduced' || (pref === 'system' && systemReduced) ? 'reduced' : 'full'
}

function readPref(): MotionPref {
  try {
    const v = localStorage.getItem(MOTION_KEY)
    return v === 'reduced' || v === 'full' ? v : 'system'
  } catch {
    return 'system'  // storage blocked: follow the system
  }
}

const systemReduced = () => !!window.matchMedia?.(QUERY).matches

let pref: MotionPref | null = null
const listeners = new Set<() => void>()
const current = () => (pref ??= readPref())
const mode = () => resolveMotion(current(), systemReduced())

function apply() {
  document.documentElement.dataset.motion = mode()
  listeners.forEach((l) => l())
}

const onStorage = (e: StorageEvent) => {
  if (e.key !== MOTION_KEY && e.key !== null) return
  pref = readPref()  // changed in another tab
  apply()
}

let media: MediaQueryList | undefined

function subscribe(listener: () => void) {
  if (!listeners.size) {
    media = window.matchMedia?.(QUERY)
    media?.addEventListener('change', apply)
    window.addEventListener('storage', onStorage)
    document.documentElement.dataset.motion = mode()  // in case the boot script did not run
  }
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (listeners.size) return
    media?.removeEventListener('change', apply)
    media = undefined
    window.removeEventListener('storage', onStorage)
  }
}

export function setMotionPref(next: MotionPref) {
  pref = next
  try { localStorage.setItem(MOTION_KEY, next) } catch { /* not persisted; still applies to this tab */ }
  apply()
}

/** [preference, setter] for the setting. */
export function useMotionPref(): [MotionPref, (p: MotionPref) => void] {
  return [useSyncExternalStore(subscribe, current), setMotionPref]
}

/** The same, read now (outside React: at the moment of a navigation, routing.ts). */
export const motionIsFull = (): boolean => mode() === 'full'

/** True when full motion is allowed: false under reduced motion (the app setting or, with "Sistema",
 *  the OS). JS animations (count-up, FLIP, chart draw-in, view transitions) check it before running. */
export function useMotionOK(): boolean {
  return useSyncExternalStore(subscribe, () => mode() === 'full')
}
