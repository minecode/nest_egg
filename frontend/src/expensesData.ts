/**
 * Despesas (#221; painel.md §3.4, §4.3, owner decisions 43 and 44): the numbers and texts of «Mês a mês» and «Por
 * categoria», from the year's sheet (`/expenses/{ano}`: every cell and its items) and the engine's `/analytics` (every
 * month of every year, by category). Pure, so the tests can fix «today» (31 Dec / 1 Jan included).
 *
 * The reference is the forecast expense, never «o habitual» (decision 43; ADR-0006 decision 13):
 * - each category's forecast for a month is the Sumário's rule, the mean of the 12 months before it (categoryForecast);
 * - in the current month the reference is the one of Visão geral (expenseBasis, the Sumário's own forecast), so both
 *   pages show the same figures; the whole month counts, never a part of it in proportion to the days gone;
 * - «Ano até hoje» compares the closed months with the same months of the year before (closedMonths, as Visão geral ›
 *   Ano does).
 */
import { fmt, type Analytics, type ExpenseItem, type ExpensesDetail, type TimelineRow } from './api'
import { categoryForecast, expenseBasis } from './autonomy'
import { isUncategorised } from './incomplete'
import { dayOf, MONTHS_LONG, PACE_TOLERANCE, type PaceState } from './overviewData'
import { closedMonths } from './yearData'
import type { Grouping } from './paging'

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
type Section = 'regular' | 'temporaria'
type Row = ExpensesDetail['rows'][number]

/** The key of a category in `/analytics` (`by_category`). */
export const catKey = (section: Section, category: string) => `${section}|${category}`
/** The name of the extraordinary categories' group (glossário: «Extraordinária»). */
export const EXTRA_GROUP = 'Extraordinárias'
const groupName = (r: Pick<Row, 'section' | 'group'>) => (r.section === 'temporaria' ? EXTRA_GROUP : r.group ?? 'Sem grupo')

// ── the month ──

/** The month shown by default: the current month in the current year, December of a past year, January of a year to
 *  come. Coming from «Por completar» (`unnamed`), the latest month up to that one with expenses without a description. */
export function defaultMonth(d: ExpensesDetail, todayIso: string, unnamed = false): number {
  const t = dayOf(todayIso)
  const base = d.year === t.year ? t.month : d.year < t.year ? 12 : 1
  if (!unnamed) return base
  for (let m = base; m >= 1; m--) if (d.rows.some((r) => unnamedOf(r.months[String(m)]?.items) > 0)) return m
  return base
}

/** Coming from «Por completar» to categorise: the month of the entry chosen there (`at`), or else the latest one, up
 *  to the default month, with expenses in «Sem categoria». */
export function uncategorisedCell(d: ExpensesDetail, todayIso: string, at: number | null = null): { cat: string; section: Section; month: number } | null {
  const row = d.rows.find(isUncategorised)
  const has = (m: number) => !!row?.months[String(m)]?.items?.some((i) => i.amount)
  let m = at != null && has(at) ? at : defaultMonth(d, todayIso)
  while (m >= 1 && !has(m)) m--
  return row && m >= 1 ? { cat: row.category, section: row.section, month: m } : null
}

/** Items with an amount and no description (the ones «Por completar» counts). */
export const unnamedOf = (items: ExpenseItem[] | null | undefined) => (items ?? []).filter((i) => !i.note && i.amount).length

/** Each category's forecast for a month and their total (decision 43). `total` null: no forecast («Sem previsão»). */
export type Forecast = { byCategory: Record<string, number>; total: number | null }
export function monthForecast(a: Analytics, rows: TimelineRow[] | undefined, todayIso: string, year: number, month: number): Forecast {
  const t = dayOf(todayIso)
  if (year === t.year && month === t.month) {
    // the current month: Visão geral's reference (the Sumário's forecast, or the first month it still forecasts)
    const basis = expenseBasis(rows, todayIso)
    if (!basis || !(basis.value > 0)) return { byCategory: {}, total: null }
    return { byCategory: categoryForecast(a.months, basis).byCategory, total: basis.value }
  }
  const cf = categoryForecast(a.months, { year, month })
  if (!cf.months) return { byCategory: {}, total: null }
  const total = Object.values(cf.byCategory).reduce((s, v) => s + v, 0)
  return { byCategory: cf.byCategory, total: total > 0.004 ? total : null }
}

/** A row of the month's table: a group's name, or a category with its value, its forecast and the difference. */
export type MonthRow =
  | { kind: 'group'; key: string; name: string }
  | {
    kind: 'cat'; key: string; section: Section; group: string; category: string
    value: number; forecast: number | null; diff: number | null
    /** items without a description in this cell */
    unnamed: number
  }

