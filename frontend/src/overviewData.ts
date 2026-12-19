/**
 * Visão geral › Geral (#197; painel.md §4.1): the numbers and texts of the no-scroll overview, derived
 * from the engine's answers (timeline, analytics, summary, goals). Pure, so unit tests can fix «today»
 * (31 Dec / 1 Jan included).
 */
import { fmt, MONTH_SHORT, type Analytics, type Goal, type Summary, type Timeline, type TimelineRow } from './api'
import { categoryForecast, type ExpenseBasis } from './autonomy'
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
  /** the savings and the investments of the same month (for Autonomia) */
  savings: number | null
  investments: number | null
}

// the reserve of Autonomia lives with the rest of its calculation (autonomy.ts)
export { reserveParts, type ReservePart } from './autonomy'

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
    current: at === now, savings: row.savings, investments: row.investments,
  }
}

/** «Valor de dezembro de 2026.»: the Disponível shown is not of the current month. */
export const availableOf = (year: number, month: number) => `Valor de ${MONTHS_LONG[month - 1]} de ${year}.`

export const sinceMonthStart = (delta: number) => `${fmt.eurSigned(delta)} desde o início do mês`

/** How much of this month's Disponível is above the limit the person set in Definições (#216; the old automatic
 *  savings threshold), or null: no limit, not above it, or a value of an earlier month (only «agora» counts). */
export function overLimit(disp: AvailableNow | null, limit: number | null | undefined): number | null {
  if (!disp || !disp.current || limit == null || !(limit > 0)) return null
  const over = Math.round((disp.value - limit) * 100) / 100
  return over > 0 ? over : null
}

/** The alert in «Disponível agora» (owner, 2026-12-19): words and an icon, never the colour alone. `short`: the compact
 *  density's form (windows up to 759 px high), without the limit's value (it is in Definições), as «… do mês» does
 *  for the month-end forecast. */
export const overLimitText = (over: number, limit: number, short = false) => short
  ? `Tens ${fmt.eur(over)} acima do limite. Podes passar para a poupança.`
  : `Tens ${fmt.eur(over)} acima do limite de ${fmt.eur(limit)} no Disponível. Podes passar para a poupança.`

// ── Património ──

/** The four totals of the Sumário (Património, cartoes-geral.md §1); `series` is the chart slot (CHART.series). */
export type NetWorthPart = { key: 'available' | 'savings' | 'investments' | 'other'; label: string; value: number; series: number }
export type NetWorth = {
  value: number; delta12: number | null; series: TimelineRow[]; year: number; month: number
  parts: NetWorthPart[]
  /** total − the sum of the parts, when it is more than 1 € (the total is the workbook's own formula) */
  difference: number | null
}
const NW_PARTS: [NetWorthPart['key'], keyof TimelineRow, string, number][] = [
  ['available', 'available', 'Disponível', 0], ['savings', 'savings', 'Poupanças', 2],
  ['investments', 'investments', 'Investimentos', 1], ['other', 'other_accounts', 'Outras contas', 3],
]

/** Net worth now, its change in 12 months and the last 13 points (12 months back to now) for the line. */
export function netWorth(t: Timeline): NetWorth | null {
  const { year, month } = dayOf(t.today)
  const past = realRows(t).filter((r) => r.total != null && ix(r.year, r.month) <= ix(year, month))
  const now = past.at(-1)
  if (!now || now.total == null) return null
  const at = ix(now.year, now.month)
  const ago = past.find((r) => ix(r.year, r.month) === at - 12)
  const parts = NW_PARTS.filter(([, f]) => now[f] != null && Math.abs(now[f] as number) > 0.004)
    .map(([key, f, label, series]) => ({ key, label, value: now[f] as number, series }))
    .sort((a, b) => b.value - a.value)
  const rest = now.total - parts.reduce((s, p) => s + p.value, 0)
  return {
    value: now.total, delta12: ago?.total != null ? now.total - ago.total : null,
    series: past.filter((r) => ix(r.year, r.month) >= at - 12), year: now.year, month: now.month,
    parts, difference: Math.abs(rest) > 1 ? rest : null,
  }
}

/** The share of a part in the ring: only the positive parts make the ring; a negative balance (a credit card in
 *  Outras contas) is left out of it, and its share is «—». */
