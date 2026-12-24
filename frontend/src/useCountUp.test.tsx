import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setMotionPref } from './motion'
import { mockMediaQueries } from './test/mediaQuery'
import { useCountUp } from './useCountUp'
import { PHONE } from './useMedia'

// invented amounts; whole euros keep the assertions readable
const fmt = (n: number) => `${Math.round(n)} €`
const DURATION = 400

function Amount({ value, resetKey, countChanges }: { value: number; resetKey?: unknown; countChanges?: boolean }) {
  const ref = useCountUp<HTMLSpanElement>(value, { format: fmt, resetKey, duration: DURATION, countChanges })
  return <span data-testid="amount" ref={ref} tabIndex={-1} />
}

const shown = () => screen.getByTestId('amount').textContent
const busy = () => screen.getByTestId('amount').getAttribute('aria-busy')
const advance = (ms: number) => act(() => { vi.advanceTimersByTime(ms) })

let media: ReturnType<typeof mockMediaQueries>
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] })
  media = mockMediaQueries()
  localStorage.clear()
  setMotionPref('full')
})
afterEach(() => {
  vi.useRealTimers()
  media.restore()
})

describe('useCountUp', () => {
  it('counts from 0 when the page loads, easing out, and ends on the exact value', () => {
    render(<Amount value={1000} />)
    expect(shown()).toBe('0 €')
    expect(busy()).toBe('true')
    advance(DURATION / 2)
    const mid = Number.parseInt(shown()!)
    expect(mid).toBeGreaterThan(500)  // ease-out: past half the way at half the time
    expect(mid).toBeLessThan(1000)
    advance(DURATION)
    expect(shown()).toBe('1000 €')
    expect(busy()).toBeNull()
  })

  it('restarts from 0 when the period changes (resetKey), never from a remembered value', () => {
    const { rerender } = render(<Amount value={1000} resetKey="2026-11" />)
    advance(DURATION * 2)
    rerender(<Amount value={800} resetKey="2026-12" />)
    expect(shown()).toBe('0 €')
    advance(DURATION * 2)
    expect(shown()).toBe('800 €')
  })

  it('a later change on the same page counts from the number on screen', () => {
    const { rerender } = render(<Amount value={1000} resetKey="p" />)
    advance(DURATION * 2)
    rerender(<Amount value={1200} resetKey="p" />)
    expect(shown()).toBe('1000 €')
    advance(DURATION / 4)
    expect(Number.parseInt(shown()!)).toBeGreaterThan(1000)
    advance(DURATION)
    expect(shown()).toBe('1200 €')
  })

  it('on a phone, a number below the first screen shows its value at once; one in view counts (telemovel.md D8)', () => {
    const top = vi.spyOn(Element.prototype, 'getBoundingClientRect')
    const at = (y: number) => top.mockReturnValue({ top: y } as DOMRect)
    at(window.innerHeight)
    const wide = render(<Amount value={1000} />)
    expect(shown()).toBe('0 €')  // on a wide window it counts wherever it is
    wide.unmount()

    media.set(PHONE, true)
    const below = render(<Amount value={1000} />)
    expect(shown()).toBe('1000 €')
    expect(busy()).toBeNull()
    below.unmount()

    at(window.innerHeight - 1)
    render(<Amount value={1000} />)
    expect(shown()).toBe('0 €')
    top.mockRestore()
  })

  it('countChanges off (dashboard, painel.md §6.2): counts on load, but a re-read swaps the value at once', () => {
    const { rerender } = render(<Amount value={1000} resetKey="p" countChanges={false} />)
    expect(shown()).toBe('0 €')
    advance(DURATION * 2)
    expect(shown()).toBe('1000 €')
    rerender(<Amount value={1200} resetKey="p" countChanges={false} />)
    expect(shown()).toBe('1200 €')
    expect(busy()).toBeNull()
    // a new period still counts from 0
    rerender(<Amount value={900} resetKey="q" countChanges={false} />)
    expect(shown()).toBe('0 €')
  })

  it('a change mid-count continues from the intermediate number, without jumping back to 0', () => {
    const { rerender } = render(<Amount value={1000} resetKey="p" />)
    advance(DURATION / 2)
    const mid = Number.parseInt(shown()!)
    rerender(<Amount value={2000} resetKey="p" />)
    expect(Number.parseInt(shown()!)).toBe(mid)
    advance(DURATION * 2)
    expect(shown()).toBe('2000 €')
  })

  it('shows the final value at once under reduced motion', () => {
    setMotionPref('reduced')
    render(<Amount value={1000} />)
    expect(shown()).toBe('1000 €')
    expect(busy()).toBeNull()
  })

  it('jumps to the final value when reduced motion is switched on mid-count', () => {
    render(<Amount value={1000} />)
    advance(DURATION / 4)
    act(() => setMotionPref('reduced'))
    expect(shown()).toBe('1000 €')
    expect(busy()).toBeNull()
  })

  it('does not move a number that has focus (it is being read)', () => {
    const { rerender } = render(<Amount value={1000} resetKey="p" />)
    advance(DURATION * 2)
    act(() => screen.getByTestId('amount').focus())
    rerender(<Amount value={1500} resetKey="p" />)
    expect(shown()).toBe('1500 €')
  })

  it('stops the animation frame loop on unmount', () => {
    const cancel = vi.spyOn(window, 'cancelAnimationFrame')
    const { unmount } = render(<Amount value={1000} />)
    advance(DURATION / 4)
    unmount()
    expect(cancel).toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })
})
