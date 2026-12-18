import { describe, expect, it } from 'vitest'
import { fmt, type Analytics, type AnalyticsMonth, type Goal, type Summary, type Timeline, type TimelineRow } from './api'
import { runwayMonths, usualMonth } from './autonomy'
import { goalPlan } from './goalPlan'
import { goalState } from './goalText'
import {
  availableNow, availableOf, dayOf, goalRows, in12Months, incomeTitle, monthIncome, monthPace, monthTag, monthTitle,
  netWorth, receivedOf, runwayBasis, sinceMonthStart, sparkLabel, untilDay,
} from './overviewData'

// invented numbers only
const NB = '\u00a0'

const row = (year: number, month: number, v: Partial<TimelineRow> = {}, today = '2026-12-17'): TimelineRow => ({
  year, month, is_future: year * 12 + month > Number(today.slice(0, 4)) * 12 + Number(today.slice(5, 7)), event: null,
  income: null, expenses: null, expenses_forecast: null, balance: null, savings: null, investments: null, available: null,
  other_accounts: null, total: null, total_forecast: null, ...v,
})
/** 24 months of a timeline ending in `last`, with total = 1000 × index and available = 100 × index. */
function timeline(today: string, from: [number, number], count: number): Timeline {
  const rows: TimelineRow[] = []
  for (let i = 0; i < count; i++) {
    const t = from[0] * 12 + from[1] - 1 + i
    const y = Math.floor(t / 12), m = (t % 12) + 1
    rows.push(row(y, m, { total: 1000 * (i + 1), available: 100 * (i + 1), savings: 10 * (i + 1) }, today))
  }
  return { today, rows, sheet_end: null, projection: { until: null, income_growth: 0, expense_growth: 0, return_savings: 0, return_investments: 0 } }
}

const month = (year: number, m: number, byCat: Record<string, number>, extra: Partial<AnalyticsMonth> = {}): AnalyticsMonth => {
  const regular = Object.entries(byCat).filter(([k]) => k.startsWith('regular|')).reduce((s, [, v]) => s + v, 0)
  return {
    year, month: m, is_future: false, is_current: false, income: 0, income_forecast: 0, income_expected: 0, pending: 0,
    by_person: {}, other_income: 0, other_by_category: {}, expenses: regular, expenses_regular: regular, expenses_temporary: 0,
    expenses_projected: regular, expenses_forecast_avg: null, by_category: byCat, net_worth: null, savings: null, investments: null,
    available: null, event: null, ...extra,
  }
}
const CATS: Analytics['categories'] = [
  { key: 'regular|Renda', section: 'regular', group: 'Casa', category: 'Renda' },
  { key: 'regular|Mercado', section: 'regular', group: 'Casa', category: 'Mercado' },
  { key: 'regular|Restaurantes', section: 'regular', group: 'Lazer', category: 'Restaurantes' },
  { key: 'temporaria|Obras', section: 'temporaria', group: null, category: 'Obras' },
]
/** 12 previous months: rent 500 every month (steady), market 250/350 and restaurants 50/150 in turns (means
 *  300 and 100, not steady); then the current one. */
function analytics(today: string, current: Record<string, number>): Analytics {
  const { year, month: m } = dayOf(today)
  const months: AnalyticsMonth[] = []
  for (let i = 12; i >= 1; i--) {
    const t = year * 12 + m - 1 - i
    const odd = i % 2 ? 50 : -50
    months.push(month(Math.floor(t / 12), (t % 12) + 1, { 'regular|Renda': 500, 'regular|Mercado': 300 + odd, 'regular|Restaurantes': 100 + odd }))
  }
  months.push(month(year, m, current, { is_current: true, expenses_temporary: current['temporaria|Obras'] ?? 0 }))
  return { today, people: [], other_categories: [], categories: CATS, months }
}

describe('dayOf', () => {
  it('reads the engine date as a calendar date (no UTC shift), with the days of the month', () => {
    expect(dayOf('2027-01-01')).toEqual({ year: 2027, month: 1, day: 1, daysInMonth: 31 })
    expect(dayOf('2028-02-10')).toEqual({ year: 2028, month: 2, day: 10, daysInMonth: 29 })
  })
})

