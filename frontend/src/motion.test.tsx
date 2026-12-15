import { act, render, renderHook, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mockMediaQueries, REDUCED_MOTION } from './test/mediaQuery'

// motion.ts caches the preference in module state: import a fresh copy in each test
const load = async () => {
  vi.resetModules()
  return { ...(await import('./motion')), ...(await import('./theme')) }
}

let media: ReturnType<typeof mockMediaQueries>
beforeEach(() => {
  localStorage.clear()
  delete document.documentElement.dataset.motion
  media = mockMediaQueries()
})
afterEach(() => media.restore())

describe('resolveMotion', () => {
  it('follows the system only when the preference is "system"', async () => {
    const { resolveMotion } = await load()
    expect(resolveMotion('system', false)).toBe('full')
    expect(resolveMotion('system', true)).toBe('reduced')
    expect(resolveMotion('reduced', false)).toBe('reduced')
    expect(resolveMotion('full', true)).toBe('full')
  })
})

describe('useMotionPref / useMotionOK', () => {
  it('defaults to Sistema and full motion when the system does not ask to reduce', async () => {
    const { useMotionPref, useMotionOK } = await load()
    const { result } = renderHook(() => [useMotionPref()[0], useMotionOK()] as const)
    expect(result.current).toEqual(['system', true])
    expect(document.documentElement.dataset.motion).toBe('full')
  })

  it('with Sistema, follows prefers-reduced-motion, also when it changes while the app is open', async () => {
    media.set(REDUCED_MOTION, true)
    const { useMotionOK } = await load()
    const { result } = renderHook(() => useMotionOK())
    expect(result.current).toBe(false)
    expect(document.documentElement.dataset.motion).toBe('reduced')
    act(() => media.set(REDUCED_MOTION, false))
    expect(result.current).toBe(true)
    expect(document.documentElement.dataset.motion).toBe('full')
  })

  it('reads the stored preference, which beats the system', async () => {
    localStorage.setItem('financial-tool:motion', 'full')
    media.set(REDUCED_MOTION, true)
    const { useMotionOK, useMotionPref } = await load()
    const { result } = renderHook(() => [useMotionPref()[0], useMotionOK()] as const)
    expect(result.current).toEqual(['full', true])
  })

  it('treats an unknown stored value as Sistema', async () => {
    localStorage.setItem('financial-tool:motion', 'turbo')
    const { useMotionPref } = await load()
    expect(renderHook(() => useMotionPref()[0]).result.current).toBe('system')
  })

  it('setting a preference persists it, updates <html data-motion> and every subscriber', async () => {
    const { useMotionOK, setMotionPref } = await load()
    const a = renderHook(() => useMotionOK())
    const b = renderHook(() => useMotionOK())
    act(() => setMotionPref('reduced'))
    expect([a.result.current, b.result.current]).toEqual([false, false])
    expect(localStorage.getItem('financial-tool:motion')).toBe('reduced')
    expect(document.documentElement.dataset.motion).toBe('reduced')
  })

  it('picks up a change made in another tab', async () => {
    const { useMotionPref } = await load()
    const { result } = renderHook(() => useMotionPref()[0])
    localStorage.setItem('financial-tool:motion', 'reduced')
    act(() => { window.dispatchEvent(new StorageEvent('storage', { key: 'financial-tool:motion' })) })
    expect(result.current).toBe('reduced')
    expect(document.documentElement.dataset.motion).toBe('reduced')
  })

  it('stops listening to the media query when nothing is subscribed', async () => {
    const { useMotionOK } = await load()
    const { unmount } = renderHook(() => useMotionOK())
    expect(media.listenerCount(REDUCED_MOTION)).toBe(1)
    unmount()
    expect(media.listenerCount(REDUCED_MOTION)).toBe(0)
  })

  it('still works when the browser blocks storage', async () => {
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
    try {
      const { useMotionOK, setMotionPref } = await load()
      const { result } = renderHook(() => useMotionOK())
      expect(result.current).toBe(true)
      act(() => setMotionPref('reduced'))
      expect(result.current).toBe(false)
    } finally {
      get.mockRestore()
      set.mockRestore()
    }
  })
})

describe('MotionSwitch (Definições › Aparência › Animações)', () => {
  it('offers Sistema / Reduzidas / Completas, with Sistema selected by default', async () => {
    const { MotionSwitch } = await load()
    render(<MotionSwitch />)
    const group = screen.getByRole('radiogroup', { name: 'Animações' })
    const radios = [...group.querySelectorAll('[role=radio]')].map((r) => [r.textContent, r.getAttribute('aria-checked')])
    expect(radios).toEqual([['Sistema', 'true'], ['Reduzidas', 'false'], ['Completas', 'false']])
  })

  it('choosing Reduzidas reduces motion on this device and is remembered', async () => {
    const { MotionSwitch, useMotionOK } = await load()
    const ok = renderHook(() => useMotionOK())
    render(<MotionSwitch />)
    await userEvent.click(screen.getByRole('radio', { name: 'Reduzidas' }))
    expect(screen.getByRole('radio', { name: 'Reduzidas' }).getAttribute('aria-checked')).toBe('true')
    expect(ok.result.current).toBe(false)
    expect(document.documentElement.dataset.motion).toBe('reduced')
    expect(localStorage.getItem('financial-tool:motion')).toBe('reduced')
  })

  it('choosing Completas keeps full motion even when the system asks to reduce', async () => {
    media.set(REDUCED_MOTION, true)
    const { MotionSwitch } = await load()
    render(<MotionSwitch />)
    expect(document.documentElement.dataset.motion).toBe('reduced')
    await userEvent.click(screen.getByRole('radio', { name: 'Completas' }))
    expect(document.documentElement.dataset.motion).toBe('full')
  })
})