/** The groups of the sheet in its order, the extraordinary categories last under «Extraordinárias». */
function grouped<T>(d: ExpensesDetail, cat: (r: Row) => T): (T | { kind: 'group'; key: string; name: string })[] {
  const out: (T | { kind: 'group'; key: string; name: string })[] = []
  let last: string | null = null
  for (const section of ['regular', 'temporaria'] as const) {
    for (const r of d.rows.filter((x) => x.section === section)) {
      const g = groupName(r)
      if (g !== last) { out.push({ kind: 'group', key: `g|${section}|${g}`, name: g }); last = g }
      out.push(cat(r))
    }
  }
  return out
}

/** Every category of the sheet for one month (an empty one too: the cell is where a new expense goes). */
export function monthRows(d: ExpensesDetail, month: number, f: Forecast): MonthRow[] {
  return grouped<MonthRow>(d, (r) => {
    const key = catKey(r.section, r.category)
    const cell = r.months[String(month)]
    const value = cell?.amount ?? 0
    const forecast = f.total == null ? null : f.byCategory[key] ?? 0
    return {
      kind: 'cat', key, section: r.section, group: groupName(r), category: r.category,
      value, forecast, diff: forecast == null ? null : value - forecast, unnamed: unnamedOf(cell?.items),
    }
  })
}

/** The group's name again at the top of a page that starts inside it (painel.md §4.3): for the month's table and the
 *  year grid. */
function rowGroups<T extends { kind: 'group'; key: string; name: string } | { kind: 'cat'; section: Section; group: string }>(): Grouping<T> {
  return {
    isHead: (r) => r.kind === 'group',
    continued: (r) => (r.kind === 'group' ? null : { kind: 'group', key: `g|${r.section}|${r.group}|cont`, name: `${r.group} (cont.)` } as T),
  }
}
export const monthRowGroups = rowGroups<MonthRow>()

/** The month's total against its forecast: the state within ±5 % (decision 14), else above or below. */
export type MonthTotal = { total: number; temporary: number; forecast: number | null; diff: number | null; state: PaceState | null }
export function monthTotal(d: ExpensesDetail, month: number, f: Forecast): MonthTotal {
  const sum = (section: Section) => d.rows.filter((r) => r.section === section).reduce((s, r) => s + (r.months[String(month)]?.amount ?? 0), 0)
  const temporary = sum('temporaria')
  const total = sum('regular') + temporary
  if (f.total == null) return { total, temporary, forecast: null, diff: null, state: null }
  const diff = total - f.total
  const state: PaceState = Math.abs(diff) <= f.total * PACE_TOLERANCE ? 'dentro' : diff > 0 ? 'acima' : 'abaixo'
  return { total, temporary, forecast: f.total, diff, state }
}

/** One expense of the month, for «Maiores de {mês}»: its cell and its index in the cell (what the panel edits). */
export type LargeItem = { key: string; section: Section; category: string; amount: number; note: string | null; date: string | null; index: number }
/** The month's expenses, the largest first (refunds and zeros left out). */
export function largest(d: ExpensesDetail, month: number): LargeItem[] {
  const out: LargeItem[] = []
  for (const r of d.rows) {
    (r.months[String(month)]?.items ?? []).forEach((it, index) => {
      if (it.amount > 0.004) {
        out.push({ key: `${r.section}|${r.category}|${index}`, section: r.section, category: r.category, amount: it.amount, note: it.note, date: it.date ?? null, index })
      }
    })
  }
  return out.sort((x, y) => y.amount - x.amount)
}

export const monthTableTitle = (month: number) => `Despesas de ${MONTHS_LONG[month - 1]}`
export const monthTotalTitle = (month: number) => `Total de ${MONTHS_LONG[month - 1]}`
export const largestTitle = (month: number) => `Maiores de ${MONTHS_LONG[month - 1]}`
export const monthName = (month: number, year: number) => `${cap(MONTHS_LONG[month - 1])} de ${year}`
/** Under the month's total: the extraordinary spending it includes (the same words as Visão geral's). */
export const totalFoot = (t: MonthTotal) => `Inclui ${fmt.eur(t.temporary > 0.004 ? t.temporary : 0)} de despesas extraordinárias.`
/** The forecast it is compared with, or why there is none. */
export const forecastLine = (t: MonthTotal) => (t.forecast == null ? 'Ainda não há despesa prevista para este mês.' : `Previsto: ${fmt.eur(t.forecast)}`)
/** A row's accessible name: the category, the month, the value and its forecast. */
export function rowName(r: Extract<MonthRow, { kind: 'cat' }>, month: number): string {
  const base = `${r.category}, ${MONTHS_LONG[month - 1]}: ${fmt.eur(r.value)}`
  const ref = r.forecast == null ? '' : `, previsto ${fmt.eur(r.forecast)}`
  return `${base}${ref}${r.unnamed ? `, ${r.unnamed} sem descrição` : ''}`
}
export const NO_LARGEST = 'Ainda não há despesas registadas neste mês.'

