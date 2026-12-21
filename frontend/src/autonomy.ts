/**
 * Autonomia: how long the money lasts without income (painel.md §4.1 J8, §4.7; #181, #182). One calculation
 * for every place that shows it: Visão geral › Geral, Planear › Autonomia (#181) and, later, the emergency fund
 * (#182) and Visão geral › Ano. It replaces the Análise's «Margem de segurança», which goes in #198.
 *
 * The monthly expense every count of months uses is `expenseBasis` (ADR-0006, owner decisions 5 and 13): the Sumário's
 * forecast monthly expense, and nothing else. Without it, every count of months says «Sem previsão».
 */
import { fmt, MONTH_SHORT, type Accounts, type AnalyticsMonth, type EmergencyFundState, type FundSource, type Timeline, type TimelineRow } from './api'
import type { AvailableNow } from './overviewData'

const ix = (y: number, m: number) => y * 12 + m - 1
const ymOf = (iso: string) => ({ year: Number(iso.slice(0, 4)), month: Number(iso.slice(5, 7)) })
const MONTHS_LONG = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']

/** The months the interval's spread comes from: [today − 12, today − 1], with regular expenses (the history of the
 *  spending, not the forecast's window: a month still to come would read as a month without spending). */
function historyWindow(months: AnalyticsMonth[], todayIso: string): AnalyticsMonth[] {
  const { year, month } = ymOf(todayIso)
  const now = ix(year, month)
  return months.filter((m) => {
    const i = ix(m.year, m.month)
    return i < now && i >= now - 12 && !m.is_future && m.expenses_regular > 0
  })
}

// ── the basis: the forecast monthly expense (ADR-0006, owner decisions 5, 8 and 13) ──

/** How far ahead the forecast is looked for when the Sumário already shows this month's registered expenses. */
const FORECAST_AHEAD = 12

/**
 * The Sumário's forecast monthly expense («Despesa total (prevista mensal)», `expenses_forecast` of the timeline).
 * Checked in the engine on the synthetic workbook (#181): it is the TOTAL spending, extraordinary included, and a
 * month that already has registered expenses shows them in its place (the column is «the registered total, or the
 * mean of the 12 months before when nothing is registered»). So:
 * - the current month's value, while it is still a forecast (nothing registered, or a value of its own that is not
 *   the registered total);
 * - otherwise the first month after it (up to 12 ahead) that the Sumário still forecasts;
 * - null when there is none (a file that ends this month, 1 January before the new year is in the file). Only
 *   months the file really has: never the app's projection after the end of the Sumário (`extrapolated`).
 */
export function forecastExpense(rows: TimelineRow[], todayIso: string): number | null {
  return forecastRow(rows, todayIso)?.expenses_forecast ?? null
}

function forecastRow(rows: TimelineRow[], todayIso: string): TimelineRow | null {
  const { year, month } = ymOf(todayIso)
  const now = ix(year, month)
  const ahead = rows
    .filter((r) => !r.extrapolated && ix(r.year, r.month) >= now && ix(r.year, r.month) <= now + FORECAST_AHEAD)
    .sort((a, b) => ix(a.year, a.month) - ix(b.year, b.month))
  for (const r of ahead) {
    const f = r.expenses_forecast
    if (f == null || !(f > 0.004)) continue
    const registered = r.expenses ?? 0
    if (registered > 0.004 && Math.abs(f - registered) < 0.01) continue // the registered expenses, not a forecast
    return r
  }
  return null
}

/** The monthly expense the months are counted with: the Sumário's forecast, and the month it is the forecast of (the
 *  categories' forecasts use that month's window, so they add up to it: categoryForecast). */
export type ExpenseBasis = { value: number; year: number; month: number }

/**
 * The one monthly expense of every count of months (ADR-0006, owner decision 13, 2026-12-18): the Sumário's forecast
 * (`forecastExpense`, regular + extraordinary), never another estimate. Used by Autonomia (card and page), the month
 * card's comparison, the Disponível at the end of the month and the emergency fund. Null without a forecast: those
 * places say «Sem previsão» (NO_FORECAST) and count no months.
 */
