/**
 * Visão geral › Ano (#198; painel.md §4.2, IA-1): the numbers and texts of the year page, from the engine's
 * `/analytics` (every month of every year). Pure, so the tests can fix «today» (31 Dec / 1 Jan included).
 *
 * Three questions, always against the year before:
 * 1. How is the year going? Receitas, Despesas and the Saldo of the whole year. The months still to come count the
 *    forecast: the expected income (the payslips, already in `income` for a future month) and the Sumário's forecast
 *    expense (ADR-0006 decisions 9 and 13: `despesa_total_prevista_mensal`, extraordinary included, so the card
 *    shows the TOTAL of the expenses and the Saldo adds up). The current month counts at least its forecast and the
 *    income it still expects. Without the forecast of a month still to come there is no other estimate: «Sem
 *    previsão».
 * 2. What changed? The saldo against the year before, the regular categories that rose and fell most over the months
 *    both years have closed, and the extraordinary spending apart.
 * 3. How will the year end? Each month (forecast months hatched) or the running saldo against the year before.
 */
import { fmt, MONTH_SHORT, type Analytics, type AnalyticsMonth } from './api'
import { dayOf, MONTHS_LONG, riseThreshold } from './overviewData'

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** One month of a year, as it counts for the year's figures. */
export type YearMonth = {
  month: number
  /** the file has this month (else every value is 0) */
  present: boolean
  income: number
  /** the month's total expense: registered, or its forecast for the current month and the months to come */
  expenses: number
  /** the registered extraordinary expenses (a forecast has no split) */
  temporary: number
  /** counted with the forecast: the current month and the months to come */
  projected: boolean
  /** a month to come (or the current one) without the Sumário's forecast: its expense is only what is registered */
  noForecast: boolean
}

export type YearFigures = {
  year: number
  months: YearMonth[]
  /** how many months the file has for this year */
  present: number
  income: number
  expenses: number
  temporary: number
  balance: number
  rate: number | null
  /** income of the past and current months still to be received (part of `income`, which counts what is expected) */
  pending: number
  /** months counted with the forecast */
  projected: number
  /** a month still to come has no forecast: the expenses and the saldo are not shown */
  noForecast: boolean
}

const monthOf = (a: Analytics, year: number, month: number) => a.months.find((m) => m.year === year && m.month === month)

function monthValue(m: AnalyticsMonth | undefined, month: number): YearMonth {
  if (!m) return { month, present: false, income: 0, expenses: 0, temporary: 0, projected: false, noForecast: false }
  const f = m.expenses_forecast_avg
  // the income expected, received or not (what is still to be received is said under the number: `pending`); a
  // future month's `income` is already its forecast
  const income = m.is_future ? m.income : Math.max(m.income, m.income_expected)
  if (!m.is_future && !m.is_current) {
    return { month, present: true, income, expenses: m.expenses, temporary: m.expenses_temporary, projected: false, noForecast: false }
  }
  // the current month and the months to come: at least the Sumário's forecast expense (it repeats the registered
  // total once there is one)
  return {
    month, present: true, income, expenses: f != null ? Math.max(m.expenses, f) : m.expenses,
    temporary: m.expenses_temporary, projected: true, noForecast: f == null,
  }
}

/** The figures of `year`, or null when the file has none of its months. */
export function yearFigures(a: Analytics, year: number): YearFigures | null {
  const months = Array.from({ length: 12 }, (_, i) => monthValue(monthOf(a, year, i + 1), i + 1))
  const present = months.filter((m) => m.present)
  if (!present.length) return null
  const sum = (k: 'income' | 'expenses' | 'temporary') => present.reduce((s, m) => s + m[k], 0)
  const income = sum('income'), expenses = sum('expenses')
  const pending = a.months.filter((m) => m.year === year && !m.is_future).reduce((s, m) => s + Math.max(0, m.income_expected - m.income), 0)
  return {
    year, months, present: present.length, income, expenses, temporary: sum('temporary'),
    balance: income - expenses, rate: income > 0 ? (income - expenses) / income : null, pending,
    projected: present.filter((m) => m.projected).length, noForecast: present.some((m) => m.noForecast),
  }
}