export function partShares(parts: NetWorthPart[]): Map<NetWorthPart['key'], number | null> {
  const ring = parts.filter((p) => p.value > 0).reduce((s, p) => s + p.value, 0)
  return new Map(parts.map((p) => [p.key, p.value > 0 && ring > 0 ? p.value / ring : null]))
}

export const in12Months = (delta: number) => `${fmt.eurSigned(delta)} em 12 meses`


// ── {Mês} até agora ──

export type PaceState = 'dentro' | 'acima' | 'abaixo'
/** «Dentro do previsto» / «Acima do previsto»… (the reference is always the forecast: ADR-0006, owner decision 13) */
export const paceWord = (state: PaceState) => `${{ dentro: 'Dentro', acima: 'Acima', abaixo: 'Abaixo' }[state]} do previsto`
/** The state with the gap in euros (owner, 2026-12-18): «108,28 € abaixo do previsto» / «38,20 € acima do
 *  previsto»; «Dentro do previsto» stays without a figure (the gap is inside the tolerance). */
export const paceText = (state: PaceState, diff: number | null) =>
  state === 'dentro' || diff == null ? paceWord(state) : `${fmt.eur(Math.abs(diff))} ${state} do previsto`
/** ±5 % of the reference (owner decision 14). */
export const PACE_TOLERANCE = 0.05

/** One category of the month against its own forecast (categoryForecast: the Sumário's rule). */
export type CategoryPace = {
  key: string; category: string; group: string | null
  /** an extraordinary category («Extraordinária»): in the forecast, listed apart in the month panel, never among the movers */
  extraordinary: boolean
  spent: number
  /** the category's forecast; 0 without a forecast (then nothing compares it: MonthPace.basis is null) */
  forecast: number
  diff: number
}
export type MonthPace = {
  year: number; month: number; day: number
  /** regular expenses registered this month (the extraordinary ones apart) */
  spent: number
  /** extraordinary expenses this month (painel.md §4.1; #200) */
  temporary: number
  /** the month's extraordinary categories with an amount or a forecast, largest spending first */
  extraordinary: CategoryPace[]
  /** the sum of the categories' forecasts (the basis, up to the cents of rounding); null without a forecast or
   *  without any month in its window */
  forecast: number | null
  /** the month's reference (expenseBasis): the Sumário's forecast; null without one («Sem previsão») */
  basis: ExpenseBasis | null
  /** the month's TOTAL (regular + extraordinary), compared with the basis, which includes the extraordinary spending */
  compared: number
  /** how many months the categories' forecasts come from (the window of the basis's month) */
  months: number
  /** compared against the basis, ±5 %; null without a forecast */
  state: PaceState | null
  /** compared − basis */
  diff: number | null
  /** every category with spending or a forecast, regular and extraordinary, the furthest above first */
  categories: CategoryPace[]
  /** the category furthest above its forecast, past the threshold (riseThreshold) */
  rise: CategoryPace | null
  /** the category furthest below its forecast, past the same threshold (owner, 2026-12-18) */
  fall: CategoryPace | null
  /** up to MOVERS categories furthest above / below, past the threshold, the furthest first (owner, 2026-12-18) */
  rises: CategoryPace[]
  falls: CategoryPace[]
}

/** The category rows show from max(10 €, 5 % of the forecast) (cartao-mes.md R4, owner decisions of 2026-12-18 and
 *  ADR-0006 decision 13): the 5 % repeat the ±5 % of «Dentro do previsto» (decision 14). */
export const riseThreshold = (forecast: number) => Math.max(10, PACE_TOLERANCE * forecast)
/** How many categories each side of the month card lists (owner, 2026-12-18: the 3 furthest above and below). */
export const MOVERS = 3

/**
 * The month so far against the forecast (painel.md §4.1, §7.3, decisions 11, 14 and 20; ADR-0006 decisions 5, 9 and
 * 13).
 * - The month as a whole: its TOTAL against `basis` (expenseBasis, the Sumário's forecast, extraordinary included).
 *   Without a forecast there is no state, no comparison and no movers («Sem previsão»).
 * - Each category against its own forecast, by the Sumário's rule (categoryForecast: the mean of the 12 months before
 *   the basis's month, zeros and extraordinary categories included), so the categories add up to the basis.
 * - Owner decision 2026-12-18 (painel.md §7.3): the reference is the **whole** month; no category is counted in
 *   proportion to the days gone. A month still running therefore tends to sit below it; the month panel says the
 *   month may not be fully recorded (MONTH_INCOMPLETE).
 * - The state is «Dentro do previsto» within ±5 % of the basis, else above or below.
 */