export function expenseBasis(rows: TimelineRow[] | null | undefined, todayIso: string): ExpenseBasis | null {
  const r = rows ? forecastRow(rows, todayIso) : null
  return r ? { value: r.expenses_forecast!, year: r.year, month: r.month } : null
}

/**
 * Each category's forecast, by the Sumário's rule (owner decision 13): the mean of the 12 months before the basis's
 * month (its window: [basis − 12, basis − 1], fewer when the file starts later), months without spending counted as 0,
 * the extraordinary categories included. The Sumário's forecast of that month is the mean of the same months' total
 * spending, so the categories add up to it (up to the cents of rounding). `months` is how many months the window has.
 */
export function categoryForecast(months: AnalyticsMonth[], basis: Pick<ExpenseBasis, 'year' | 'month'>): { months: number; byCategory: Record<string, number> } {
  const at = ix(basis.year, basis.month)
  const window = months.filter((m) => { const i = ix(m.year, m.month); return i < at && i >= at - 12 })
  const byCategory: Record<string, number> = {}
  for (const m of window) for (const [k, v] of Object.entries(m.by_category)) byCategory[k] = (byCategory[k] ?? 0) + v
  for (const k of Object.keys(byCategory)) byCategory[k] /= window.length
  return { months: window.length, byCategory }
}

/** «Ao ritmo de 780,55 € por mês (despesa prevista)». */
export const basisLine = (b: ExpenseBasis) => `Ao ritmo de ${fmt.eur(b.value)} por mês (despesa prevista)`
/** Where there is no forecast (owner decision 13): the state, and why, in the places that count months. */
export const NO_FORECAST = 'Sem previsão'
export const NO_FORECAST_MONTHS = 'Ainda não há despesa prevista para contar os meses.'

// ── the reserve ──

/** What Autonomia counts on (owner, 2026-12-18): the Disponível, then the savings and the investment accounts
 *  split by account type (Contas › tipos: «Depósito a prazo», «PPR»…), each with its balance at today (the last
 *  month up to today). Without any account (the user deleted them all), the Sumário's two totals «Poupanças» and
 *  «Investimentos».
 *  Only positive amounts: an account type below 0 adds nothing.
 *
 *  The Sumário's totals are the authority (#209): the accounts feed them (SUMIFS over «Movimentos contas»), but the
 *  Sumário can hold money no account has: a value typed into the Sumário by hand (read, though hand edits are not
 *  supported: ADR-0008; S6, #231, may drop this part). The old automatic savings transfer no longer makes one: the migration turns the kept
 *  transfers into reforços of the savings account (#212, ADR-0007). That difference is a
 *  part of its own, «Outras poupanças» / «Outros investimentos» (`OTHER_PART`), so the reserve adds up to what the
 *  Património ring and the timeline show. Only when the Sumário has more than the accounts (a negative difference
 *  has no meaning as a reserve and is left out). */
export type ReserveBucket = 'Poupança' | 'Investimento'
export type ReservePart = { key: string; label: string; value: number; bucket?: ReserveBucket }
type ReserveOf = Pick<AvailableNow, 'value' | 'savings' | 'investments'>

/** An account's balance at the month of `todayIso`: its last point up to that month; null without one. */
function balanceAt(acc: Accounts, name: string, todayIso: string): number | null {
  const { year, month } = ymOf(todayIso)
  const at = [...(acc.balances[name] ?? [])].reverse().find((p) => ix(p.year, p.month) <= ix(year, month))
  return at ? at.saldo : null
}
const isReserve = (b: string): b is ReserveBucket => b === 'Poupança' || b === 'Investimento'
const byAccounts = (acc: Accounts | null | undefined): acc is Accounts => !!acc && acc.accounts.length > 0

