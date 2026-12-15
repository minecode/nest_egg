/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { resolveMotion, type MotionPref } from './motion'
import { DARK_SCHEME, mockMediaQueries, REDUCED_MOTION } from './test/mediaQuery'

// public/boot/theme.js runs before React (classic script, no inline code under a strict CSP).
// It must resolve the preferences exactly like themePref.ts and motion.ts.
// (a variable path: Vite rewrites a literal `new URL('…', import.meta.url)` into a served asset URL)
const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
const source = read('../public/boot/theme.js')
const runBoot = () => new Function(source)()
const root = document.documentElement

let media: ReturnType<typeof mockMediaQueries>
beforeEach(() => {
  localStorage.clear()
  delete root.dataset.theme
  delete root.dataset.motion
  media = mockMediaQueries()
})
afterEach(() => media.restore())

describe('boot script: data-theme', () => {
  it.each([
    [null, false, 'light'], [null, true, 'dark'],
    ['system', false, 'light'], ['system', true, 'dark'],
    ['light', true, 'light'], ['dark', false, 'dark'],
    ['nonsense', true, 'light'],  // same as the old inline script: only "system" follows the OS
  ])('stored %s, system dark %s → %s', (stored, systemDark, expected) => {
    if (stored) localStorage.setItem('financial-tool:theme', stored)
    media.set(DARK_SCHEME, systemDark)
    runBoot()
    expect(root.dataset.theme).toBe(expected)
  })
})

describe('boot script: data-motion', () => {
  it.each([
    [null, false], [null, true],
    ['system', false], ['system', true],
    ['reduced', false], ['reduced', true],
    ['full', false], ['full', true],
    ['nonsense', true],
  ] as const)('stored %s, system reduced %s → same as resolveMotion()', (stored, systemReduced) => {
    if (stored) localStorage.setItem('financial-tool:motion', stored)
    media.set(REDUCED_MOTION, systemReduced)
    runBoot()
    const pref: MotionPref = stored === 'reduced' || stored === 'full' ? stored : 'system'
    expect(root.dataset.motion).toBe(resolveMotion(pref, systemReduced))
  })

  it('defaults safely when storage is blocked', () => {
    const desc = Object.getOwnPropertyDescriptor(window, 'localStorage')!
    Object.defineProperty(window, 'localStorage', { configurable: true, get: () => { throw new Error('blocked') } })
    try {
      runBoot()
    } finally {
      Object.defineProperty(window, 'localStorage', desc)
    }
    expect(root.dataset.theme).toBe('light')
    expect(root.dataset.motion).toBe('full')
  })
})