// ── the whole year ──

/** A row of the year grid: a group's name, or a category with its 12 months and its total. */
export type YearRow =
  | { kind: 'group'; key: string; name: string }
  | { kind: 'cat'; key: string; section: Section; group: string; category: string; months: (number | null)[]; total: number; unnamed: number[] }
export function yearRows(d: ExpensesDetail): YearRow[] {
  return grouped<YearRow>(d, (r) => ({
    kind: 'cat', key: catKey(r.section, r.category), section: r.section, group: groupName(r), category: r.category,
    months: Array.from({ length: 12 }, (_, i) => r.months[String(i + 1)]?.amount ?? null), total: r.total,
    unnamed: Array.from({ length: 12 }, (_, i) => unnamedOf(r.months[String(i + 1)]?.items)),
  }))
}
export const yearRowGroups = rowGroups<YearRow>()
/** The total of each month (every category, regular and extraordinary) and of the year. */
export function yearTotals(d: ExpensesDetail): { months: number[]; total: number } {
  const months = Array.from({ length: 12 }, (_, i) => d.rows.reduce((s, r) => s + (r.months[String(i + 1)]?.amount ?? 0), 0))
  return { months, total: months.reduce((s, v) => s + v, 0) }
}
/** The months shown: a window of `size` months that contains `month`, the window's first month as `start`. */
export function monthWindow(start: number, size: number): number[] {
  const n = Math.max(1, Math.min(12, size))
  const first = Math.max(1, Math.min(13 - n, start))
  return Array.from({ length: n }, (_, i) => first + i)
}

// ── by category ──

export type MoveMode = 'mes' | 'ano'
/** A regular category against its reference: this month's forecast, or the same months of the year before. */
export type Move = { key: string; category: string; group: string | null; now: number; ref: number; diff: number }
export type Moves = {
  mode: MoveMode
  rows: Move[]
  /** the months compared («ano»), or the current month («mes») */
  months: number[]
  /** why there is nothing to compare (no forecast, no closed month, no year before) */
  empty: string | null
}

/** The modes a year offers: «Este mês» only in the current year (a past year has no «este mês»). */
export const moveModes = (year: number, todayIso: string): MoveMode[] => (year === dayOf(todayIso).year ? ['mes', 'ano'] : ['ano'])

/**
 * «Categorias que mais mudaram» (painel.md §4.3, decision 43): every regular category, the largest difference first.
 * - «mes»: the current month's spending against the category's forecast (monthForecast), the whole month;
 * - «ano»: the closed months against the same months of the year before (the whole year for a past year).
 */
export function categoryMoves(a: Analytics, f: Forecast | null, year: number, todayIso: string, mode: MoveMode): Moves {
  const known = new Map(a.categories.map((c) => [c.key, c]))
  const isRegular = (k: string) => (known.get(k)?.section ?? k.split('|')[0]) === 'regular'
  const build = (now: Record<string, number>, ref: Record<string, number>) => [...new Set([...Object.keys(now), ...Object.keys(ref)])]
    .filter(isRegular)
    .map((key) => {
      const c = known.get(key)
      const n = now[key] ?? 0, r = ref[key] ?? 0
      return { key, category: c?.category ?? key.slice(key.indexOf('|') + 1), group: c?.group ?? null, now: n, ref: r, diff: n - r }
    })
    // a category that did not change is not among the ones that changed
    .filter((m) => Math.abs(m.diff) >= 0.005)
    .sort((x, y) => Math.abs(y.diff) - Math.abs(x.diff) || x.category.localeCompare(y.category, 'pt'))
  if (mode === 'mes') {
    const t = dayOf(todayIso)
    const cur = a.months.find((m) => m.year === t.year && m.month === t.month)
    if (!f || f.total == null) return { mode, rows: [], months: [t.month], empty: 'Ainda não há despesa prevista para este mês.' }
    return { mode, rows: build(cur?.by_category ?? {}, f.byCategory), months: [t.month], empty: null }
  }
  const months = closedMonths(a, year, todayIso)
  if (!months.length) {
    const hasBefore = a.months.some((m) => m.year === year - 1)
    return { mode, rows: [], months, empty: hasBefore ? `Ainda não há meses fechados de ${year} para comparar.` : `Ainda não há ${year - 1} no ficheiro para comparar.` }
  }
  const total = (y: number) => {
    const out: Record<string, number> = {}
    for (const m of months) for (const [k, v] of Object.entries(a.months.find((x) => x.year === y && x.month === m)?.by_category ?? {})) out[k] = (out[k] ?? 0) + v
    return out
  }
  return { mode, rows: build(total(year), total(year - 1)), months, empty: null }
}

