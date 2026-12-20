/** Receitas on the no-scroll grid (#223; painel.md §3.4, §4.5; owner decision 46): the numbers of Resumo, Vencimentos
 *  and Outras receitas. Pure, so the 31 Dec and 1 Jan tests can fix «today». */
import { fmt, type IncomeHistory, type OtherIncomeItem, type Payslip, type Summary } from './api'
import { MONTHS_LONG } from './overviewData'
import type { Grouping } from './paging'
import { splitByDate } from './itemDates'

const cents = (n: number) => Math.round(n * 100) / 100
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

// ── Resumo ──

/** The year's income: everything expected (received, still to receive in the months gone by, and the forecast of the
 *  months to come), and its three parts. */
export type YearIncome = { year: number; total: number; received: number; pending: number; forecast: number }

export function yearIncome(s: Summary): YearIncome {
  const t = s.totals
  return {
    year: s.year,
    total: cents(t.income_expected),
    received: cents(t.income - t.income_forecast),
    pending: cents(t.pending),
    forecast: cents(t.income_forecast),
  }
}

export const incomeTitle = (year: number) => `Receitas de ${year}`

/** Under the year's total: what it is made of, the parts that are 0 left out. */
export function incomeFoot(y: YearIncome): string {
  if (!y.total) return `Ainda não há receitas em ${y.year}.`
  const parts = [`${fmt.eur(y.received)} recebido`]
  if (y.pending) parts.push(`${fmt.eur(y.pending)} por receber`)
  if (y.forecast) parts.push(`${fmt.eur(y.forecast)} previsto`)
  return parts.join(' · ')
}

/** A salary of a month gone by (or this month) that is not marked as received yet. */
export type PendingSlip = { person: string; month: number; amount: number }

export function pendingSlips(s: Summary): PendingSlip[] {
  const out: PendingSlip[] = []
  for (const m of s.months) {
    if (m.is_future) continue
    for (const p of s.people) {
      const amount = cents((m.income_by_person_expected[p] ?? 0) - (m.income_by_person[p] ?? 0))
      if (amount > 0.004) out.push({ person: p, month: m.month, amount })
    }
  }
  return out
}

/** Under «Por receber»: which salary, or how many and the oldest. */
export function pendingFoot(list: PendingSlip[], year: number): string {
  if (!list.length) return `Está tudo recebido em ${year}.`
  if (list.length === 1) return `Vencimento de ${MONTHS_LONG[list[0].month - 1]} · ${list[0].person}`
  const first = list.reduce((a, b) => (b.month < a.month ? b : a))
  return `${list.length} vencimentos, o mais antigo de ${MONTHS_LONG[first.month - 1]}`
}

/** «Média por mês»: the year's total over 12 months, against the year before (same rule), when there is one. */
export type MonthlyAverage = { value: number; diff: number | null; previous: number | null }

export function monthlyAverage(now: YearIncome, before: YearIncome | null): MonthlyAverage {
  const value = cents(now.total / 12)
  if (!before || !before.total) return { value, diff: null, previous: before?.year ?? null }
  return { value, diff: cents(value - before.total / 12), previous: before.year }
}

export function averageText(a: MonthlyAverage, year: number): string {
  if (a.diff == null) return `Sem receitas de ${year - 1} para comparar.`
  if (Math.abs(a.diff) < 0.005) return `Igual a ${year - 1}, por mês.`
  return `${fmt.eurSigned(a.diff)} por mês face a ${year - 1}`
}

/** The months' bars: each person, the other income, and what is still to receive (hatched). Future months are the
 *  forecast. */
export type SourceMonth = { month: number; future: boolean; people: number[]; other: number; pending: number }

export function sourceMonths(s: Summary): SourceMonth[] {
  return s.months.map((m) => ({
    month: m.month,
    future: m.is_future,
    people: s.people.map((p) => cents(m.income_by_person[p] ?? 0)),
    other: cents(m.other_income),
    pending: cents(m.pending),
  }))
}

/** «Por pessoa e do bruto ao líquido»: each person's year, then the other income. */
export type PersonYear = { person: string; gross: number; irs: number; ss: number; net: number }

export function peopleYear(s: Summary): PersonYear[] {
  const t = s.totals
  return s.people.map((p) => ({
    person: p,
    gross: cents(t.gross_by_person[p] ?? 0),
    irs: cents(Math.abs(t.irs_withheld_by_person[p] ?? 0)),
    ss: cents(Math.abs(t.social_security_by_person[p] ?? 0)),
    // what is expected (the salaries still to receive too), like the gross next to it
    net: cents(s.months.reduce((a, m) => a + (m.income_by_person_expected[p] ?? 0), 0)),
  }))
}

// ── Vencimentos ──

/** A payslip's own state, never colour alone: an icon and its words. */
export const slipState = (s: Pick<Payslip, 'status'>) => (s.status === 'recebido' ? 'Recebido' : 'Por receber')

/** Other payslip values without a description (the «Por completar» counter counts them). */
export const unnamedExtras = (s: Pick<Payslip, 'extra_items'>) => s.extra_items.filter((x) => !x.note).length

/** The first person with another payslip value without a description, to open on coming from «Por completar». */
export function personToComplete(slips: Payslip[], people: string[]): number {
  const i = people.findIndex((p) => slips.some((s) => s.person === p && unnamedExtras(s) > 0))
  return Math.max(0, i)
}

