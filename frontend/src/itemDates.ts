import { MONTH_SHORT, type ExpensesDetail } from './api'

/** Dates of expense and «Outras receitas» items (#189, ADR-0006). The engine sends each item's `date`
 *  (ISO, or null) apart from its note; these helpers order and format them for the lists. */

const pad = (n: number) => String(n).padStart(2, '0')

/** The first and last day of a month, as the native date input wants them (YYYY-MM-DD). */
export function monthBounds(year: number, month: number): { min: string; max: string } {
  const last = new Date(year, month, 0).getDate()
  return { min: `${year}-${pad(month)}-01`, max: `${year}-${pad(month)}-${pad(last)}` }
}

export const inMonth = (iso: string, year: number, month: number) => iso.slice(0, 7) === `${year}-${pad(month)}`

/** «3 dez» (voz.md: short dates in tables and lists). */
export const dayMonth = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTH_SHORT[Number(iso.slice(5, 7)) - 1]}`

/** The dated items in date order (stable: same day keeps the sheet's order) and the undated ones apart,
 *  in the sheet's order. Undated items are never counted as day 1 (ADR-0006). */
export function splitByDate<T extends { date?: string | null }>(items: T[], order: 'asc' | 'desc' = 'asc'): { dated: T[]; undated: T[] } {
  const dated = items.filter((i) => !!i.date)
  const sign = order === 'asc' ? 1 : -1
  dated.sort((a, b) => sign * a.date!.localeCompare(b.date!))
  return { dated, undated: items.filter((i) => !i.date) }
}

/** The most recent date of the expenses recorded in a month, up to today; null when none of them has a
 *  date (the header then keeps «Despesas de {mês}»). */
export function lastExpenseDate(detail: ExpensesDetail | undefined, year: number, month: number, todayIso: string): string | null {
  if (!detail || detail.year !== year) return null
  let last: string | null = null
  // only days of this month: the column may hold a date of the month next door (±1, e.g. 31 Dec in January)
  const ym = `${year}-${String(month).padStart(2, '0')}`
  for (const r of detail.rows) {
    for (const i of r.months[String(month)]?.items ?? []) {
      if (i.date && i.date.startsWith(ym) && i.date <= todayIso && (!last || i.date > last)) last = i.date
    }
  }
  return last
}

/** The answer of a move whose date did not fit the new month (owner decision 3, ADR-0006). */
export const DATE_CLEARED = 'A data foi retirada porque não é do mês novo.'
export const dateClearedNote = (r: { date_cleared?: unknown }) => (r.date_cleared ? ` · ${DATE_CLEARED}` : '')