export function reserveParts(disp: ReserveOf, acc: Accounts | null | undefined, todayIso: string): ReservePart[] {
  const parts: ReservePart[] = [{ key: 'available', label: 'Disponível', value: disp.value }]
  if (byAccounts(acc)) {
    const byType = new Map<string, ReservePart>()
    for (const a of acc.accounts) {
      if (!isReserve(a.bucket)) continue
      const saldo = balanceAt(acc, a.name, todayIso)
      if (saldo == null) continue
      const label = a.type || a.bucket
      const part = byType.get(label) ?? { key: `type|${label}`, label, value: 0, bucket: a.bucket }
      part.value += saldo
      byType.set(label, part)
    }
    parts.push(...byType.values())
    for (const b of RESERVE_BUCKETS) {
      const other = otherPart(disp, acc, b, todayIso)
      if (other) parts.push(other)
    }
  } else {
    parts.push(
      { key: 'savings', label: 'Poupanças', value: disp.savings ?? 0, bucket: 'Poupança' },
      { key: 'investments', label: 'Investimentos', value: disp.investments ?? 0, bucket: 'Investimento' },
    )
  }
  return parts.filter((p) => p.value > 0.004)
}

const RESERVE_BUCKETS = ['Poupança', 'Investimento'] as const
/** The part of a bucket that the Sumário counts and no account holds (#209). */
export const OTHER_PART: Record<ReserveBucket, { key: string; label: string }> = {
  Poupança: { key: 'other|Poupança', label: 'Outras poupanças' },
  Investimento: { key: 'other|Investimento', label: 'Outros investimentos' },
}
/** The Sumário's total of the bucket minus every account of that bucket at today (negative balances included: the
 *  Sumário adds them too); null when the Sumário has no total or the difference is not positive (half a cent). */
function otherPart(disp: ReserveOf, acc: Accounts, b: ReserveBucket, todayIso: string): ReservePart | null {
  const sumario = b === 'Poupança' ? disp.savings : disp.investments
  if (sumario == null) return null
  const inAccounts = acc.accounts.filter((a) => a.bucket === b).reduce((s, a) => s + (balanceAt(acc, a.name, todayIso) ?? 0), 0)
  const gap = Math.round((sumario - inAccounts) * 100) / 100
  return gap > 0.005 ? { ...OTHER_PART[b], value: gap, bucket: b } : null
}

/** «Sem receitas, dava para N meses»: the Disponível and the savings over the monthly expense, in whole months
 *  (rounded down). Null without a Disponível or a monthly expense. */
export function runwayMonths(available: number | null, savings: number | null, expense: number | null): number | null {
  if (available == null || !expense || expense <= 0) return null
  return Math.max(0, Math.floor((available + (savings ?? 0)) / expense))
}

export const monthsText = (n: number) => `${n} ${n === 1 ? 'mês' : 'meses'}`

/** Where the months come from (owner, 2026-12-18): the runway over the reserve's parts (the Disponível, then each
 *  type of savings and investment account), each part's months by the largest remainder so they add up to the
 *  runway. The Disponível stays first; past `max` parts, the smallest join in «Restantes». `basis` is the monthly
 *  expense (expenseBasis). */
export type RunwayPart = { key: string; label: string; value: number; months: number }
export function runwayParts(parts: { key: string; label: string; value: number }[], basis: number | null, max = 4): { total: number; parts: RunwayPart[] } | null {
  if (!basis || basis <= 0) return null
  const pos = parts.filter((p) => p.value > 0)
  const first = pos.find((p) => p.key === 'available')
  const sorted = pos.filter((p) => p !== first).sort((a, b) => b.value - a.value)
  const room = max - (first ? 1 : 0)
  const kept = sorted.length > room ? [...sorted.slice(0, room - 1), { key: 'rest', label: 'Restantes', value: sorted.slice(room - 1).reduce((s, p) => s + p.value, 0) }] : sorted
  const list = first ? [first, ...kept] : kept
  const sum = list.reduce((s, p) => s + p.value, 0)
  const total = Math.max(0, Math.floor(sum / basis))
  const exact = list.map((p) => (sum > 0 ? (p.value / sum) * total : 0))
  const months = exact.map(Math.floor)
  let left = total - months.reduce((s, m) => s + m, 0)
  for (const i of exact.map((e, i) => [e - Math.floor(e), i] as const).sort((a, b) => b[0] - a[0]).map(([, i]) => i)) {
    if (left <= 0) break
    months[i]++; left--
  }
  return { total, parts: list.map((p, i) => ({ ...p, months: months[i] })) }
}