export function monthPace(a: Analytics, todayIso: string, basis: ExpenseBasis | null): MonthPace | null {
  const { year, month, day } = dayOf(todayIso)
  const cur = a.months.find((m) => m.year === year && m.month === month)
  if (!cur) return null
  const ok = basis != null && basis.value > 0
  const cf = ok ? categoryForecast(a.months, basis) : { months: 0, byCategory: {} as Record<string, number> }
  // the file's categories, then any key the list does not know yet (it keeps its key's name)
  const known = new Map(a.categories.map((c) => [c.key, c]))
  const keys = new Set([...known.keys(), ...Object.keys(cf.byCategory), ...Object.keys(cur.by_category)])
  const categories: CategoryPace[] = [...keys].map((key) => {
    const c = known.get(key)
    const extraordinary = (c?.section ?? key.split('|')[0]) === 'temporaria'
    const forecast = cf.byCategory[key] ?? 0
    const spent = cur.by_category[key] ?? 0
    return { key, category: c?.category ?? key.slice(key.indexOf('|') + 1), group: c?.group ?? null, extraordinary, spent, forecast, diff: spent - forecast }
  }).filter((c) => c.spent > 0.004 || c.forecast > 0.004)
  const spent = cur.expenses_regular
  const forecast = ok && cf.months ? categories.reduce((s, c) => s + c.forecast, 0) : null
  const compared = spent + cur.expenses_temporary
  const diff = ok ? compared - basis.value : null
  const state: PaceState | null = !ok ? null
    : Math.abs(diff!) <= basis.value * PACE_TOLERANCE ? 'dentro' : diff! > 0 ? 'acima' : 'abaixo'
  // the furthest above and the furthest below, MOVERS of each, only past the threshold (owner, 2026-12-18);
  // regular categories only (owner, 2026-12-18, #211): the extraordinary ones stay in the month panel
  const regular = categories.filter((c) => !c.extraordinary)
  const rises = ok && forecast != null
    ? regular.filter((c) => c.diff >= riseThreshold(basis.value)).sort((x, y) => y.diff - x.diff).slice(0, MOVERS)
    : []
  const falls = ok && forecast != null
    ? regular.filter((c) => c.diff <= -riseThreshold(basis.value)).sort((x, y) => x.diff - y.diff).slice(0, MOVERS)
    : []
  return {
    year, month, day, spent, temporary: cur.expenses_temporary,
    extraordinary: categories.filter((c) => c.extraordinary).sort((x, y) => y.spent - x.spent),
    forecast, months: cf.months, basis: ok ? basis : null, compared, state, diff,
    categories: categories.sort((x, y) => y.diff - x.diff), rise: rises[0] ?? null, fall: falls[0] ?? null, rises, falls,
  }
}

/** The month's total expense, regular + extraordinary (owner, #200). */
export const monthTotal = (p: Pick<MonthPace, 'spent' | 'temporary'>) => p.spent + p.temporary
/**
 * The Disponível at the end of the month (cartoes-geral.md §2, owner decision 5; ADR-0006 decisions 9 and 13): today's
 * Disponível, plus the incomes still pending this month, minus what is still missing of the month's total spending to
 * reach the forecast: max(0, basis − compared), the month card's pair.
 * Checked in the engine (synthetic workbook): the Sumário's Disponível of the month already takes the registered
 * expenses and the month's automatic transfer to savings, and counts an income only once it is marked received
 * (so the pending ones are added here). Null without the Disponível of the current month or without a forecast.
 */
export type MonthEnd = { value: number; delta: number }
export function monthEndForecast(disp: AvailableNow | null, pending: number, pace: Pick<MonthPace, 'basis' | 'compared'> | null): MonthEnd | null {
  if (!disp?.current || !pace?.basis) return null
  const value = disp.value + Math.max(0, pending) - Math.max(0, pace.basis.value - pace.compared)
  return { value, delta: value - disp.value }
}
const endMoney = (v: number) => (v < 0 ? fmt.eurSigned(v) : fmt.eur(v))
/** «Previsão de 2 482,22 € no final de dezembro» (owner, 2026-12-18), or «Sem previsão para o final de
 *  dezembro»; `short`: «… do mês» (compact). */
