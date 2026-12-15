import { vi } from 'vitest'

/** A controllable window.matchMedia: `set(query, true)` flips a media query and fires 'change'. */
export function mockMediaQueries(initial: Record<string, boolean> = {}) {
  const state = new Map(Object.entries(initial))
  const listeners = new Map<string, Set<(e: MediaQueryListEvent) => void>>()
  const original = window.matchMedia
  window.matchMedia = vi.fn((query: string) => ({
    get matches() { return state.get(query) ?? false },
    media: query, onchange: null,
    addEventListener: (_: string, l: (e: MediaQueryListEvent) => void) => {
      if (!listeners.has(query)) listeners.set(query, new Set())
      listeners.get(query)!.add(l)
    },
    removeEventListener: (_: string, l: (e: MediaQueryListEvent) => void) => { listeners.get(query)?.delete(l) },
    addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
  }) as unknown as MediaQueryList)
  return {
    set(query: string, matches: boolean) {
      state.set(query, matches)
      listeners.get(query)?.forEach((l) => l({ matches, media: query } as MediaQueryListEvent))
    },
    listenerCount: (query: string) => listeners.get(query)?.size ?? 0,
    restore: () => { window.matchMedia = original },
  }
}

export const REDUCED_MOTION = '(prefers-reduced-motion: reduce)'
export const DARK_SCHEME = '(prefers-color-scheme: dark)'