// ── the crisis view (#181): each source on its own ──

export type SourceKind = 'available' | 'account' | 'other' | 'bucket' | 'total'
export type SourceRunway = {
  key: string; label: string; kind: SourceKind; value: number
  /** the EXACT months it pays on its own (value / basis, not rounded: owner, 2026-12-18, so the rows add up to their
   *  totals); 0 at or below 0 (no reserve); null without a monthly expense. Shown with monthsDecimal. */
  months: number | null
  /** the month the money runs out, from today and the exact months; null without a reserve or a monthly expense */
  until: { year: number; month: number } | null
}

const BUCKET_TOTAL: Record<ReserveBucket, [key: string, accounts: string, alone: string]> = {
  Poupança: ['savings', 'Total das poupanças', 'Poupanças'],
  Investimento: ['investments', 'Total dos investimentos', 'Investimentos'],
}

/**
 * If all income stopped today, how long each source would last on its own (owner decision 7, ADR-0006 decision 3):
 * the Disponível; each savings account and their total; each investment account and their total; and the total.
 * - Balances at today: each account's from /accounts when there is any (only the savings and investment
 *   accounts, each active one or with money; «Outras contas» are not a reserve), then what the Sumário counts in the
 *   bucket and no account holds («Outras poupanças», kind 'other', #209); otherwise the Sumário's totals.
 * - A bucket's total and the total are the reserve of the Autonomia card (`reserveParts`: by account type, only the
 *   positive types), so the card's whole months are ⌊the total's months⌋ (`runwayParts`): the two places agree.
 * - months = value / basis, exact (owner, 2026-12-18: whole months per row lost the fractions, so the accounts did not
 *   add up to their totals and a source under a month read «0 meses»); 0 at or below 0; with no basis (no forecast),
 *   null. The date the money runs out comes from the exact months (runsOutAt).
 */
export function runwayBySource(disp: ReserveOf, acc: Accounts | null | undefined, basis: number | null, todayIso: string): SourceRunway[] {
  const ok = basis != null && basis > 0
  const row = (key: string, label: string, kind: SourceKind, value: number): SourceRunway => {
    const m = !ok ? null : value > 0.004 ? value / basis : 0
    const until = m != null && m > 0 ? runsOutAt(todayIso, m) : null
    return { key, label, kind, value, months: m, until }
  }
  const reserve = reserveParts(disp, acc, todayIso)
  const inBucket = (b: ReserveBucket) => reserve.filter((p) => p.bucket === b).reduce((s, p) => s + p.value, 0)
  const out: SourceRunway[] = [row('available', 'Disponível', 'available', disp.value)]
  for (const b of ['Poupança', 'Investimento'] as const) {
    const [key, totalLabel, alone] = BUCKET_TOTAL[b]
    if (byAccounts(acc)) {
      const accounts = acc.accounts
        .filter((a) => a.bucket === b)
        .map((a) => ({ a, saldo: balanceAt(acc, a.name, todayIso) }))
        .filter((x): x is { a: typeof x.a; saldo: number } => x.saldo != null && (x.a.active || Math.abs(x.saldo) > 0.004))
      // what the Sumário counts and no account holds (#209), so the accounts add up to the bucket's total
      const other = reserve.find((p) => p.key === OTHER_PART[b].key)
      if (!accounts.length && !other) continue
      out.push(...accounts.map(({ a, saldo }) => row(`account|${a.name}`, a.name, 'account', saldo)))
      if (other) out.push(row(other.key, other.label, 'other', other.value))
      out.push(row(key, totalLabel, 'bucket', inBucket(b)))
    } else {
      // the Sumário's total, as the card counts it (a total below 0 is no reserve)
      out.push(row(key, alone, 'bucket', (b === 'Poupança' ? disp.savings : disp.investments) ?? 0))
    }
  }
  const total = reserve.reduce((s, p) => s + p.value, 0)
  out.push(row('total', 'Total', 'total', total))
  return out
}