describe('Disponível agora', () => {
  it('value of this month and the change since the end of the previous month', () => {
    const a = availableNow(timeline('2026-12-17', [2025, 1], 30))!
    expect(a).toMatchObject({ year: 2026, month: 12, value: 2400, delta: 100 })
    expect(sinceMonthStart(285)).toBe(`+285${NB}€ desde o início do mês`)
    expect(sinceMonthStart(-20.4)).toBe(`\u221220${NB}€ desde o início do mês`)
  })
  it('1 January: the previous month is December of the year before', () => {
    const a = availableNow(timeline('2027-01-01', [2025, 1], 30))!
    expect(a).toMatchObject({ year: 2027, month: 1, value: 2500, delta: 100, current: true })
  })
  it('31 December: still December, compared with November', () => {
    expect(availableNow(timeline('2026-12-31', [2025, 1], 30))).toMatchObject({ year: 2026, month: 12, delta: 100 })
  })
  it('1 January with the app\'s projection in January (extrapolated): the last real month, said so; never the projection', () => {
    const t = timeline('2027-01-01', [2025, 1], 24) // real rows up to Dec 2026
    t.rows.push(row(2027, 1, { available: 999_999, total: 999_999, savings: 999_999, extrapolated: true }, '2027-01-01'))
    const a = availableNow(t)!
    expect(a).toMatchObject({ year: 2026, month: 12, value: 2400, current: false, savings: 240 })
    expect(availableOf(a.year, a.month)).toBe('Valor de dezembro de 2026.')
    const n = netWorth(t)!
    expect(n).toMatchObject({ year: 2026, month: 12, value: 24000, delta12: 12000 })
    expect(n.series.at(-1)).toMatchObject({ year: 2026, month: 12 })
  })
  it('no previous month: no delta; no value: null', () => {
    expect(availableNow(timeline('2026-12-17', [2026, 12], 3))).toMatchObject({ value: 100, delta: null })
    const t = timeline('2026-12-17', [2026, 1], 12)
    t.rows = t.rows.map((r) => ({ ...r, available: null }))
    expect(availableNow(t)).toBeNull()
  })
})

describe('Património', () => {
  it('now, the change in 12 months and the 13 points of the line (future months left out)', () => {
    const n = netWorth(timeline('2026-12-17', [2025, 1], 30))!
    expect(n.value).toBe(24000)
    expect(n.delta12).toBe(12000)
    expect(n.series).toHaveLength(13)
    expect(n.series[0]).toMatchObject({ year: 2025, month: 12 })
    expect(in12Months(12000)).toBe(`+12${NB}000${NB}€ em 12 meses`)
    expect(sparkLabel(n.series)).toBe(`Património de dez 2025 a dez 2026: de 12${NB}000${NB}€ a 24${NB}000${NB}€`)
  })
  it('1 January: 12 months back is January of the previous year', () => {
    const n = netWorth(timeline('2027-01-01', [2025, 1], 30))!
    expect(n).toMatchObject({ year: 2027, month: 1, value: 25000, delta12: 12000 })
    expect(n.series[0]).toMatchObject({ year: 2026, month: 1 })
  })
  it('a file younger than 12 months: no 12-month change', () => {
    expect(netWorth(timeline('2026-12-17', [2026, 6], 9))!.delta12).toBeNull()
  })
})

