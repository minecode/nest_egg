/**
 * Visão geral › Geral (#197; painel.md §4.1): the numbers and texts of the no-scroll overview, derived
 * from the engine's answers (timeline, analytics, summary, goals). Pure, so unit tests can fix «today»
 * (31 Dec / 1 Jan included).
 */
import { fmt, MONTH_SHORT, type Analytics, type AnalyticsMonth, type Goal, type Summary, type Timeline, type TimelineRow } from './api'
import { goalPlan } from './goalPlan'
import { GOAL_STATE_ORDER, goalState, type GoalState } from './goalText'

export const MONTHS_LONG = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** Day, month and year of the engine's today ('YYYY-MM-DD'), as a calendar date (never through `new Date`,
 *  which reads it as UTC). */
export function dayOf(todayIso: string): { year: number; month: number; day: number; daysInMonth: number } {
  const [y, m, d] = todayIso.slice(0, 10).split('-').map(Number)
  return { year: y, month: m, day: d, daysInMonth: new Date(y, m, 0).getDate() }
}

const ix = (y: number, m: number) => y * 12 + m - 1

/** Months the file really has: the app's own projection after the end of the Sumário (`extrapolated`,
 *  projection.extend) never feeds a figure of the overview. */
export const realRows = (t: Timeline) => t.rows.filter((r) => !r.extrapolated)

// ── Disponível agora ──

export type AvailableNow = {
  value: number; delta: number | null; year: number; month: number
  /** false when the file has no Disponível for the current month: the value is of an earlier month (say which) */
  current: boolean
  /** the savings of the same month (for Autonomia) */
  savings: number | null
}

/** The main account's «Disponível» this month (decision 21: one value from the workbook) and its change
 *  since the start of the month (the end of the previous month, across the turn of the year). Only months
 *  the file really has: without the current one (e.g. 1 January before the new year is prepared) it is the
 *  last real month up to today, marked as such. */
export function availableNow(t: Timeline): AvailableNow | null {
  const { year, month } = dayOf(t.today)
  const now = ix(year, month)
  const rows = realRows(t).filter((r) => r.available != null && ix(r.year, r.month) <= now)
  const row = rows.at(-1)
  if (!row) return null
  const at = ix(row.year, row.month)
  const prev = rows.find((r) => ix(r.year, r.month) === at - 1)
  return {
    value: row.available!, delta: prev ? row.available! - prev.available! : null, year: row.year, month: row.month,
    current: at === now, savings: row.savings,
  }
}

/** «Valor de dezembro de 2026.»: the Disponível shown is not of the current month. */
export const availableOf = (year: number, month: number) => `Valor de ${MONTHS_LONG[month - 1]} de ${year}.`

export const sinceMonthStart = (delta: number) => `${fmt.eurSigned(delta)} desde o início do mês`

// ── Património ──

export type NetWorth = { value: number; delta12: number | null; series: TimelineRow[]; year: number; month: number }

/** Net worth now, its change in 12 months and the last 13 points (12 months back to now) for the line. */
export function netWorth(t: Timeline): NetWorth | null {
  const { year, month } = dayOf(t.today)
  const past = realRows(t).filter((r) => r.total != null && ix(r.year, r.month) <= ix(year, month))
  const now = past.at(-1)
  if (!now || now.total == null) return null
  const at = ix(now.year, now.month)
  const ago = past.find((r) => ix(r.year, r.month) === at - 12)
  return {
    value: now.total, delta12: ago?.total != null ? now.total - ago.total : null,
    series: past.filter((r) => ix(r.year, r.month) >= at - 12), year: now.year, month: now.month,
  }
}

export const in12Months = (delta: number) => `${fmt.eurSigned(delta)} em 12 meses`

/** The line's accessible reading: «Património de dez 2025 a dez 2026: de 70 000 € a 78 493 €». */
export function sparkLabel(series: TimelineRow[]): string {
  const a = series[0], b = series.at(-1)!
  return `Património de ${MONTH_SHORT[a.month - 1]} ${a.year} a ${MONTH_SHORT[b.month - 1]} ${b.year}: de ${fmt.eur(a.total)} a ${fmt.eur(b.total)}`
}

// ── {Mês} até agora ──

export type PaceState = 'dentro' | 'acima' | 'abaixo'
export const PACE_TEXT: Record<PaceState, string> = { dentro: 'Dentro do habitual', acima: 'Acima do habitual', abaixo: 'Abaixo do habitual' }
/** ±5 % of the habitual (owner decision 14). */
export const PACE_TOLERANCE = 0.05