export const monthEndLine = (month: number, f: MonthEnd | null, short = false) => {
  const when = short ? 'do mês' : `de ${MONTHS_LONG[month - 1]}`
  return f ? `Previsão de ${endMoney(f.value)} no final ${when}` : `Sem previsão para o final ${when}`
}
/** The forecast is below 0: the pending incomes do not cover the month's spending still to come. */
export const MONTH_END_NEGATIVE = 'As receitas que faltam não chegam para as despesas previstas do mês.'
/** Why there is no forecast at the end of the month (owner decision 13: no other estimate). */
export const MONTH_END_NO_FORECAST = 'Ainda não há despesa prevista.'
/** «mais 341,72 € do que hoje» / «menos 108,28 € do que hoje». */
export const monthEndChange = (f: MonthEnd) => `${f.delta >= 0 ? 'mais' : 'menos'} ${fmt.eur(Math.abs(f.delta))} do que hoje`
/** The block's accessible name, always with the month. */
export function monthEndReading(month: number, f: MonthEnd | null): string {
  const head = `Disponível previsto no final de ${MONTHS_LONG[month - 1]}`
  if (!f) return `${head}: sem previsão`
  const neg = MONTH_END_NEGATIVE
  return `${head}: cerca de ${endMoney(f.value)}, ${f.value < 0 ? neg.charAt(0).toLowerCase() + neg.slice(1, -1) : monthEndChange(f)}`
}
/** How the forecast is made (the Disponível panel); without a forecast, that there is none. */
export const MONTH_END_HOW = 'Previsão no final do mês: o Disponível de hoje, mais as receitas por receber, menos o que falta do total das despesas do mês para chegar à despesa prevista. A despesa prevista inclui as despesas extraordinárias.'
export const MONTH_END_HOW_NONE = 'Sem previsão para o final do mês: ainda não há despesa prevista.'

/** «Dezembro até agora». */
export const monthTitle = (month: number) => `${cap(MONTHS_LONG[month - 1])} até agora`
/** «até 17 dez» (the current month in a list of months). */
export const untilDay = (day: number, month: number) => `até ${day} ${MONTH_SHORT[month - 1]}`
/** The explanation without a forecast to compare with (the state says NO_FORECAST, «Sem previsão»). */
export const NO_FORECAST_COMPARE = 'Ainda não há despesa prevista para comparar.'
/** The line under the regular spending (cartao-mes.md option B, R6). */
export const extraLine = (temporary: number) =>
  `+ ${fmt.eur(temporary > 0.004 ? temporary : 0)} de despesas extraordinárias`
/** The name of the comparison box (option B; ADR-0006 decisions 9 and 13): «Total face ao previsto de 780,55 €». */
export const compareTitle = (basis: ExpenseBasis | null) => (basis ? `Total face ao previsto de ${fmt.eur(basis.value)}` : 'Total face ao previsto')
/** The bar's accessible name (cartao-mes.md §7). */
export const paceReading = (compared: number, basis: ExpenseBasis) => `Total: ${fmt.eur(compared)}, face ao previsto de ${fmt.eur(basis.value)}`
/** The list of the categories furthest from their own forecast. */
export const MOVERS_LABEL = 'Categorias mais afastadas do previsto'

/** What the explanation place under the bar says (owner, 2026-12-18, replaces cartao-mes.md R3): the categories
 *  furthest above and below their forecast, each when it passes the threshold; why there is no comparison without a
 *  forecast. Its two lines are reserved, so nothing moves. */
export type Explanation = { kind: 'movers'; rises: CategoryPace[]; falls: CategoryPace[] } | { kind: 'no-forecast' } | { kind: 'empty' }
export function explanation(p: Pick<MonthPace, 'forecast' | 'state' | 'rises' | 'falls'>): Explanation {
  if (p.state == null) return { kind: 'no-forecast' }
  // a forecast without any month in its window: no category has a forecast to be above or below
  if (p.forecast == null) return { kind: 'empty' }
  return p.rises.length || p.falls.length ? { kind: 'movers', rises: p.rises, falls: p.falls } : { kind: 'empty' }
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