/** The month the money runs out: today (its day as a fraction of its month) plus the exact months. */
export function runsOutAt(todayIso: string, months: number): { year: number; month: number } {
  const [y, m, d] = todayIso.slice(0, 10).split('-').map(Number)
  const at = Math.floor(ix(y, m) + (d - 1) / new Date(y, m, 0).getDate() + months)
  return { year: Math.floor(at / 12), month: (at % 12) + 1 }
}

const oneDecimal = new Intl.NumberFormat('pt-PT', { minimumFractionDigits: 1, maximumFractionDigits: 1, useGrouping: 'always' })
/** The months of the crisis view, with one decimal (owner, 2026-12-18): «37,9 meses»; under one month «menos de 1 mês»
 *  (the date still says when); at or below 0, «0 meses». The overview card keeps whole months (monthsText). */
export const monthsDecimal = (n: number) => (n <= 0 ? '0 meses' : n < 1 ? 'menos de 1 mês' : `${oneDecimal.format(n)} meses`)

/** «até março de 2027». */
export const untilText = (u: { year: number; month: number }) => `até ${MONTHS_LONG[u.month - 1]} de ${u.year}`
/** «mar 2027» (a narrow column). */
export const untilShort = (u: { year: number; month: number }) => `${MONTH_SHORT[u.month - 1]} ${u.year}`

/**
 * The total runway at each of the last 12 months and now (owner's option 1, cartoes-geral.md decision 00): the
 * reserve of that month (its Disponível and, by account type, the balances of that month; without the accounts
 * sheet, the Sumário's totals) over TODAY's monthly expense, so the line follows the reserve; exact months, like the
 * rows of the view (the card's whole number is ⌊the last point⌋). Only months the file really has, up to today.
 */
export type RunwayPoint = { year: number; month: number; reserve: number; months: number }
export function runwayHistory(t: Timeline, acc: Accounts | null | undefined, basis: number | null): RunwayPoint[] {
  if (!basis || basis <= 0) return []
  const { year, month } = ymOf(t.today)
  const now = ix(year, month)
  return t.rows
    .filter((r) => !r.extrapolated && r.available != null && ix(r.year, r.month) <= now && ix(r.year, r.month) >= now - 12)
    .map((r) => {
      const iso = `${r.year}-${String(r.month).padStart(2, '0')}-01`
      const parts = reserveParts({ value: r.available!, savings: r.savings, investments: r.investments }, acc, iso)
      const reserve = parts.reduce((s, p) => s + p.value, 0)
      return { year: r.year, month: r.month, reserve, months: reserve / basis }
    })
}

// ── the emergency fund (#182, fundo-emergencia.md §2) ──

/** The monthly expense of the fund: the forecast (expenseBasis); without it a target in months is «por calcular». */
export const fundBasis = (b: ExpenseBasis | null | undefined): number | null => (b && b.value > 0 ? b.value : null)

/** The key of the row of runwayBySource where the fund's money lives (the «fundo» tag on that row). */
export const fundSourceKey = (s: FundSource) => (s.kind === 'account' ? `account|${s.name}` : s.kind)

/** «no Disponível», «em todas as poupanças», «em todos os investimentos», «na Conta Poupança». */
export function fundWhere(s: FundSource): string {
  if (s.kind === 'available') return 'no Disponível'
  if (s.kind === 'savings') return 'em todas as poupanças'
  if (s.kind === 'account') return `na ${s.name}`
  return 'em todos os investimentos'
}

export type FundProgress =
  /** the fund's account is gone (deleted): no number, ask for another source */
  | { state: 'missing'; name: string }
  /** a target in months and no monthly expense to turn it into money */
  | { state: 'no-basis'; have: number; months: number }
  | {
    state: 'tracking'; have: number; target: number
    /** 0..1, the share of the target the source holds */
    progress: number
    /** whole percent, rounded down: never «100 %» before the target is reached */
    pct: number
    /** what is missing, ≥ 0 */
    shortfall: number
    /** the shortfall is at most half a cent */
    reached: boolean
    /** the months the source pays at the monthly expense (exact, shown with monthsDecimal); null without one */
    covers: number | null
  }