export type CategoryPace = { key: string; category: string; group: string | null; spent: number; habitual: number; diff: number }
export type MonthPace = {
  year: number; month: number; day: number
  /** regular expenses registered this month (the extraordinary ones apart) */
  spent: number
  /** extraordinary expenses this month (painel.md §4.1; #200): shown apart, never in the habitual */
  temporary: number
  /** the month's extraordinary categories with an amount, largest first */
  extraordinary: { key: string; category: string; spent: number }[]
  /** the habitual month: mean of the regular expenses of the last 12 months with expenses; null without history */
  habitual: number | null
  /** how many months the habitual comes from */
  months: number
  state: PaceState | null
  /** spent − habitual */
  diff: number | null
  categories: CategoryPace[]
  /** the regular category furthest above its habitual, past the threshold (riseThreshold), never with «abaixo» */
  rise: CategoryPace | null
}

/** The category sentence shows from max(10 €, 5 % of the habitual month) (cartao-mes.md R4, owner decision
 *  2026-12-18): the 5 % repeat the ±5 % of «Dentro do habitual» (decision 14). */
export const riseThreshold = (habitual: number) => Math.max(10, PACE_TOLERANCE * habitual)

/**
 * The month so far against «o habitual» (painel.md §4.1, §7.3, decisions 11, 14 and 20).
 * - The habitual of a category is its mean over the last 12 months before this one that have regular
 *   expenses (fewer when the file is younger; none → no comparison).
 * - Owner decision 2026-12-18 (painel.md §7.3): the habitual up to today is the **whole** habitual month;
 *   no category is counted in proportion to the days gone. A month still running therefore tends to sit
 *   below it: the card says so when it does (MONTH_NOT_OVER).
 * - The state is «Dentro do habitual» within ±5 % of the habitual, else above or below.
 */
export function monthPace(a: Analytics, todayIso: string): MonthPace | null {
  const { year, month, day } = dayOf(todayIso)
  const cur = a.months.find((m) => m.year === year && m.month === month)
  if (!cur) return null
  const now = ix(year, month)
  const window: AnalyticsMonth[] = a.months.filter((m) => {
    const i = ix(m.year, m.month)
    return i < now && i >= now - 12 && !m.is_future && m.expenses_regular > 0
  })
  const n = window.length
  const categories: CategoryPace[] = a.categories.filter((c) => c.section === 'regular').map((c) => {
    const habitual = n ? window.reduce((s, m) => s + (m.by_category[c.key] ?? 0), 0) / n : 0
    const spent = cur.by_category[c.key] ?? 0
    return { key: c.key, category: c.category, group: c.group, spent, habitual, diff: spent - habitual }
  }).filter((c) => c.spent > 0.004 || c.habitual > 0.004)
  const spent = cur.expenses_regular
  const habitual = n ? categories.reduce((s, c) => s + c.habitual, 0) : null
  const diff = habitual != null ? spent - habitual : null
  const state: PaceState | null = habitual == null || habitual <= 0 ? null
    : Math.abs(diff!) <= habitual * PACE_TOLERANCE ? 'dentro' : diff! > 0 ? 'acima' : 'abaixo'
  // with «abaixo» the explanation's place is the note that the month has not ended (cartao-mes.md R3, R4)
  const rise = habitual != null && state !== 'abaixo'
    ? categories.filter((c) => c.diff >= riseThreshold(habitual)).sort((x, y) => y.diff - x.diff)[0] ?? null
    : null
  return {
    year, month, day, spent, temporary: cur.expenses_temporary, extraordinary: extraordinaryOf(a, cur), habitual, months: n, state, diff,
    categories: categories.sort((x, y) => y.diff - x.diff), rise,
  }
}

/** The month's extraordinary categories («Extraordinária», glossário): every `temporaria|…` amount of the
 *  month, named from the file's categories (or from the key, for one the list does not have yet). */
function extraordinaryOf(a: Analytics, cur: AnalyticsMonth): MonthPace['extraordinary'] {
  const names = new Map(a.categories.map((c) => [c.key, c.category]))
  return Object.entries(cur.by_category)
    .filter(([k, v]) => k.startsWith('temporaria|') && Math.abs(v) > 0.004)
    .map(([key, spent]) => ({ key, category: names.get(key) ?? key.slice('temporaria|'.length), spent }))
    .sort((x, y) => y.spent - x.spent)
}

/** The month's total expense, regular + extraordinary (owner, #200). Only the regular part is compared with
 *  the habitual. */
export const monthTotal = (p: Pick<MonthPace, 'spent' | 'temporary'>) => p.spent + p.temporary
/** «Dezembro até agora». */
export const monthTitle = (month: number) => `${cap(MONTHS_LONG[month - 1])} até agora`
/** «até 17 dez» (the current month in a list of months). */
export const untilDay = (day: number, month: number) => `até ${day} ${MONTH_SHORT[month - 1]}`
/** On the card, only when the month is below the habitual (owner decision 2026-12-18, point 4): the
 *  comparison is with a whole month, and this one has not ended. */