/** The year before, to compare with: only when the file has its 12 months (a part of a year would compare badly). */
export type Previous = { kind: 'ok'; f: YearFigures } | { kind: 'none' } | { kind: 'partial'; months: number }
export function previousYear(a: Analytics, year: number): Previous {
  const f = yearFigures(a, year - 1)
  if (!f) return { kind: 'none' }
  return f.present < 12 ? { kind: 'partial', months: f.present } : { kind: 'ok', f }
}

// ── the three numbers ──

/** «RECEITAS EM 2026», «DESPESAS EM 2026», «SALDO PREVISTO EM 2026» (decision 18) or «SALDO EM 2025» for a year
 *  already closed. Short uppercase titles (owner, 2026-12-18): the CSS writes them in capitals. */
export const incomeLabel = (year: number) => `Receitas em ${year}`
export const expensesLabel = (year: number) => `Despesas em ${year}`
export const balanceLabel = (f: Pick<YearFigures, 'year' | 'projected'>) => (f.projected ? `Saldo previsto em ${f.year}` : `Saldo em ${f.year}`)

/** «+1 234,56 € do que em 2025» / «−20,00 € do que em 2025» / «Igual a 2025». */
export const deltaText = (diff: number, prev: number) => (Math.abs(diff) < 0.005 ? `Igual a ${prev}` : `${fmt.eurSigned(diff)} do que em ${prev}`)
/** Why there is no comparison: the year before is not in the file, or only a part of it. */
export function noCompareText(p: Previous, year: number): string {
  return p.kind === 'partial'
    ? `${year - 1} só tem ${p.months} ${p.months === 1 ? 'mês' : 'meses'} no ficheiro: sem comparação.`
    : `Ainda não há ${year - 1} no ficheiro para comparar.`
}
/** Under Receitas: what is still to be received, or that the months to come are expected. */
export function incomeFoot(f: YearFigures): string | null {
  if (f.pending > 0.004) return `Inclui ${fmt.eur(f.pending)} por receber.`
  const first = f.months.find((m) => m.present && m.projected)
  if (!first) return null
  return first.month === 12 ? 'Dezembro com o previsto.' : `De ${MONTH_SHORT[first.month - 1]} a dez com o previsto.`
}
/** Under Despesas: the extraordinary spending it includes (the same words as the month card's). */
export const expensesFoot = (f: YearFigures) => `Inclui ${fmt.eur(f.temporary > 0.004 ? f.temporary : 0)} de despesas extraordinárias.`
/** Under the Saldo: the savings rate, and the year before's. */
export function rateFoot(f: YearFigures, p: Previous): string {
  const now = `Taxa de poupança: ${fmt.pct(f.rate)}`
  return p.kind === 'ok' ? `${now} (${p.f.year}: ${fmt.pct(p.f.rate)})` : now
}
/** Without the forecast of a month still to come (ADR-0006 decision 13): no other estimate. */
export const NO_YEAR_FORECAST = 'Ainda não há despesa prevista para os meses que faltam.'
/** The file has none of the year's months. */
export const noYearData = (year: number) => `Ainda não há dados de ${year}.`

// ── what changed ──

export type CategoryChange = { key: string; category: string; now: number; before: number; diff: number }
export type Changes = {
  /** the months compared (both years have them, and they are closed); empty: nothing to compare yet */
  months: number[]
  rises: CategoryChange[]
  falls: CategoryChange[]
  /** the year's extraordinary spending (every month registered so far) and its largest categories */
  temporary: number
  extraordinary: CategoryChange[]
}
/** How many categories each sentence names (painel.md §4.2: «as 2 categorias que mais subiram»). */
export const CHANGES = 2

/** The months of `year` that are closed (every month of a past year; up to the month before today in the current year;
 *  none in a year still to come) and that the file has in both `year` and the year before. */
export function closedMonths(a: Analytics, year: number, todayIso: string): number[] {
  const today = dayOf(todayIso)
  const last = year < today.year ? 12 : year === today.year ? today.month - 1 : 0
  return Array.from({ length: last }, (_, i) => i + 1).filter((m) => monthOf(a, year, m) && monthOf(a, year - 1, m))
}

