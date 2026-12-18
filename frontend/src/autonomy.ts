/**
 * Autonomia: how long the money lasts without income (painel.md §4.1 J8, §4.7; #181, #182). One calculation
 * for every place that shows it: Visão geral › Geral today, Planear › Autonomia (#181) and Visão geral › Ano
 * later. It replaces the Análise's «Margem de segurança», which goes in #198.
 */
import type { AnalyticsMonth } from './api'

const ix = (y: number, m: number) => y * 12 + m - 1

/** The months the usual month comes from: [today − 12, today − 1], with regular expenses. */
function usualWindow(months: AnalyticsMonth[], todayIso: string): AnalyticsMonth[] {
  const now = ix(Number(todayIso.slice(0, 4)), Number(todayIso.slice(5, 7)))
  return months.filter((m) => {
    const i = ix(m.year, m.month)
    return i < now && i >= now - 12 && !m.is_future && m.expenses_regular > 0
  })
}

/**
 * The usual month of spending: the mean of the regular expenses of the months in [today − 12, today − 1]
 * that have any (fewer than 12 in a younger file). It does not need the current month in the file (on
 * 1 January the new year's sheets may not exist yet). Null without any such month.
 */
export function usualMonth(months: AnalyticsMonth[], todayIso: string): { value: number; months: number } | null {
  const window = usualWindow(months, todayIso)
  if (!window.length) return null
  return { value: window.reduce((s, m) => s + m.expenses_regular, 0) / window.length, months: window.length }
}

/** «Sem receitas, dava para N meses»: the Disponível and the savings over the usual month, in whole months
 *  (rounded down). Null without a Disponível or a usual month. */
export function runwayMonths(available: number | null, savings: number | null, usual: number | null): number | null {
  if (available == null || !usual || usual <= 0) return null
  return Math.max(0, Math.floor((available + (savings ?? 0)) / usual))
}

export const monthsText = (n: number) => `${n} ${n === 1 ? 'mês' : 'meses'}`

/** Where the months come from (owner, 2026-12-18): the runway over the reserve's parts (the Disponível, then each
 *  type of savings and investment account), each part's months by the largest remainder so they add up to the
 *  runway. The Disponível stays first; past `max` parts, the smallest join in «Restantes». */
export type RunwayPart = { key: string; label: string; value: number; months: number }
export function runwayParts(parts: { key: string; label: string; value: number }[], usual: number | null, max = 4): { total: number; parts: RunwayPart[] } | null {
  if (!usual || usual <= 0) return null
  const pos = parts.filter((p) => p.value > 0)
  const first = pos.find((p) => p.key === 'available')
  const sorted = pos.filter((p) => p !== first).sort((a, b) => b.value - a.value)
  const room = max - (first ? 1 : 0)
  const kept = sorted.length > room ? [...sorted.slice(0, room - 1), { key: 'rest', label: 'Restantes', value: sorted.slice(room - 1).reduce((s, p) => s + p.value, 0) }] : sorted
  const list = first ? [first, ...kept] : kept
  const sum = list.reduce((s, p) => s + p.value, 0)
  const total = Math.max(0, Math.floor(sum / usual))
  const exact = list.map((p) => (sum > 0 ? (p.value / sum) * total : 0))
  const months = exact.map(Math.floor)
  let left = total - months.reduce((s, m) => s + m, 0)
  for (const i of exact.map((e, i) => [e - Math.floor(e), i] as const).sort((a, b) => b[0] - a[0]).map(([, i]) => i)) {
    if (left <= 0) break
    months[i]++; left--
  }
  return { total, parts: list.map((p, i) => ({ ...p, months: months[i] })) }
}

/** Months of expenses the interval needs: with fewer, the standard deviation is not steady (cartoes-geral.md §4). */
export const RANGE_MIN_MONTHS = 6

const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length
/** Sample standard deviation (n − 1). */
const sd = (xs: number[]) => { const m = mean(xs); return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1)) }

/**
 * How much the autonomy varies with the spending, as an interval «entre X e Y meses» (cartoes-geral.md §4, owner
 * decision 3, 2026-12-18). R = the Disponível and the savings; u = the usual month (regular spending), over the
 * same months as usualMonth.
 * - Worst case: ⌊R / (u + σ_total)⌋, σ_total the sample standard deviation of the TOTAL spending of those months
 *   (regular + extraordinary): extraordinary spending only makes things worse.
 * - Best case: ⌊R / max(u − σ_regular, u/2)⌋: extraordinary spending cannot make a month cheaper, and u/2 keeps
 *   the ceiling sane.
 * lo ≤ ⌊R / u⌋ ≤ hi always. Null with fewer than RANGE_MIN_MONTHS months, or without R or u. Not «± X»: R / spending
 * is not linear, so the true interval is asymmetric.
 */
export function runwayRange(months: AnalyticsMonth[], todayIso: string, reserve: number | null): { lo: number; hi: number; months: number } | null {
  const window = usualWindow(months, todayIso)
  if (reserve == null || window.length < RANGE_MIN_MONTHS) return null
  const regular = window.map((m) => m.expenses_regular)
  const total = window.map((m) => m.expenses_regular + m.expenses_temporary)
  const u = mean(regular)
  if (u <= 0) return null
  const lo = Math.max(0, Math.floor(reserve / (u + sd(total))))
  const hi = Math.max(0, Math.floor(reserve / Math.max(u - sd(regular), u / 2)))
  return { lo, hi, months: window.length }
}

/** «entre 21 e 31 meses» (the plural follows the larger end). */
export const rangeText = (lo: number, hi: number) => `entre ${lo} e ${monthsText(hi)}`
export const RANGE_WHY = ', conforme as despesas variam'
/** The two ends are the same: the spending did not vary. */
export const RANGE_FLAT = 'Não muda com a variação das despesas.'
export const RANGE_FEW = `Ainda não há ${RANGE_MIN_MONTHS} meses de despesas para mostrar a variação.`
