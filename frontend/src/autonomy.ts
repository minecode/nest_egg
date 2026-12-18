/**
 * Autonomia: how long the money lasts without income (painel.md §4.1 J8, §4.7; #181, #182). One calculation
 * for every place that shows it: Visão geral › Geral today, Planear › Autonomia (#181) and Visão geral › Ano
 * later. It replaces the Análise's «Margem de segurança», which goes in #198.
 */
import type { AnalyticsMonth } from './api'

const ix = (y: number, m: number) => y * 12 + m - 1

/**
 * The usual month of spending: the mean of the regular expenses of the months in [today − 12, today − 1]
 * that have any (fewer than 12 in a younger file). It does not need the current month in the file (on
 * 1 January the new year's sheets may not exist yet). Null without any such month.
 */
export function usualMonth(months: AnalyticsMonth[], todayIso: string): { value: number; months: number } | null {
  const now = ix(Number(todayIso.slice(0, 4)), Number(todayIso.slice(5, 7)))
  const window = months.filter((m) => {
    const i = ix(m.year, m.month)
    return i < now && i >= now - 12 && !m.is_future && m.expenses_regular > 0
  })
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