/** Salaries of months still to come already marked as received: they should be «por receber» until the money
 *  arrives (the forecast does not change). */
export function futureReceived(slips: Payslip[], year: number, todayIso: string): number {
  const [ty, tm] = todayIso.split('-').map(Number)
  return slips.filter((s) => s.status === 'recebido' && s.liquido && (year > ty || (year === ty && s.month > tm))).length
}

export const futureReceivedText = (n: number) =>
  n === 1 ? 'Um vencimento de um mês que ainda não chegou está marcado como recebido.'
    : `${n} vencimentos de meses que ainda não chegaram estão marcados como recebidos.`

/** The accessible name of a month's row: what the row shows, and what is left to do. */
export function slipName(s: Payslip, gross: boolean, irsDiff: number): string {
  const parts = [`${capital(MONTHS_LONG[s.month - 1])}: líquido ${fmt.eur(s.liquido)}`, slipState(s).toLowerCase()]
  if (gross) parts.push(`bruto ${fmt.eur(s.base)}`)
  const unnamed = unnamedExtras(s)
  if (unnamed) parts.push(unnamed === 1 ? 'um outro valor sem descrição' : `${unnamed} outros valores sem descrição`)
  if (irsDiff) parts.push(`${fmt.eur(Math.abs(irsDiff))} de IRS por explicar`)
  return parts.join(', ')
}

export const slipsTitle = (year: number) => `Vencimentos de ${year}`
export const slipPanelTitle = (person: string, month: number, year: number) => `${person} · ${capital(MONTHS_LONG[month - 1])} de ${year}`

// ── Outras receitas ──

export const UNCAT = 'Sem categoria'
/** The filters of the list: a category, «Sem categoria» or the items without a description. */
export type OtherFilter = { kind: 'all' } | { kind: 'cat'; name: string } | { kind: 'nodesc' }

export function matches(it: OtherIncomeItem, f: OtherFilter): boolean {
  return f.kind === 'all' || (f.kind === 'nodesc' ? !it.description : (it.category ?? UNCAT) === f.name)
}

export type OtherRow =
  | { kind: 'month'; key: string; month: number; name: string }
  | { kind: 'item'; key: string; month: number; item: OtherIncomeItem }

/** The year's other income, the latest month first, each month's items by day and the undated ones after them (#189),
 *  under the month's name. */
export function otherRows(h: IncomeHistory, year: number, f: OtherFilter): OtherRow[] {
  const items = h.items.filter((i) => i.year === year && matches(i, f))
  const out: OtherRow[] = []
  for (let month = 12; month >= 1; month--) {
    const { dated, undated } = splitByDate(items.filter((i) => i.month === month))
    const list = [...dated, ...undated]
    if (!list.length) continue
    out.push({ kind: 'month', key: `m${month}`, month, name: capital(MONTHS_LONG[month - 1]) })
    for (const it of list) out.push({ kind: 'item', key: `${month}-${it.index}`, month, item: it })
  }
  return out
}

export const otherRowGroups: Grouping<OtherRow> = {
  isHead: (r) => r.kind === 'month',
  continued: (r) => (r.kind === 'item' ? { kind: 'month', key: `m${r.month}`, month: r.month, name: `${capital(MONTHS_LONG[r.month - 1])} (cont.)` } : null),
}

/** «Por categoria»: the year's total of each category, the largest first, «Sem categoria» last. */
export type CategoryTotal = { name: string; total: number; count: number }

export function otherByCategory(h: IncomeHistory, year: number): CategoryTotal[] {
  const map = new Map<string, CategoryTotal>()
  for (const it of h.items.filter((i) => i.year === year)) {
    const name = it.category ?? UNCAT
    const c = map.get(name) ?? { name, total: 0, count: 0 }
    c.total = cents(c.total + it.amount)
    c.count++
    map.set(name, c)
  }
  return [...map.values()].sort((a, b) => (a.name === UNCAT ? 1 : b.name === UNCAT ? -1 : b.total - a.total || a.name.localeCompare(b.name)))
}

export const withoutDescription = (h: IncomeHistory, year: number) => h.items.filter((i) => i.year === year && !i.description).length
export const otherTotal = (h: IncomeHistory, year: number) => cents(h.items.filter((i) => i.year === year).reduce((a, i) => a + i.amount, 0))

export const otherTitle = (year: number) => `Outras receitas de ${year}`

export function filterName(f: OtherFilter): string | null {
  return f.kind === 'all' ? null : f.kind === 'nodesc' ? 'Sem descrição' : f.name
}

export function noOtherText(year: number, f: OtherFilter): string {
  if (f.kind === 'nodesc') return `Todas as outras receitas de ${year} têm descrição.`
  if (f.kind === 'cat') return `Não há outras receitas de ${year} em «${f.name}».`
  return `Ainda não há outras receitas em ${year}.`
}

/** The accessible name of an item's row. */
export function otherName(it: OtherIncomeItem): string {
  const when = it.date ? `${Number(it.date.slice(8, 10))} de ${MONTHS_LONG[Number(it.date.slice(5, 7)) - 1]}` : MONTHS_LONG[it.month - 1]
  return `${it.description ?? 'Sem descrição'}, ${it.category ?? UNCAT}, ${when}: ${fmt.eur(it.amount)}`
}