/**
 * The regular categories that changed most against the year before, over the months both years have and that are
 * closed: every month of a past year; up to the month before today in the current year (a month still running would
 * look cheap); none in a year still to come. Only past the threshold of the month card (max(10 €, 5 %) of the
 * category's value the year before).
 */
export function categoryChanges(a: Analytics, year: number, todayIso: string): Changes {
  const months = closedMonths(a, year, todayIso)
  const known = new Map(a.categories.map((c) => [c.key, c]))
  const nameOf = (key: string) => known.get(key)?.category ?? key.slice(key.indexOf('|') + 1)
  const isExtra = (key: string) => (known.get(key)?.section ?? key.split('|')[0]) === 'temporaria'
  const total = (y: number, ms: number[]) => {
    const out: Record<string, number> = {}
    for (const m of ms) for (const [k, v] of Object.entries(monthOf(a, y, m)?.by_category ?? {})) out[k] = (out[k] ?? 0) + v
    return out
  }
  const now = total(year, months), before = total(year - 1, months)
  const changes = [...new Set([...Object.keys(now), ...Object.keys(before)])].filter((k) => !isExtra(k)).map((key) => ({
    key, category: nameOf(key), now: now[key] ?? 0, before: before[key] ?? 0, diff: (now[key] ?? 0) - (before[key] ?? 0),
  }))
  const rises = changes.filter((c) => c.diff >= riseThreshold(c.before)).sort((x, y) => y.diff - x.diff).slice(0, CHANGES)
  const falls = changes.filter((c) => c.diff <= -riseThreshold(c.before)).sort((x, y) => x.diff - y.diff).slice(0, CHANGES)
  // the extraordinary spending of the year so far (registered, every month the file has)
  const all = total(year, a.months.filter((m) => m.year === year).map((m) => m.month))
  const extraordinary = Object.entries(all).filter(([k, v]) => isExtra(k) && v > 0.004)
    .map(([key, v]) => ({ key, category: nameOf(key), now: v, before: 0, diff: v })).sort((x, y) => y.now - x.now)
  return { months, rises, falls, temporary: extraordinary.reduce((s, c) => s + c.now, 0), extraordinary }
}

/** «Poupaste mais 1 200,00 € do que em 2025.»; with months counted with the forecast, «Com a previsão, poupas …». */
export function savedSentence(diff: number, prev: number, projected: boolean): string {
  const same = Math.abs(diff) < 0.005
  const how = same ? 'o mesmo' : `${diff > 0 ? 'mais' : 'menos'} ${fmt.eur(Math.abs(diff))} do`
  return projected ? `Com a previsão, poupas ${how} que em ${prev}.` : `Poupaste ${how} que em ${prev}.`
}
/** The months the categories were compared over: «De jan a nov, face aos mesmos meses de 2025.» */
export function changesScope(months: number[], year: number): string {
  if (!months.length) return `Ainda não há meses fechados de ${year} para comparar as categorias.`
  const from = MONTH_SHORT[months[0] - 1], to = MONTH_SHORT[months.at(-1)! - 1]
  const span = months.length === 12 ? 'O ano todo' : months.length === 1 ? cap(MONTHS_LONG[months[0] - 1]) : `De ${from} a ${to}`
  return `${span}, face ${months.length === 1 ? 'ao mesmo mês' : 'aos mesmos meses'} de ${year - 1}.`
}
export const NO_RISE = 'Nenhuma categoria subiu.'
export const NO_FALL = 'Nenhuma categoria desceu.'
export const noExtraordinary = (year: number) => `Sem despesas extraordinárias em ${year}.`

// ── how the year will end ──

/** The running saldo of a year, month by month (null where the file has no month). */
export function cumulative(f: YearFigures | null): (number | null)[] {
  let acc = 0
  return Array.from({ length: 12 }, (_, i) => {
    const m = f?.months[i]
    if (!m?.present) return null
    acc += m.income - m.expenses
    return acc
  })
}

/** The side panel of a month: «Abril de 2026». */
export const monthPanelTitle = (month: number, year: number) => `${cap(MONTHS_LONG[month - 1])} de ${year}`
/** The month button's accessible name (it contains the visible «abr»). */
export const monthButtonName = (month: number, year: number) => `Ver ${MONTHS_LONG[month - 1]} de ${year}`