export const MONTH_NOT_OVER = 'O mês ainda não acabou e o mês habitual é um mês completo.'
/** The state and the explanation without any earlier month to compare with. */
export const NO_COMPARISON = 'Sem comparação'
export const NO_HISTORY = 'Ainda não há meses anteriores para comparar.'
/** The line under the regular spending (cartao-mes.md option B, R6). */
export const extraLine = (temporary: number) =>
  `+ ${temporary > 0.004 ? `${fmt.eur(temporary)} de extraordinárias` : `${fmt.eur(0)} de extraordinárias`}`
/** The name of the comparison box (option B): «Regulares face ao mês habitual de 683,38 €». */
export const compareTitle = (habitual: number | null) =>
  habitual != null ? `Regulares face ao mês habitual de ${fmt.eur(habitual)}` : 'Regulares face ao mês habitual'
/** The bar's accessible name (cartao-mes.md §7). */
export const paceReading = (spent: number, habitual: number) =>
  `Despesas regulares: ${fmt.eur(spent)}, face ao mês habitual de ${fmt.eur(habitual)}`

/** What the single explanation place next to the state says (cartao-mes.md R3): the note that the month has
 *  not ended with «abaixo»; the category sentence with «acima»/«dentro» when one passes the threshold (else
 *  empty); the lack of history without a habitual. Its height is reserved, so nothing moves. */
export type Explanation = { kind: 'not-over' } | { kind: 'rise'; rise: CategoryPace } | { kind: 'no-history' } | { kind: 'empty' }
export function explanation(p: Pick<MonthPace, 'habitual' | 'state' | 'rise'>): Explanation {
  if (p.habitual == null || p.state == null) return { kind: 'no-history' }
  if (p.state === 'abaixo') return { kind: 'not-over' }
  return p.rise ? { kind: 'rise', rise: p.rise } : { kind: 'empty' }
}
/** Always in the month panel: the same, and that the month may not be fully recorded yet (#189). */
export const MONTH_INCOMPLETE = 'O mês ainda não acabou e pode haver despesas por registar.'

// ── Receitas do mês ──

export type IncomeSource = { key: string; name: string; kind: 'vencimento' | 'outras'; expected: number; received: number; done: boolean }
export type MonthIncome = { month: number; received: number; expected: number; pending: number; sources: IncomeSource[] }

/** The month's income per source (painel.md §4.1, J3): each person's pay (received when the file marks
 *  it so) and other income (counted as received). No day yet (#189): the state is «recebido» or «por
 *  receber», without «a 1 dez» / «por volta de 23 dez». */
export function monthIncome(s: Summary, month: number): MonthIncome | null {
  const m = s.months.find((x) => x.month === month)
  if (!m) return null
  const sources: IncomeSource[] = s.people.map((p) => {
    const expected = m.income_by_person_expected[p] ?? 0
    const received = m.income_by_person[p] ?? 0
    return { key: `p:${p}`, name: p, kind: 'vencimento' as const, expected, received, done: expected > 0 && received >= expected - 0.005 }
  }).filter((x) => x.expected > 0.004 || x.received > 0.004)
  if (m.other_income > 0.004) sources.push({ key: 'outras', name: 'Outras receitas', kind: 'outras', expected: m.other_income, received: m.other_income, done: true })
  return { month, received: m.income, expected: m.income_expected, pending: Math.max(0, m.pending), sources }
}

export const incomeTitle = (month: number) => `Receitas de ${MONTHS_LONG[month - 1]}`
/** «1 850 € de 3 400 € recebidos». */
export const receivedOf = (received: number, expected: number) => `${fmt.eur(received)} de ${fmt.eur(expected)} recebidos`

// ── Objetivos ──

export type GoalRow = { goal: Goal; state: GoalState; progress: number; current: number | null }

/** Every goal with its state in words (painel.md §4.1, decision 15), late ones first. The states and their
 *  order are the ones of Planear › Objetivos (goalText.ts, owner decision 2026-12-18). */
export function goalRows(goals: Goal[], rows: TimelineRow[], todayIso: string): GoalRow[] {
  return goals.map((g) => {
    const p = goalPlan(g, rows, todayIso)
    const current = p.current ?? g.current
    const progress = g.value > 0 ? Math.max(0, (current ?? 0) / g.value) : 0
    return { goal: g, state: goalState(g, p), progress, current }
  }).sort((a, b) => GOAL_STATE_ORDER[a.state] - GOAL_STATE_ORDER[b.state] || a.goal.row - b.goal.row)
}

// ── Autonomia: one calculation for every page, in autonomy.ts ──

/** «com o Disponível e as poupanças, ao ritmo de 683 € por mês». */
export const runwayBasis = (usual: number) => `com o Disponível e as poupanças, ao ritmo de ${fmt.eur(usual)} por mês`