describe('{Mês} até agora: the month against «o habitual» (the whole habitual month, owner decision 2026-12-18)', () => {
  it('every category counts whole, whatever the day: no proportion to the days gone; ±5 % is «Dentro»', () => {
    // habitual = 500 + 300 + 100 = 900, also on 15 Jun (not 500 + 400 × 15/30)
    const p = monthPace(analytics('2026-06-15', { 'regular|Renda': 500, 'regular|Mercado': 330, 'regular|Restaurantes': 110 }), '2026-06-15')!
    expect(p.habitual).toBeCloseTo(900)
    expect(p.spent).toBe(940)
    expect(p.diff).toBeCloseTo(40)
    expect(p.months).toBe(12)
    expect(p.state).toBe('dentro') // +40 € is within 45 €
    expect(p.rise).toMatchObject({ category: 'Mercado' })
    expect(p.rise!.diff).toBeCloseTo(30)
    expect(p.categories.find((c) => c.category === 'Restaurantes')).toMatchObject({ habitual: 100, spent: 110 })
  })
  it('a month still running sits below the whole habitual month: «abaixo»', () => {
    expect(monthPace(analytics('2026-06-15', { 'regular|Renda': 500, 'regular|Mercado': 300 }), '2026-06-15')!.state).toBe('abaixo')
    const high = monthPace(analytics('2026-06-15', { 'regular|Renda': 500, 'regular|Mercado': 500 }), '2026-06-15')!
    expect(high.state).toBe('acima')
    const low = monthPace(analytics('2026-06-02', { 'regular|Renda': 500 }), '2026-06-02')!
    expect(low.state).toBe('abaixo')
    expect(low.rise).toBeNull()
  })
  it('31 December: the same whole month', () => {
    const p = monthPace(analytics('2026-12-31', { 'regular|Renda': 500, 'regular|Mercado': 300, 'regular|Restaurantes': 100 }), '2026-12-31')!
    expect(p.habitual).toBeCloseTo(900)
    expect(p.state).toBe('dentro')
    expect(monthTitle(p.month)).toBe('Dezembro até agora')
    expect(untilDay(p.day, p.month)).toBe('até 31 dez')
  })
  it('1 January: the habitual comes from the 12 months of the year before', () => {
    const a = analytics('2027-01-01', { 'regular|Renda': 500 })
    const p = monthPace(a, '2027-01-01')!
    expect(p).toMatchObject({ year: 2027, month: 1, day: 1, months: 12 })
    expect(p.habitual).toBeCloseTo(900)
    expect(p.state).toBe('abaixo')
    expect(monthTitle(1)).toBe('Janeiro até agora')
    expect(monthTag(1)).toBe('despesas de janeiro')
  })
  it('extraordinary expenses stay apart; no history: no state; no month: null', () => {
    const p = monthPace(analytics('2026-06-15', { 'regular|Renda': 500, 'temporaria|Obras': 2000 }), '2026-06-15')!
    expect(p.spent).toBe(500)
    expect(p.temporary).toBe(2000)
    const fresh: Analytics = { today: '2026-06-15', people: [], other_categories: [], categories: CATS, months: [month(2026, 6, { 'regular|Renda': 500 })] }
    expect(monthPace(fresh, '2026-06-15')).toMatchObject({ habitual: null, state: null, rise: null })
    expect(monthPace({ ...fresh, months: [] }, '2026-06-15')).toBeNull()
  })
})

describe('Receitas do mês', () => {
  const summary = {
    year: 2026, people: ['Ana', 'Bruno'], months: [{
      month: 12, income_by_person: { Ana: 1800, Bruno: 0 }, income_by_person_expected: { Ana: 1800, Bruno: 1400 },
      other_income: 50, income: 1850, income_expected: 3250, pending: 1400,
    }],
  } as unknown as Summary
  it('per source: each pay (received when marked) and other income; the totals', () => {
    const m = monthIncome(summary, 12)!
    expect(m.sources.map((s) => [s.name, s.done])).toEqual([['Ana', true], ['Bruno', false], ['Outras receitas', true]])
    expect(m).toMatchObject({ received: 1850, expected: 3250, pending: 1400 })
    expect(incomeTitle(12)).toBe('Receitas de dezembro')
    expect(receivedOf(1850, 3250)).toBe(`1${NB}850${NB}€ de 3${NB}250${NB}€ recebidos`)
  })
  it('a month that is not in the year: null', () => {
    expect(monthIncome(summary, 1)).toBeNull()
  })
})

