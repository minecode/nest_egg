import { describe, expect, it } from 'vitest'
import { fmt, type Accounts, type Analytics, type AnalyticsMonth, type Goal, type Summary, type Timeline, type TimelineRow } from './api'
import { categoryForecast, rangeText, RANGE_FEW, RANGE_FLAT, runwayMonths, runwayParts, runwayRange, type ExpenseBasis } from './autonomy'
import { goalPlan } from './goalPlan'
import { goalState } from './goalText'
import {
  availableNow, availableOf, dayOf, goalRows, in12Months, incomeTitle, monthIncome, monthPace, monthTitle,
  compareTitle, explanation, extraLine, MOVERS, MONTH_END_HOW, MONTH_END_HOW_NONE, MONTH_END_NEGATIVE, MONTH_END_NO_FORECAST, MOVERS_LABEL, monthEndChange, monthEndForecast, monthEndLine, monthEndReading, monthTotal, overLimit, overLimitText, reserveParts, netWorth, partShares, NO_FORECAST_COMPARE, paceReading, paceText, receivedOf, riseThreshold, sinceMonthStart, untilDay,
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
  const temporary = Object.entries(current).filter(([k]) => k.startsWith('temporaria|')).reduce((t, [, v]) => t + v, 0)
  months.push(month(year, m, current, { is_current: true, expenses_temporary: temporary }))
  return { today, people: [], other_categories: [], categories: CATS, months }
}
/** The Sumário's forecast of today's month when nothing is registered in it yet: the mean of the 12 months before (the
 *  same window as the categories, so the basis is their sum); with `value`, another forecast of the same month. */
function fc(a: Analytics, today: string, value?: number): ExpenseBasis {
  const { year, month: m } = dayOf(today)
  const c = categoryForecast(a.months, { year, month: m })
  return { value: value ?? Object.values(c.byCategory).reduce((t, v) => t + v, 0), year, month: m }
}
const pace = (a: Analytics, today: string, value?: number) => monthPace(a, today, fc(a, today, value))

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
    expect(sinceMonthStart(285)).toBe(`+285,00${NB}€ desde o início do mês`)
    expect(sinceMonthStart(-20.4)).toBe(`\u221220,40${NB}€ desde o início do mês`)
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

describe('Disponível agora: the limit (#216)', () => {
  const now = availableNow(timeline('2026-12-17', [2025, 1], 30))! // 2 400 € this month
  it('above the limit: how much, in words', () => {
    expect(overLimit(now, 2000)).toBe(400)
    expect(overLimitText(400, 2000)).toBe(`Tens 400,00${NB}€ acima do limite de 2${NB}000,00${NB}€ no Disponível. Podes passar para a poupança.`)
    // the compact density's form (up to 759 px high)
    expect(overLimitText(400, 2000, true)).toBe(`Tens 400,00${NB}€ acima do limite. Podes passar para a poupança.`)
  })
  it('at or below the limit, no limit, or a value of an earlier month: no alert', () => {
    expect(overLimit(now, 2400)).toBeNull()
    expect(overLimit(now, 5000)).toBeNull()
    expect(overLimit(now, null)).toBeNull()
    expect(overLimit(now, 0)).toBeNull()
    expect(overLimit(null, 100)).toBeNull()
    expect(overLimit({ ...now, current: false }, 100)).toBeNull()
  })
})