/** What the rows are compared with, under the list. */
export function movesScope(m: Moves, year: number): string {
  if (m.mode === 'mes') return `${cap(MONTHS_LONG[m.months[0] - 1])}, face ao previsto de cada categoria.`
  const ms = m.months
  if (ms.length === 12) return `O ano todo, face a ${year - 1}.`
  if (ms.length === 1) return `${cap(MONTHS_LONG[ms[0] - 1])}, face ao mesmo mês de ${year - 1}.`
  return `De ${MONTHS_LONG[ms[0] - 1]} a ${MONTHS_LONG[ms.at(-1)! - 1]}, face aos mesmos meses de ${year - 1}.`
}
/** A row's reading: «Restauração: 120,00 €, mais 30,00 € do que o previsto (90,00 €)». */
export function moveName(m: Move, mode: MoveMode, year: number): string {
  const how = Math.abs(m.diff) < 0.005 ? (mode === 'mes' ? 'igual ao previsto' : `igual a ${year - 1}`)
    : `${m.diff > 0 ? 'mais' : 'menos'} ${fmt.eur(Math.abs(m.diff))} do que ${mode === 'mes' ? 'o previsto' : `em ${year - 1}`}`
  return `${m.category}: ${fmt.eur(m.now)}, ${how} (${fmt.eur(m.ref)})`
}

/** The year's regular spending: its total, and the mean of the months registered so far. */
export type RegularYear = { total: number; months: number; mean: number | null }
export function regularYear(d: ExpensesDetail, todayIso: string): RegularYear {
  const t = dayOf(todayIso)
  const upTo = d.year < t.year ? 12 : d.year === t.year ? t.month : 0
  const reg = d.rows.filter((r) => r.section === 'regular')
  const total = reg.reduce((s, r) => s + r.total, 0)
  const months = Array.from({ length: upTo }, (_, i) => i + 1).filter((m) => reg.some((r) => (r.months[String(m)]?.amount ?? 0) > 0.004)).length
  return { total, months, mean: months ? total / months : null }
}
export const regularFoot = (r: RegularYear) =>
  r.mean == null ? 'Ainda não há despesas regulares registadas.' : `Média de ${fmt.eur(r.mean)} por mês (${r.months} ${r.months === 1 ? 'mês' : 'meses'}).`

/** The year's extraordinary categories with their totals, the largest first, and the sum. */
export function extraordinaryYear(d: ExpensesDetail): { total: number; rows: { key: string; category: string; total: number }[] } {
  const rows = d.rows.filter((r) => r.section === 'temporaria' && r.total > 0.004)
    .map((r) => ({ key: catKey(r.section, r.category), category: r.category, total: r.total })).sort((x, y) => y.total - x.total)
  return { total: rows.reduce((s, r) => s + r.total, 0), rows }
}

// ── all the categories (detail page) ──

export type CategorySort = 'valor' | 'nome' | 'diferenca'
export type CategoryLine = {
  key: string; section: Section; group: string; category: string
  total: number; share: number | null; months: (number | null)[]
  /** the year before, whole (null: not in the file) */
  before: number | null
  diff: number | null
}
/** Every category of the year (regular and extraordinary), with its share of the section's total, its 12 months and
 *  the year before; filtered by `query` (name or group, accents ignored) and sorted. */
export function categoryLines(d: ExpensesDetail, a: Analytics | null, query: string, sort: CategorySort): CategoryLine[] {
  const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  const q = fold(query.trim())
  const prevMonths = a?.months.filter((m) => m.year === d.year - 1) ?? []
  const sectionTotal = (s: Section) => d.rows.filter((r) => r.section === s).reduce((t, r) => t + r.total, 0)
  const totals = { regular: sectionTotal('regular'), temporaria: sectionTotal('temporaria') }
  const lines = d.rows.map((r) => {
    const key = catKey(r.section, r.category)
    const before = prevMonths.length ? prevMonths.reduce((s, m) => s + (m.by_category[key] ?? 0), 0) : null
    return {
      key, section: r.section, group: groupName(r), category: r.category, total: r.total,
      share: totals[r.section] > 0.004 ? r.total / totals[r.section] : null,
      months: Array.from({ length: 12 }, (_, i) => r.months[String(i + 1)]?.amount ?? null),
      before, diff: before == null ? null : r.total - before,
    }
  }).filter((l) => !q || fold(l.category).includes(q) || fold(l.group).includes(q))
  const by: Record<CategorySort, (x: CategoryLine, y: CategoryLine) => number> = {
    valor: (x, y) => y.total - x.total,
    nome: (x, y) => x.category.localeCompare(y.category, 'pt'),
    diferenca: (x, y) => Math.abs(y.diff ?? 0) - Math.abs(x.diff ?? 0),
  }
  return lines.sort((x, y) => by[sort](x, y) || x.category.localeCompare(y.category, 'pt'))
}
