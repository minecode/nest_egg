import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { localDay, useNewDay } from './newDay'

function Page({ ws }: { ws: string | null }) {
  useNewDay(ws)
  return <><form><input aria-label="Valor" /></form><button type="button">Fora</button></>
}
function open(ws: string | null = 'w1') {
  const qc = new QueryClient()
  const asked = vi.spyOn(qc, 'invalidateQueries').mockResolvedValue()
  const tree = (w: string | null) => <QueryClientProvider client={qc}><Page ws={w} /></QueryClientProvider>
  const { unmount, getByRole } = render(tree(ws))
  return { asked, unmount, getByRole }
}

describe('a page left open across midnight (#120)', () => {
  beforeEach(() => { vi.useFakeTimers({ now: new Date(2026, 11, 31, 23, 40) }) })
  afterEach(() => { vi.useRealTimers() })

  it('the day is the device\'s own, not UTC\'s', () => {
    // 22:00 on 31 December in New York is already 1 January in UTC; 00:30 on 1 January in Helsinki is still 31 December
    for (const [tz, at, day] of [['America/New_York', '2027-01-01T03:00:00Z', '2026-12-31'], ['Europe/Helsinki', '2026-12-31T22:30:00Z', '2027-01-01']] as const) {
      vi.stubEnv('TZ', tz)
      expect(localDay(new Date(at))).toBe(day)
    }
    vi.unstubAllEnvs()
  })

  it('asks for everything of the file again as soon as the day changes, once', () => {
    const { asked } = open()
    vi.advanceTimersByTime(20 * 60_000 - 1)
    expect(asked).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1_000)
    expect(asked).toHaveBeenCalledTimes(1)
    expect(asked).toHaveBeenCalledWith({ queryKey: ['w1'] })
    vi.advanceTimersByTime(60 * 60_000)
    expect(asked).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(24 * 60 * 60_000)
    expect(asked).toHaveBeenCalledTimes(2)
  })

  it('a computer that slept through midnight: within a minute of waking up', () => {
    const { asked } = open()
    vi.setSystemTime(new Date(2027, 0, 1, 9, 0)) // the clock moved, the timers did not
    vi.advanceTimersByTime(60_000)
    expect(asked).toHaveBeenCalledTimes(1)
  })

  it('not while someone is in a form: once they leave it', () => {
    const { asked, getByRole } = open()
    getByRole('textbox', { name: 'Valor' }).focus()
    vi.advanceTimersByTime(30 * 60_000)
    expect(asked).not.toHaveBeenCalled()
    getByRole('button', { name: 'Fora' }).focus()
    vi.advanceTimersByTime(60_000)
    expect(asked).toHaveBeenCalledTimes(1)
  })

  it('nothing to ask without a file open, nor after the page is gone', () => {
    const none = open(null)
    const gone = open()
    gone.unmount()
    vi.advanceTimersByTime(60 * 60_000)
    expect(none.asked).not.toHaveBeenCalled()
    expect(gone.asked).not.toHaveBeenCalled()
  })
})
