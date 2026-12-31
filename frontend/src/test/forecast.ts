import type { Analytics, AnalyticsMonth, MonthForecast } from '../api'

const ix = (m: { year: number; month: number }) => m.year * 12 + m.month - 1

/** The engine's `forecast` for invented months: for each month, and the one after the last, the mean of the 12 before
 *  it. Only a stand-in: the rule itself (the months to come, the current one, the months before the first expense) is
 *  the engine's, tested in backend/tests/test_forecast.py. */
export function forecastOf(months: AnalyticsMonth[]): MonthForecast[] {
  if (!months.length) return []
  const last = Math.max(...months.map(ix))
  return [...months.map(ix), last + 1].sort((a, b) => a - b).flatMap((at) => {
    const window = months.filter((m) => ix(m) < at && ix(m) >= at - 12)
    const by: Record<string, number> = {}
    for (const m of window) for (const [k, v] of Object.entries(m.by_category)) by[k] = (by[k] ?? 0) + v
    for (const k of Object.keys(by)) by[k] /= window.length
    const total = Object.values(by).reduce((s, v) => s + v, 0)
    return total > 0.004 ? [{ year: Math.floor(at / 12), month: (at % 12) + 1, months: window.length, total, by_category: by }] : []
  })
}

/** An invented answer with its forecast. `total`: another total for the current month's forecast (its categories stay);
 *  null: no forecast at all. */
export function withForecast(a: Omit<Analytics, 'forecast'>, total?: number | null): Analytics {
  if (total === null) return { ...a, forecast: [] }
  const year = Number(a.today.slice(0, 4)), month = Number(a.today.slice(5, 7))
  const forecast = forecastOf(a.months)
  if (total === undefined) return { ...a, forecast }
  const own = forecast.find((f) => f.year === year && f.month === month) ?? { year, month, months: 0, by_category: {} }
  const at = ix({ year, month })
  return { ...a, forecast: [...forecast.filter((f) => ix(f) < at), { ...own, total }, ...forecast.filter((f) => ix(f) > at)] }
}