describe('Património', () => {
  it('now, the change in 12 months and the 13 points of the line (future months left out)', () => {
    const n = netWorth(timeline('2026-12-17', [2025, 1], 30))!
    expect(n.value).toBe(24000)
    expect(n.delta12).toBe(12000)
    expect(n.series).toHaveLength(13)
    expect(n.series[0]).toMatchObject({ year: 2025, month: 12 })
    expect(in12Months(12000)).toBe(`+12${NB}000,00${NB}€ em 12 meses`)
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

describe('{Mês} até agora: the month against the forecast (the whole month, owner decision 2026-12-18; ADR-0006 decision 13)', () => {
  it('every category counts whole, whatever the day: no proportion to the days gone; ±5 % is «Dentro»', () => {
    // forecast = 500 + 300 + 100 = 900, also on 15 Jun (not 500 + 400 × 15/30)
    const p = pace(analytics('2026-06-15', { 'regular|Renda': 500, 'regular|Mercado': 330, 'regular|Restaurantes': 110 }), '2026-06-15')!
    expect(p.forecast).toBeCloseTo(900)
    expect(p.spent).toBe(940)
    expect(p.diff).toBeCloseTo(40)
    expect(p.months).toBe(12)
    expect(p.state).toBe('dentro') // +40 € is within 45 €
    // +30 € is under the category threshold max(10 €, 5 % of 900 € = 45 €): no row
    expect(p.rise).toBeNull()
    expect(p.categories.find((c) => c.category === 'Restaurantes')).toMatchObject({ forecast: 100, spent: 110, extraordinary: false })
  })
  it('a month still running sits below the whole forecast: «abaixo»', () => {
    expect(pace(analytics('2026-06-15', { 'regular|Renda': 500, 'regular|Mercado': 300 }), '2026-06-15')!.state).toBe('abaixo')
    const high = pace(analytics('2026-06-15', { 'regular|Renda': 500, 'regular|Mercado': 500 }), '2026-06-15')!
    expect(high.state).toBe('acima')
    const low = pace(analytics('2026-06-02', { 'regular|Renda': 500 }), '2026-06-02')!
    expect(low.state).toBe('abaixo')
    expect(low.rise).toBeNull()
    expect(low.fall).toMatchObject({ category: 'Mercado' })
  })
  it('the categories furthest above and below: from max(10 €, 5 % of the forecast) (cartao-mes.md R4)', () => {
    expect(riseThreshold(100)).toBe(10)
    expect(riseThreshold(200)).toBe(10)
    expect(riseThreshold(900)).toBeCloseTo(45)
    // a small forecast: only a café of 100 € a month: threshold 10 €
    const small = (cafe: number) => {
      const a = analytics('2026-06-15', {})
      for (const m of a.months) m.by_category = m.is_current ? { 'regular|Restaurantes': cafe, 'regular|Mercado': 0 } : { 'regular|Restaurantes': 100 }
      for (const m of a.months) m.expenses_regular = Object.values(m.by_category).reduce((t, v) => t + v, 0)
      return pace(a, '2026-06-15')!
    }
    expect(small(109.99)).toMatchObject({ forecast: 100, state: 'acima', rise: null }) // +9,99 €
    expect(small(110).rise).toMatchObject({ category: 'Restaurantes', diff: 10 }) // +10 €
    // a large forecast: 5 % (45 €) rules
    const big = (market: number) => pace(analytics('2026-06-15', { 'regular|Renda': 500, 'regular|Mercado': market, 'regular|Restaurantes': 100 }), '2026-06-15')!
    expect(big(344.99).rise).toBeNull()
    expect(big(345).rise).toMatchObject({ category: 'Mercado' })
    // the threshold is 5 % of the forecast the month is compared with (the Sumário's), not of the categories' sum
    const a = analytics('2026-06-15', { 'regular|Renda': 500, 'regular|Mercado': 345, 'regular|Restaurantes': 100 })
    expect(pace(a, '2026-06-15', 1000)!.rise).toBeNull() // 5 % of 1 000 € = 50 €
    // «abaixo» shows it too (owner, 2026-12-18), next to the furthest below
    const below = pace(analytics('2026-06-15', { 'regular|Restaurantes': 300 }), '2026-06-15')!
    expect(below.state).toBe('abaixo')
    expect(below.rise).toMatchObject({ category: 'Restaurantes', diff: 200 })
    expect(below.fall).toMatchObject({ category: 'Renda', diff: -500 })
    // the furthest below also waits for the threshold
    expect(small(90.01).fall).toBeNull() // −9,99 €
    expect(small(90).fall).toMatchObject({ category: 'Restaurantes', diff: -10 })
  })
  it('the explanation place: the categories furthest above and below the forecast, or why there is none', () => {
    const below = pace(analytics('2026-06-15', { 'regular|Renda': 500 }), '2026-06-15')!
    // Mercado (forecast 300) and Restaurantes (100) not spent yet: the furthest below is Mercado
    expect(explanation(below)).toMatchObject({ kind: 'movers', rises: [], falls: [{ category: 'Mercado' }, { category: 'Restaurantes' }] })
    const above = pace(analytics('2026-06-15', { 'regular|Renda': 500, 'regular|Mercado': 500, 'regular|Restaurantes': 100 }), '2026-06-15')!
    expect(above.state).toBe('acima')
    expect(explanation(above)).toMatchObject({ kind: 'movers', rises: [{ category: 'Mercado' }] })
    const within = pace(analytics('2026-06-15', { 'regular|Renda': 500, 'regular|Mercado': 330, 'regular|Restaurantes': 110 }), '2026-06-15')!
    expect(explanation(within)).toEqual({ kind: 'empty' })
    // no forecast: no state, and why (never the history instead)
    const none = monthPace(analytics('2026-06-15', { 'regular|Renda': 500 }), '2026-06-15', null)!
    expect(explanation(none)).toEqual({ kind: 'no-forecast' })
    expect(NO_FORECAST_COMPARE).toBe('Ainda não há despesa prevista para comparar.')
  })
  it('the texts of the card: the extraordinary line, the box name, the bar name', () => {
    expect(extraLine(0)).toBe(`+ 0,00${NB}€ de despesas extraordinárias`)
    expect(extraLine(410)).toBe(`+ 410,00${NB}€ de despesas extraordinárias`)
    // ADR-0006 decisions 9 and 13: the total against the Sumário's forecast, always
    const b = { value: 780.55, year: 2027, month: 1 }
    expect(compareTitle(b)).toBe(`Total face ao previsto de 780,55${NB}€`)
    expect(compareTitle(null)).toBe('Total face ao previsto')
    expect(paceReading(650, b)).toBe(`Total: 650,00${NB}€, face ao previsto de 780,55${NB}€`)
    expect(MOVERS_LABEL).toBe('Categorias mais afastadas do previsto')
  })
  it('31 December: the same whole month', () => {
    const p = pace(analytics('2026-12-31', { 'regular|Renda': 500, 'regular|Mercado': 300, 'regular|Restaurantes': 100 }), '2026-12-31')!
    expect(p.forecast).toBeCloseTo(900)
    expect(p.state).toBe('dentro')
    expect(monthTitle(p.month)).toBe('Dezembro até agora')
    expect(untilDay(p.day, p.month)).toBe('até 31 dez')
  })
  it('1 January: the forecast of January comes from the 12 months of the year before', () => {
    const a = analytics('2027-01-01', { 'regular|Renda': 500 })
    const p = pace(a, '2027-01-01')!
    expect(p).toMatchObject({ year: 2027, month: 1, day: 1, months: 12 })
    expect(p.forecast).toBeCloseTo(900)
    expect(p.state).toBe('abaixo')
    expect(monthTitle(1)).toBe('Janeiro até agora')
  })
  it('extraordinary expenses: in the total and in the forecast, listed apart; no forecast: no state; no month: null', () => {
    const p = pace(analytics('2026-06-15', { 'regular|Renda': 500, 'temporaria|Obras': 2000 }), '2026-06-15')!
    expect(p.spent).toBe(500)
    expect(p.temporary).toBe(2000)
    // compared: the total (regular + extraordinary) against the forecast
    expect(p.compared).toBe(2500)
    expect(p.state).toBe('acima')
    // #200: listed by category (a new one the list does not know yet keeps its name); never among the movers:
    // regular categories only (owner, 2026-12-18, #211)
    expect(p.extraordinary).toEqual([{ key: 'temporaria|Obras', category: 'Obras', group: null, extraordinary: true, spent: 2000, forecast: 0, diff: 2000 }])
    expect([...p.rises, ...p.falls].some((c) => c.extraordinary)).toBe(false)
    const fresh2 = pace(analytics('2026-06-15', { 'regular|Renda': 500, 'temporaria|Pneus novos': 80, 'temporaria|Obras': 2000 }), '2026-06-15')!
    expect(fresh2.extraordinary.map((c) => c.category)).toEqual(['Obras', 'Pneus novos'])
    expect(monthTotal(fresh2)).toBeCloseTo(2580)
    // an extraordinary category of an earlier month has its forecast (its mean, the months without it as 0)
    const a = analytics('2026-06-15', { 'regular|Renda': 500 })
    a.months[0].by_category = { ...a.months[0].by_category, 'temporaria|Obras': 1200 }
    const withPast = pace(a, '2026-06-15')!
    expect(withPast.extraordinary).toMatchObject([{ key: 'temporaria|Obras', spent: 0, forecast: 100, diff: -100 }])
    expect(withPast.forecast).toBeCloseTo(1000)
    // without extraordinary spending: the total equals the regulars
    const without = pace(analytics('2026-06-15', { 'regular|Renda': 500 }), '2026-06-15')!
    expect(without.extraordinary).toEqual([])
    expect(monthTotal(without)).toBe(500)
    const noForecast = monthPace(analytics('2026-06-15', { 'regular|Renda': 500 }), '2026-06-15', null)!
    expect(noForecast).toMatchObject({ forecast: null, basis: null, state: null, rise: null, rises: [], falls: [] })
    const fresh: Analytics = { today: '2026-06-15', people: [], other_categories: [], categories: CATS, months: [month(2026, 6, { 'regular|Renda': 500 })] }
    expect(monthPace({ ...fresh, months: [] }, '2026-06-15', null)).toBeNull()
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
    expect(receivedOf(1850, 3250)).toBe(`1${NB}850,00${NB}€ de 3${NB}250,00${NB}€ recebidos`)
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
  it('whole months of the Disponível and the savings over the monthly expense', () => {
    expect(runwayMonths(3000, 5000, 1000)).toBe(8)
    expect(runwayMonths(3000, null, 1100)).toBe(2)
    expect(runwayMonths(3000, 5000, null)).toBeNull()
    expect(runwayMonths(null, 5000, 1000)).toBeNull()
  })
})

describe('Património: the four totals of the Sumário (#201)', () => {
  const t = (v: Partial<TimelineRow>) => ({ today: '2026-12-17', rows: [row(2026, 12, v)], sheet_end: null,
    projection: { until: null, income_growth: 0, expense_growth: 0, return_savings: 0, return_investments: 0 } }) as Timeline
  it('the parts largest first, their shares of the ring; the total equal to their sum: no difference', () => {
    const n = netWorth(t({ available: 2000, savings: 5000, investments: 3000, other_accounts: null, total: 10000 }))!
    expect(n.parts.map((p) => [p.label, p.value])).toEqual([['Poupanças', 5000], ['Investimentos', 3000], ['Disponível', 2000]])
    expect(n.difference).toBeNull()
    const sh = partShares(n.parts)
    expect(sh.get('savings')).toBeCloseTo(0.5)
    expect(sh.get('available')).toBeCloseTo(0.2)
  })
  it('a negative balance (a credit card in Outras contas) is out of the ring: no share; the total is the workbook\'s', () => {
    const n = netWorth(t({ available: 2000, savings: 3000, investments: 0, other_accounts: -250, total: 4750 }))!
    expect(n.parts.map((p) => p.label)).toEqual(['Poupanças', 'Disponível', 'Outras contas'])
    const sh = partShares(n.parts)
    expect(sh.get('other')).toBeNull()
    expect(sh.get('savings')).toBeCloseTo(0.6)
    expect(n.difference).toBeNull()
  })
  it('a total that is not the sum of the parts (more than 1 €): the difference, for «Diferença para o total»', () => {
    expect(netWorth(t({ available: 100, savings: 100, total: 250 }))!.difference).toBeCloseTo(50)
    expect(netWorth(t({ available: 100, savings: 100, total: 200.5 }))!.difference).toBeNull()
  })
})

describe('Disponível: the end of the month (#201, owner decision 5)', () => {
  const disp = (value: number, current = true) => ({ value, delta: 0, year: 2026, month: 12, current, savings: 0, investments: 0 })
  const B = (value: number) => ({ value, year: 2026, month: 12 })
  it('today + pending incomes − what is missing of the month\'s total to the forecast', () => {
    // 2 140,50 € today, 1 400 € still to receive, 575,10 € spent of a forecast of 683,38 €
    const f = monthEndForecast(disp(2140.5), 1400, { basis: B(683.38), compared: 575.1 })!
    expect(f.value).toBeCloseTo(2140.5 + 1400 - 108.28)
    expect(f.delta).toBeCloseTo(1291.72)
    expect(monthEndLine(12, f)).toBe(`Previsão de 3${NB}432,22${NB}€ no final de dezembro`)
    expect(monthEndLine(12, f, true)).toBe(`Previsão de 3${NB}432,22${NB}€ no final do mês`)
    expect(monthEndChange(f)).toBe(`mais 1${NB}291,72${NB}€ do que hoje`)
    expect(monthEndReading(12, f)).toBe(`Disponível previsto no final de dezembro: cerca de 3${NB}432,22${NB}€, mais 1${NB}291,72${NB}€ do que hoje`)
  })
  it('everything received: only the spending still missing; «menos … do que hoje»', () => {
    const f = monthEndForecast(disp(2140.5), 0, { basis: B(683.38), compared: 575.1 })!
    expect(f.value).toBeCloseTo(2032.22)
    expect(monthEndChange(f)).toBe(`menos 108,28${NB}€ do que hoje`)
  })
  it('spending already above the forecast: nothing more is missing (max(0)), so the end is today + pending', () => {
    const f = monthEndForecast(disp(1000), 200, { basis: B(600), compared: 750 })!
    expect(f).toEqual({ value: 1200, delta: 200 })
  })
  it('a negative forecast: the value with the minus sign and the warning sentence', () => {
    const f = monthEndForecast(disp(100), 0, { basis: B(900), compared: 300 })!
    expect(f.value).toBe(-500)
    expect(monthEndLine(12, f)).toBe(`Previsão de \u2212500,00${NB}€ no final de dezembro`)
    expect(MONTH_END_NEGATIVE).toBe('As receitas que faltam não chegam para as despesas previstas do mês.')
    expect(monthEndReading(12, f)).toBe(`Disponível previsto no final de dezembro: cerca de \u2212500,00${NB}€, as receitas que faltam não chegam para as despesas previstas do mês`)
  })
  it('no forecast expense or no Disponível of the current month: «Sem previsão», no other estimate', () => {
    expect(monthEndForecast(disp(1000), 200, { basis: null, compared: 100 })).toBeNull()
    expect(monthEndForecast(disp(1000), 200, null)).toBeNull()
    expect(monthEndForecast(disp(1000, false), 200, { basis: B(600), compared: 100 })).toBeNull()
    // with history but no forecast expense: none (the month card's pace without a basis)
    expect(monthEndForecast(disp(1000), 200, monthPace(analytics('2026-12-17', { 'regular|Renda': 500 }), '2026-12-17', null))).toBeNull()
    expect(monthEndLine(12, null)).toBe('Sem previsão para o final de dezembro')
    expect(MONTH_END_NO_FORECAST).toBe('Ainda não há despesa prevista.')
    expect(monthEndReading(12, null)).toBe('Disponível previsto no final de dezembro: sem previsão')
    expect(MONTH_END_HOW_NONE).toBe('Sem previsão para o final do mês: ainda não há despesa prevista.')
    expect(MONTH_END_HOW).toMatch(/menos o que falta do total das despesas do mês para chegar à despesa prevista\. A despesa prevista inclui as despesas extraordinárias\.$/)
  })
  it('31 December and 1 January: the month of today, from the engine\'s date', () => {
    const t31 = timeline('2026-12-31', [2025, 1], 24)
    const a31 = analytics('2026-12-31', { 'regular|Renda': 500 })
    const f31 = monthEndForecast(availableNow(t31), 0, pace(a31, '2026-12-31'))!
    expect(f31.value).toBeCloseTo(2400 - 400)
    expect(monthEndLine(12, f31)).toMatch(/^Previsão de .* no final de dezembro$/)
    // 1 January: January's Disponível and January's pace (its forecast from Jan..Dec 2026)
    const t1 = timeline('2027-01-01', [2025, 1], 25)
    const a1 = analytics('2027-01-01', {})
    const f1 = monthEndForecast(availableNow(t1), 0, pace(a1, '2027-01-01'))!
    expect(f1.value).toBeCloseTo(2500 - 900)
    expect(monthEndLine(1, f1)).toMatch(/^Previsão de .* no final de janeiro$/)
    // 1 January before the year is prepared: no January row → no forecast
    const t1b = timeline('2027-01-01', [2025, 1], 24)
    expect(monthEndForecast(availableNow(t1b), 0, pace(a1, '2027-01-01'))).toBeNull()
    // nor without the forecast of January (no 2027 in the Sumário): «Sem previsão»
    expect(monthEndForecast(availableNow(t1), 0, monthPace(a1, '2027-01-01', null))).toBeNull()
  })
})

describe('Autonomia: the interval «entre X e Y meses» (#201)', () => {
  // regular 500 ± 50 in turns, and an extraordinary 300 € once: σ_total > σ_regular
  const months = (today: string, n: number, extra = true) => {
    const { year, month: m } = dayOf(today)
    const out: AnalyticsMonth[] = []
    for (let i = n; i >= 1; i--) {
      const ti = year * 12 + m - 1 - i
      const reg = i % 2 ? 550 : 450
      out.push({ ...analytics(today, {}).months[0], year: Math.floor(ti / 12), month: (ti % 12) + 1, expenses_regular: reg,
        expenses_temporary: extra && i === 3 ? 300 : 0 })
    }
    return out
  }
  it('worst case with the total spending\'s σ, best case with the regular σ; X ≤ ⌊R/u⌋ ≤ Y', () => {
    const ms = months('2026-06-15', 12)
    const r = runwayRange(ms, '2026-06-15', 10000, 500)!
    expect(r.months).toBe(12)
    const u = 500
    expect(r.lo).toBeLessThanOrEqual(Math.floor(10000 / u))
    expect(r.hi).toBeGreaterThanOrEqual(Math.floor(10000 / u))
    // without the extraordinary month the worst case is better (σ_total = σ_regular)
    expect(runwayRange(months('2026-06-15', 12, false), '2026-06-15', 10000, 500)!.lo).toBeGreaterThan(r.lo)
    expect(rangeText(r.lo, r.hi)).toBe(`entre ${r.lo} e ${r.hi} meses`)
    expect(rangeText(0, 1)).toBe('entre 0 e 1 mês')
  })
  it('fewer than 6 months: null (the note); the same spending every month: X = Y (no variation)', () => {
    expect(runwayRange(months('2026-06-15', 5), '2026-06-15', 10000, 500)).toBeNull()
    expect(RANGE_FEW).toBe('Ainda não há 6 meses de despesas para mostrar a variação.')
    const flat = months('2026-06-15', 8, false).map((m) => ({ ...m, expenses_regular: 500 }))
    expect(runwayRange(flat, '2026-06-15', 10000, 500)).toMatchObject({ lo: 20, hi: 20 })
    expect(RANGE_FLAT).toBe('Não muda com a variação das despesas.')
    expect(runwayRange(flat, '2026-06-15', null, 500)).toBeNull()
    // no forecast: no interval
    expect(runwayRange(flat, '2026-06-15', 10000, null)).toBeNull()
  })
  it('31 December and 1 January: the 12 months before today, across the turn of the year', () => {
    const dec = runwayRange(months('2026-12-31', 12), '2026-12-31', 10000, 500)!
    expect(dec.months).toBe(12)
    // 1 January 2027 without the new year's sheets: the same months (Jan..Dec 2026), the same interval
    const jan = runwayRange(months('2026-12-31', 12).map((m) => ({ ...m })), '2027-01-01', 10000, 500)
    expect(jan).toMatchObject({ months: 11 }) // Jan 2026..Nov 2026 + Dec 2026 = [today−12, today−1]: Dec 2025 is out
    expect(runwayRange(months('2027-01-01', 12), '2027-01-01', 10000, 500)).toMatchObject({ months: 12 })
  })
})

describe('money formats of the overview (#200: with cents)', () => {
  it('cents with the shared formatter; a signed variant with U+2212 for minus, from the value rounded to cents', () => {
    expect(fmt.eur(6420.55)).toBe(`6${NB}420,55${NB}€`)
    expect(fmt.eur(123456.78)).toBe(`123${NB}456,78${NB}€`)
    expect(fmt.eurSigned(285.4)).toBe(`+285,40${NB}€`)
    expect(fmt.eurSigned(-1234.5)).toBe(`\u22121${NB}234,50${NB}€`)
    expect(fmt.eurSigned(0.004)).toBe(`0,00${NB}€`)
    expect(fmt.eurSigned(-0.004)).toBe(`0,00${NB}€`)
    expect(fmt.eurSigned(-0)).toBe(`0,00${NB}€`)
    expect(fmt.eurSigned(0.005)).toBe(`+0,01${NB}€`)
    expect(fmt.eurSigned(-0.005)).toBe(`\u22120,01${NB}€`)
    // the overview's texts keep the cents (they were whole euros before #200)
    expect(sinceMonthStart(284.8)).toBe(`+284,80${NB}€ desde o início do mês`)
    expect(in12Months(-20.4)).toBe(`\u221220,40${NB}€ em 12 meses`)
  })
})

describe('paceText: the state with the gap in euros (owner, 2026-12-18)', () => {
  it('says how far below or above the forecast, and keeps «Dentro do previsto» without a figure', () => {
    expect(paceText('abaixo', -108.28)).toBe(`108,28${NB}€ abaixo do previsto`)
    expect(paceText('acima', 38.2)).toBe(`38,20${NB}€ acima do previsto`)
    expect(paceText('dentro', 12)).toBe('Dentro do previsto')
    expect(paceText('acima', null)).toBe('Acima do previsto')
  })
})

describe('the month card lists the 3 categories furthest above and the 3 furthest below (owner, 2026-12-18)', () => {
  it('keeps the furthest first and stops at MOVERS each side', () => {
    const keys = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].map((n) => `regular|${n}`)
    const cats: Analytics['categories'] = keys.map((key) => ({ key, section: 'regular', group: 'Casa', category: key.slice(8) }))
    // forecast 100 each (800 in all, threshold 40 €); this month: A..D above by 50..200, E..H below by 50..100
    const past = Object.fromEntries(keys.map((k) => [k, 100]))
    const now: Record<string, number> = { 'regular|A': 300, 'regular|B': 250, 'regular|C': 200, 'regular|D': 150, 'regular|E': 0, 'regular|F': 20, 'regular|G': 40, 'regular|H': 50 }
    const months: AnalyticsMonth[] = []
    for (let m = 1; m <= 5; m++) months.push(month(2026, m, past))
    months.push(month(2026, 6, now, { is_current: true }))
    const a: Analytics = { today: '2026-06-15', people: [], other_categories: [], categories: cats, months }
    const p = pace(a, '2026-06-15')!
    expect(p.months).toBe(5) // a younger file: the forecast's window has 5 months
    expect(MOVERS).toBe(3)
    expect(p.rises.map((c) => c.category)).toEqual(['A', 'B', 'C'])
    expect(p.falls.map((c) => c.category)).toEqual(['E', 'F', 'G'])
    expect(explanation(p)).toMatchObject({ kind: 'movers', rises: [{ category: 'A' }, { category: 'B' }, { category: 'C' }] })
  })
})

describe('Autonomia: where the months come from, by account type (owner, 2026-12-18)', () => {
  const now = { value: 1200, delta: 0, year: 2026, month: 12, current: true, savings: 6000, investments: 3400 }
  it('without the accounts sheet: the Disponível, the Sumário\'s savings and investments', () => {
    expect(reserveParts(now, null, '2026-12-18')).toEqual([
      { key: 'available', label: 'Disponível', value: 1200 },
      { key: 'savings', label: 'Poupanças', value: 6000, bucket: 'Poupança' },
      { key: 'investments', label: 'Investimentos', value: 3400, bucket: 'Investimento' },
    ])
    // the runway counts the investments too: 10 600 € at 100 € a month, split so it adds up
    expect(runwayParts(reserveParts(now, null, '2026-12-18'), 100)).toEqual({ total: 106, parts: [
      { key: 'available', label: 'Disponível', value: 1200, months: 12 },
      { key: 'savings', label: 'Poupanças', value: 6000, bucket: 'Poupança', months: 60 },
      { key: 'investments', label: 'Investimentos', value: 3400, bucket: 'Investimento', months: 34 },
    ] })
  })
  it('with the accounts sheet: savings and investment accounts by type, balance at today, inactive and other buckets out', () => {
    const pt = (year: number, month: number, saldo: number) => ({ year, month, reforco: 0, rendimento: 0, liquidacao: 0, saldo })
    const acc = {
      enabled: true, types: [], movements: [], buckets: [], main: [], today: '2026-12-18',
      accounts: [
        { row: 1, name: 'DP 1', type: 'Depósito a prazo', bucket: 'Poupança', initial: 0, active: true, note: null },
        { row: 2, name: 'DP 2', type: 'Depósito a prazo', bucket: 'Poupança', initial: 0, active: true, note: null },
        { row: 3, name: 'Reforma', type: 'PPR', bucket: 'Investimento', initial: 0, active: true, note: null },
        { row: 4, name: 'Cartão', type: 'Cartão', bucket: 'Outras contas', initial: 0, active: true, note: null },
      ],
      // DP 2's January 2027 balance is in the future: December counts
      balances: { 'DP 1': [pt(2026, 11, 900), pt(2026, 12, 1000)], 'DP 2': [pt(2026, 12, 500), pt(2027, 1, 9999)], Reforma: [pt(2026, 12, 2000)], Cartão: [pt(2026, 12, 300)] },
    } as unknown as Accounts
    // the Sumário's totals are what the accounts add up to (#209: otherwise a part «Outras poupanças» makes up the difference)
    expect(reserveParts({ ...now, savings: 1500, investments: 2000 }, acc, '2026-12-18')).toEqual([
      { key: 'available', label: 'Disponível', value: 1200 },
      { key: 'type|Depósito a prazo', label: 'Depósito a prazo', value: 1500, bucket: 'Poupança' },
      { key: 'type|PPR', label: 'PPR', value: 2000, bucket: 'Investimento' },
    ])
  })
  it('keeps the Disponível first, the rest by size, and joins the smallest in «Restantes» past 4 parts', () => {
    const r = runwayParts([
      { key: 'available', label: 'Disponível', value: 50 },
      { key: 'a', label: 'A', value: 400 }, { key: 'b', label: 'B', value: 300 }, { key: 'c', label: 'C', value: 200 }, { key: 'd', label: 'D', value: 100 },
    ], 100)!
    expect(r.total).toBe(10)
    expect(r.parts.map((p) => p.label)).toEqual(['Disponível', 'A', 'B', 'Restantes'])
    expect(r.parts.at(-1)!.value).toBe(300)
    expect(r.parts.reduce((s, p) => s + p.months, 0)).toBe(10)
    expect(runwayParts([{ key: 'available', label: 'Disponível', value: -50 }], 100)).toEqual({ total: 0, parts: [] })
    expect(runwayParts([{ key: 'available', label: 'Disponível', value: 50 }], 0)).toBeNull()
  })
})