/**
 * The fund's progress (fundo-emergencia.md §2; ADR-0006 decision 2 and owner decisions 5, 8, 10 and 13). Over the same rows
 * as the crisis view (`runwayBySource`) and the forecast monthly expense (`expenseBasis` through `fundBasis`), so the
 * two cards read together:
 * - have: today's value of the source's row (the Disponível, an account, or a bucket's total); below 0 it counts as 0,
 *   as in the crisis view; a source without a row (no money in that bucket) has 0;
 * - target: the amount, or months × the monthly expense (it follows the forecast as it changes);
 * - progress = min(1, have / target), shortfall = max(0, target − have), covers = have / monthly expense.
 * Null without a fund. The fund is a lens: nothing is taken off the total, the sources or the net worth.
 */
export function fundProgress(state: EmergencyFundState | null | undefined, sources: SourceRunway[], expense: ExpenseBasis | null): FundProgress | null {
  const basis = fundBasis(expense)
  const fund = state?.fund
  if (!fund) return null
  if (state.missing && fund.source.kind === 'account') return { state: 'missing', name: fund.source.name }
  const row = sources.find((r) => r.key === fundSourceKey(fund.source))
  const have = Math.max(0, row?.value ?? 0)
  const ok = basis != null && basis > 0
  const target = fund.target.kind === 'amount' ? fund.target.value : ok ? fund.target.value * basis : null
  if (target == null) return { state: 'no-basis', have, months: fund.target.value }
  const shortfall = Math.max(0, target - have)
  const reached = shortfall <= 0.005 + 1e-9 // half a cent, past the float noise of the subtraction
  const progress = reached ? 1 : Math.min(1, have / target)
  return { state: 'tracking', have, target, progress, pct: Math.floor(progress * 100), shortfall: reached ? 0 : shortfall, reached, covers: ok ? have / basis : null }
}

// ── the interval ──

/** Months of expenses the interval needs: with fewer, the standard deviation is not steady (cartoes-geral.md §4). */
export const RANGE_MIN_MONTHS = 6

const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length
/** Sample standard deviation (n − 1). */
const sd = (xs: number[]) => { const m = mean(xs); return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1)) }

/**
 * How much the autonomy varies with the spending, as an interval «entre X e Y meses» (cartoes-geral.md §4, owner
 * decision 3, 2026-12-18). R = the reserve; c = the centre, the forecast monthly expense of the number (expenseBasis;
 * owner decision 13: no interval without it). The spread comes from the history of the spending, the months in
 * [today − 12, today − 1] with regular expenses (historyWindow):
 * - Worst case: ⌊R / (c + σ_total)⌋, σ_total the sample standard deviation of the TOTAL spending of those months
 *   (regular + extraordinary): extraordinary spending only makes things worse.
 * - Best case: ⌊R / max(c − σ_regular, c/2)⌋: extraordinary spending cannot make a month cheaper, and c/2 keeps
 *   the ceiling sane.
 * lo ≤ ⌊R / c⌋ ≤ hi always. Null with fewer than RANGE_MIN_MONTHS months, or without R or c. Not «± X»: R / spending
 * is not linear, so the true interval is asymmetric.
 */
export function runwayRange(months: AnalyticsMonth[], todayIso: string, reserve: number | null, centre: number | null): { lo: number; hi: number; months: number } | null {
  const window = historyWindow(months, todayIso)
  const c = centre
  if (reserve == null || c == null || !(c > 0) || window.length < RANGE_MIN_MONTHS) return null
  const regular = window.map((m) => m.expenses_regular)
  const total = window.map((m) => m.expenses_regular + m.expenses_temporary)
  const lo = Math.max(0, Math.floor(reserve / (c + sd(total))))
  const hi = Math.max(0, Math.floor(reserve / Math.max(c - sd(regular), c / 2)))
  return { lo, hi, months: window.length }
}

/** «entre 21 e 31 meses» (the plural follows the larger end). */
export const rangeText = (lo: number, hi: number) => `entre ${lo} e ${monthsText(hi)}`
export const RANGE_WHY = ', conforme as despesas variam'
/** The two ends are the same: the spending did not vary. */
export const RANGE_FLAT = 'Não muda com a variação das despesas.'
export const RANGE_FEW = `Ainda não há ${RANGE_MIN_MONTHS} meses de despesas para mostrar a variação.`