describe('Objetivos', () => {
  const goal = (row: number, name: string, value: number, target: string): Goal => ({
    row, name, value, date: target, target_date: target, precision: 'mes', metric: 'total', metric_label: 'Património', note: null,
    current: null, progress: null, projected: null, beyond_projection: false, months_left: 0, missing: null, monthly_needed: null,
    status: 'no_caminho', created: null, tracking: null,
  })
  it('state in words, late ones first, reached ones last', () => {
    // net worth grows 1000 a month and is 24 000 in Dec 2026
    const t = timeline('2026-12-17', [2025, 1], 24)
    const rows = goalRows([
      goal(1, 'Atingido', 20000, '2027-06-01'),
      goal(2, 'A tempo', 30000, '2027-12-01'),
      goal(3, 'Atrasado', 60000, '2027-06-01'),
      goal(4, 'Quase', 25000, '2027-06-01'),
      { ...goal(5, 'Sem prazo', 90000, ''), target_date: '' },
      goal(6, 'Passou', 50000, '2026-06-01'),
    ], t.rows, t.today)
    expect(rows.map((r) => [r.goal.name, r.state])).toEqual([
      ['Passou', 'prazo passou'], ['Atrasado', 'atrasado'], ['Quase', 'quase atingido'], ['A tempo', 'a tempo'], ['Sem prazo', 'sem prazo'], ['Atingido', 'atingido'],
    ])
  })
  it('the same state as Planear › Objetivos (one helper, goalText.goalState)', () => {
    const t = timeline('2026-12-17', [2025, 1], 24)
    const goals = [goal(1, 'A', 20000, '2027-06-01'), goal(2, 'B', 60000, '2027-06-01'), goal(3, 'C', 50000, '2026-06-01')]
    for (const r of goalRows(goals, t.rows, t.today)) expect(r.state).toBe(goalState(r.goal, goalPlan(r.goal, t.rows, t.today)))
  })
})

describe('Autonomia (autonomy.ts, one calculation for every page)', () => {
  it('the usual month comes from [today − 12, today − 1], even without the current month (1 January, year not prepared)', () => {
    const a = analytics('2027-01-01', {})
    a.months = a.months.filter((m) => m.year === 2026) // no 2027 in the file
    const u = usualMonth(a.months, '2027-01-01')!
    expect(u.months).toBe(12)
    expect(u.value).toBeCloseTo(900)
    expect(runwayMonths(2400, 240, u.value)).toBe(2)
    expect(runwayBasis(u.value)).toBe(`com o Disponível e as poupanças, ao ritmo de 900${NB}€ por mês`)
    expect(usualMonth([], '2027-01-01')).toBeNull()
  })
  it('whole months of the Disponível and the savings over the habitual month', () => {
    expect(runwayMonths(3000, 5000, 1000)).toBe(8)
    expect(runwayMonths(3000, null, 1100)).toBe(2)
    expect(runwayMonths(3000, 5000, null)).toBeNull()
    expect(runwayMonths(null, 5000, 1000)).toBeNull()
  })
})

describe('money formats of the overview', () => {
  it('whole euros, a sign always written (U+2212 for minus)', () => {
    expect(fmt.eur0(6420.55)).toBe(`6${NB}421${NB}€`)
    expect(fmt.eur0Signed(0.3)).toBe(`0${NB}€`)
    expect(fmt.eur0Signed(-1234)).toBe(`\u22121${NB}234${NB}€`)
    // the sign comes from the rounded value; halves go away from zero on both sides; never «−0 €»
    expect(fmt.eur0Signed(0.5)).toBe(`+1${NB}€`)
    expect(fmt.eur0Signed(-0.5)).toBe(`\u22121${NB}€`)
    expect(fmt.eur0Signed(-0.4)).toBe(`0${NB}€`)
    expect(fmt.eur0(-0.4)).toBe(`0${NB}€`)
    expect(fmt.eur0(-0)).toBe(`0${NB}€`)
    expect(fmt.eur0(-0.5)).toBe(`-1${NB}€`)
  })
})
