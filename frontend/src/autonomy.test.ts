import { describe, expect, it } from 'vitest'
import type { Accounts, AnalyticsMonth, EmergencyFund, Timeline, TimelineRow } from './api'
import {
  basisLine, categoryForecast, expenseBasis, forecastExpense, fundBasis, fundProgress, fundSourceKey, fundWhere, monthsDecimal, reserveParts, runsOutAt, runwayBySource, runwayHistory, runwayParts, runwayRange, untilShort, untilText, NO_FORECAST, NO_FORECAST_MONTHS,
} from './autonomy'
import { explanation, monthEndForecast, monthPace, paceText, paceWord } from './overviewData'

// invented numbers only
const NB = ' '
const ix = (y: number, m: number) => y * 12 + m - 1
const ym = (i: number) => ({ year: Math.floor(i / 12), month: (i % 12) + 1 })

const row = (year: number, month: number, v: Partial<TimelineRow> = {}): TimelineRow => ({
  year, month, is_future: false, event: null, income: null, expenses: null, expenses_forecast: null, balance: null, savings: null,
  investments: null, available: null, other_accounts: null, total: null, total_forecast: null, ...v,
})
/** Sumário rows from `from` (count months), like the template: a month with registered expenses shows them as its
 *  forecast; a month without shows `ahead` (the mean of the year before). */
function sumario(from: [number, number], count: number, registeredUntil: [number, number], ahead = 780.55, spent = 575.1): TimelineRow[] {
  return Array.from({ length: count }, (_, k) => {
    const { year, month } = ym(ix(...from) + k)
    const reg = ix(year, month) <= ix(...registeredUntil)
    return row(year, month, { expenses: reg ? spent : 0, expenses_forecast: reg ? spent : ahead, available: 1000, savings: 2000, investments: 600 })
  })
}
const am = (year: number, month: number, regular: number, temporary = 0, extra: Partial<AnalyticsMonth> = {}): AnalyticsMonth => ({
  year, month, is_future: false, is_current: false, income: 0, income_forecast: 0, income_expected: 0, pending: 0, by_person: {}, other_income: 0,
  other_by_category: {}, expenses: regular + temporary, expenses_regular: regular, expenses_temporary: temporary, expenses_projected: regular + temporary,
  expenses_forecast_avg: null, by_category: { 'regular|Casa': regular, ...(temporary ? { 'temporaria|Obras': temporary } : {}) },
  net_worth: null, savings: null, investments: null, available: null, event: null, ...extra,
})
/** 12 months of 600 € regular before `today`, then the current month. */
function history(today: string, current: { regular: number; temporary?: number } | null = { regular: 400 }): AnalyticsMonth[] {
  const now = ix(Number(today.slice(0, 4)), Number(today.slice(5, 7)))
  const out = Array.from({ length: 12 }, (_, k) => { const { year, month } = ym(now - 12 + k); return am(year, month, 600) })
  if (current) { const { year, month } = ym(now); out.push(am(year, month, current.regular, current.temporary ?? 0, { is_current: true })) }
  return out
}

describe('expenseBasis: the Sumário\'s forecast and nothing else (ADR-0006, owner decisions 5, 8 and 13)', () => {
  it('the current month still forecast (nothing registered): its forecast, and the month it is of', () => {
    const rows = sumario([2026, 1], 24, [2026, 5])
    expect(forecastExpense(rows, '2026-06-01')).toBe(780.55)
    expect(expenseBasis(rows, '2026-06-01')).toEqual({ value: 780.55, year: 2026, month: 6 })
  })
  it('the current month already shows its registered expenses: the next month the Sumário still forecasts', () => {
    const rows = sumario([2026, 1], 24, [2026, 6])
    expect(forecastExpense(rows, '2026-06-15')).toBe(780.55)
    expect(expenseBasis(rows, '2026-06-15')).toEqual({ value: 780.55, year: 2026, month: 7 })
    // a month with a forecast of its own (not the registered total) is a forecast
    const own = rows.map((r) => (r.year === 2026 && r.month === 6 ? { ...r, expenses: 300, expenses_forecast: 812.4 } : r))
    expect(forecastExpense(own, '2026-06-15')).toBe(812.4)
  })
  it('the file ends this month (#366): the month after it, by the same rule; never the app\'s projection', () => {
    const rows = sumario([2025, 7], 12, [2026, 6]).map((r, k): TimelineRow => ({ ...r, expenses: 100 * (k + 1), expenses_forecast: 100 * (k + 1) })) // 100 … 1200, mean 650
    expect(forecastExpense(rows, '2026-06-15')).toBe(650)
    expect(expenseBasis(rows, '2026-06-15')).toMatchObject({ value: 650, year: 2026, month: 7 })
    // only the 12 months before count
    expect(forecastExpense([row(2025, 6, { expenses: 9999 }), ...rows], '2026-06-15')).toBe(650)
    // the projection after the end of the Sumário never does
    const ext = rows.concat([{ ...row(2026, 7, { expenses: 999, expenses_forecast: 999 }), extrapolated: true }])
    expect(expenseBasis(ext, '2026-06-15')).toEqual(expenseBasis(rows, '2026-06-15'))
  })
  it('the months left in the file already have expenses: the month after them, up to 12 ahead (#366)', () => {
    const rows = sumario([2026, 1], 12, [2026, 12])
    expect(expenseBasis(rows, '2026-11-20')).toMatchObject({ value: 575.1, year: 2027, month: 1 }) // December registered early
    expect(expenseBasis(rows, '2026-01-20')).toMatchObject({ value: 575.1, year: 2027, month: 1 })
    expect(expenseBasis(rows, '2025-12-20')).toBeNull()
    // a month left without spending that the Sumário does not forecast: no forecast, never the mean instead
    expect(expenseBasis(sumario([2026, 1], 13, [2026, 12], 0), '2026-12-20')).toBeNull()
  })
  it('the months before the first expense do not count: a book started in December has the rest of its year at 0 (#366)', () => {
    const started = (month: number, spent: number) => Array.from({ length: 12 }, (_, k) => {
      const v = k + 1 >= month ? spent : 0
      return row(2026, k + 1, { expenses: v, expenses_forecast: v })
    })
    expect(forecastExpense(started(12, 1000), '2026-12-20')).toBe(1000)
    expect(forecastExpense(started(10, 1000), '2026-12-20')).toBe(1000)
    // a month without spending after the first expense counts as 0
    const gap = started(9, 900).map((r) => (r.month === 11 ? { ...r, expenses: 0, expenses_forecast: 900 } : r))
    expect(forecastExpense(gap, '2027-01-01')).toBe(675)
  })
  it('no forecast: null, never another estimate (no usual month, however much history)', () => {
    // a Sumário without the month's total spending, and one without any spending
    expect(expenseBasis(sumario([2026, 1], 6, [2026, 6]).map((r) => ({ ...r, expenses: null, expenses_forecast: null })), '2026-06-15')).toBeNull()
    expect(expenseBasis(sumario([2026, 1], 6, [2026, 6], 0, 0), '2026-06-15')).toBeNull()
    expect(expenseBasis(null, '2026-06-15')).toBeNull()
    expect(expenseBasis([], '2026-06-15')).toBeNull()
    // a forecast of 0 is none
    expect(expenseBasis(sumario([2026, 1], 24, [2026, 6], 0, 0), '2026-06-15')).toBeNull()
  })
  it('31 December: January\'s forecast, with the new year in the file or not (#366)', () => {
    expect(expenseBasis(sumario([2026, 1], 24, [2026, 12]), '2026-12-31')).toEqual({ value: 780.55, year: 2027, month: 1 })
    expect(expenseBasis(sumario([2026, 1], 12, [2026, 12]), '2026-12-31')).toMatchObject({ value: 575.1, year: 2027, month: 1 })
  })
  it('1 January: January still forecast, with the new year in the file or not; a file that ended a year earlier has none (#366)', () => {
    expect(expenseBasis(sumario([2026, 1], 24, [2026, 12]), '2027-01-01')).toEqual({ value: 780.55, year: 2027, month: 1 })
    const short = sumario([2026, 1], 12, [2026, 12])
    expect(expenseBasis(short, '2027-01-01')).toEqual(expenseBasis(short, '2026-12-31'))
    expect(expenseBasis(short, '2027-12-31')).toMatchObject({ value: 575.1, year: 2027, month: 1 })
    expect(expenseBasis(short, '2028-01-01')).toBeNull()
  })
  it('says where it comes from: «despesa prevista»; the state against «o previsto»', () => {
    expect(basisLine({ value: 780.55, year: 2026, month: 7 })).toBe(`Ao ritmo de 780,55${NB}€ por mês (despesa prevista)`)
    expect(NO_FORECAST).toBe('Sem previsão')
    expect(NO_FORECAST_MONTHS).toBe('Ainda não há despesa prevista para contar os meses.')
    expect(paceWord('dentro')).toBe('Dentro do previsto')
    expect(paceWord('acima')).toBe('Acima do previsto')
    expect(paceText('abaixo', -20)).toBe(`20,00${NB}€ abaixo do previsto`)
    expect(paceText('acima', 38.2)).toBe(`38,20${NB}€ acima do previsto`)
  })
})

/** Analytics months with several categories, months without spending and extraordinary spending; and the Sumário's
 *  forecast of each month computed as the template does (=IF(K>0,K,AVERAGE(K of the 12 rows before))). */
const CATS = [
  { key: 'regular|Casa', section: 'regular' as const, group: 'Casa', category: 'Casa' },
  { key: 'regular|Mercado', section: 'regular' as const, group: null, category: 'Mercado' },
  { key: 'regular|Ginásio', section: 'regular' as const, group: null, category: 'Ginásio' },
  { key: 'temporaria|Obras', section: 'temporaria' as const, group: null, category: 'Obras' },
]
function file(firstIx: number, lastRegistered: number, lastIx: number) {
  const months: AnalyticsMonth[] = []
  for (let i = firstIx; i <= lastIx; i++) {
    const { year, month } = ym(i)
    const reg = i <= lastRegistered
    const by: Record<string, number> = reg ? {
      'regular|Casa': 500, 'regular|Mercado': 200 + (i % 5) * 17.35,
      ...(i % 3 === 0 ? { 'regular|Ginásio': 35 } : {}), ...(i % 7 === 0 ? { 'temporaria|Obras': 1234.56 } : {}),
    } : {}
    const regular = Object.entries(by).filter(([k]) => k.startsWith('regular|')).reduce((t, [, v]) => t + v, 0)
    const temporary = by['temporaria|Obras'] ?? 0
    months.push({ ...am(year, month, regular, temporary), by_category: by, is_future: !reg })
  }
  const K = (i: number) => { const m = months.find((x) => ix(x.year, x.month) === i); return m ? m.expenses_regular + m.expenses_temporary : 0 }
  const rows = months.map((m) => {
    const i = ix(m.year, m.month)
    const window = Array.from({ length: 12 }, (_, k) => i - 12 + k).filter((j) => j >= firstIx)
    const f = K(i) > 0 ? K(i) : window.length ? window.reduce((t, j) => t + K(j), 0) / window.length : 0
    return row(m.year, m.month, { expenses: K(i), expenses_forecast: Math.round(f * 100) / 100, available: 1000 })
  })
  return { months, rows, analytics: (today: string) => ({ today, people: [], other_categories: [], categories: CATS, months }) }
}

describe('each category\'s forecast: the Sumário\'s rule, so they add up to the total forecast (owner decision 13)', () => {
  const sum = (p: { categories: { forecast: number }[] }) => p.categories.reduce((t, c) => t + c.forecast, 0)
  it('mid-month: the window of the next month (the current month in it), zeros and extraordinary included', () => {
    const f = file(ix(2025, 3), ix(2026, 6), ix(2027, 12))
    const basis = expenseBasis(f.rows, '2026-06-15')!
    expect(basis).toMatchObject({ year: 2026, month: 7 })
    const p = monthPace(f.analytics('2026-06-15'), '2026-06-15', basis)!
    expect(p.months).toBe(12)
    expect(sum(p)).toBeCloseTo(basis.value, 2)
    expect(p.forecast).toBeCloseTo(basis.value, 2)
    // a category with spending in some months only: its mean over all 12 (the months without count as 0)
    const window = f.months.filter((m) => ix(m.year, m.month) >= ix(2025, 7) && ix(m.year, m.month) <= ix(2026, 6))
    expect(p.categories.find((c) => c.key === 'regular|Ginásio')!.forecast).toBeCloseTo(window.filter((m) => m.by_category['regular|Ginásio']).length * 35 / 12)
    // the extraordinary category is in, listed apart
    const obras = p.categories.find((c) => c.key === 'temporaria|Obras')!
    expect(obras).toMatchObject({ extraordinary: true })
    expect(obras.forecast).toBeGreaterThan(0)
    expect(p.extraordinary.map((c) => c.key)).toEqual(['temporaria|Obras'])
  })
  it('a month further ahead: months of 0 in the window, still the Sumário\'s number', () => {
    const f = file(ix(2025, 3), ix(2026, 6), ix(2027, 12))
    const at = categoryForecast(f.months, { year: 2026, month: 10 })
    const total = Object.values(at.byCategory).reduce((t, v) => t + v, 0)
    expect(total).toBeCloseTo(f.rows.find((r) => r.year === 2026 && r.month === 10)!.expenses_forecast!, 2)
  })
  it('a younger file: fewer months in the window, like the Sumário', () => {
    const f = file(ix(2026, 1), ix(2026, 4), ix(2026, 12))
    const basis = expenseBasis(f.rows, '2026-04-20')!
    const p = monthPace(f.analytics('2026-04-20'), '2026-04-20', basis)!
    expect(p.months).toBe(4)
    expect(sum(p)).toBeCloseTo(basis.value, 2)
  })
  it('31 December and 1 January: both use January\'s window (the 12 months of the year before)', () => {
    const f = file(ix(2025, 1), ix(2026, 12), ix(2027, 12))
    const dec = expenseBasis(f.rows, '2026-12-31')!
    const jan = expenseBasis(f.rows, '2027-01-01')!
    expect(dec).toEqual(jan)
    expect(jan).toMatchObject({ year: 2027, month: 1 })
    const pDec = monthPace(f.analytics('2026-12-31'), '2026-12-31', dec)!
    expect(sum(pDec)).toBeCloseTo(dec.value, 2)
    // 1 January: nothing registered yet in January; the same forecasts, and the month is all below them
    const pJan = monthPace(f.analytics('2027-01-01'), '2027-01-01', jan)!
    expect(sum(pJan)).toBeCloseTo(jan.value, 2)
    expect(pJan.categories.map((c) => [c.key, c.forecast]).sort()).toEqual(pDec.categories.map((c) => [c.key, c.forecast]).sort())
    expect(pJan.state).toBe('abaixo')
    // without 2027 in the file (#366): the same number the Sumário gives once the year is there, and the same categories
    const short = file(ix(2025, 1), ix(2026, 12), ix(2026, 12))
    for (const today of ['2026-12-31', '2027-01-01']) {
      const b = expenseBasis(short.rows, today)!
      expect(b).toMatchObject({ value: dec.value, year: 2027, month: 1 })
      expect(categoryForecast(short.months, b)).toEqual(categoryForecast(f.months, dec))
    }
  })
  it('a book started in October that ends in December: the categories still add up to the forecast (#366)', () => {
    const f = file(ix(2026, 10), ix(2026, 12), ix(2026, 12))
    // the months of the year before the start, at 0, as the start wizard writes them
    const before = file(ix(2026, 1), ix(2025, 12), ix(2026, 9))
    const months = [...before.months, ...f.months], rows = [...before.rows, ...f.rows]
    const b = expenseBasis(rows, '2026-12-20')!
    const c = categoryForecast(months, b)
    expect(c.months).toBe(3)
    expect(Object.values(c.byCategory).reduce((t, v) => t + v, 0)).toBeCloseTo(b.value, 2)
  })
})

describe('the month card and the Disponível at the end of the month on the forecast', () => {
  const cats = [{ key: 'regular|Casa', section: 'regular' as const, group: null, category: 'Casa' }, { key: 'temporaria|Obras', section: 'temporaria' as const, group: null, category: 'Obras' }]
  const a = (today: string, current: { regular: number; temporary?: number } | null) => ({ today, people: [], other_categories: [], categories: cats, months: history(today, current) })
  const B = { value: 780.55, year: 2026, month: 6 } // its window: the 12 months of 600 € before June
  const disp = { value: 2000, delta: 0, year: 2026, month: 6, current: true, savings: 0, investments: 0 }
  it('the month\'s TOTAL is compared (the forecast includes the extraordinary spending)', () => {
    const p = monthPace(a('2026-06-15', { regular: 400, temporary: 510 }), '2026-06-15', B)!
    expect(p).toMatchObject({ compared: 910, state: 'acima', spent: 400, forecast: 600, months: 12 })
    expect(p.diff).toBeCloseTo(129.45)
    // each category against its own forecast: Casa 400 against 600; Obras (extraordinary, 510 against 0) is in the
    // forecast and the panel, never among the rows (owner, 2026-12-18, #211)
    expect(p.falls.map((c) => c.category)).toEqual(['Casa'])
    expect(p.rises.map((c) => c.category)).toEqual([])
    expect(p.categories.find((c) => c.category === 'Obras')).toMatchObject({ extraordinary: true, diff: 510 })
    expect(explanation(p).kind).toBe('movers')
    const f = monthEndForecast(disp, 500, p)!
    // nothing missing: the total is already past the forecast
    expect(f).toEqual({ value: 2500, delta: 500 })
    // within 5 % of the forecast: «Dentro»
    expect(monthPace(a('2026-06-15', { regular: 400, temporary: 410 }), '2026-06-15', B)!.state).toBe('dentro')
    const q = monthPace(a('2026-06-15', { regular: 300 }), '2026-06-15', B)!
    expect(q.state).toBe('abaixo')
    expect(monthEndForecast(disp, 0, q)!.value).toBeCloseTo(2000 - 480.55)
  })
  it('the rows show from max(10 €, 5 % of the forecast)', () => {
    // 5 % of 780,55 € = 39,03 €: Casa 39 € below is not shown, 39,10 € below is
    expect(monthPace(a('2026-06-15', { regular: 561 }), '2026-06-15', B)!.falls).toEqual([])
    expect(monthPace(a('2026-06-15', { regular: 560.9 }), '2026-06-15', B)!.falls.map((c) => c.category)).toEqual(['Casa'])
    // a small forecast: 10 € rules
    const small = { value: 100, year: 2026, month: 6 }
    expect(monthPace(a('2026-06-15', { regular: 590.5 }), '2026-06-15', small)!.falls).toEqual([])
    expect(monthPace(a('2026-06-15', { regular: 590 }), '2026-06-15', small)!.falls.map((c) => c.category)).toEqual(['Casa'])
  })
  it('no forecast: «Sem previsão», no state, no comparison, no rows, no Disponível at the end of the month', () => {
    const p = monthPace(a('2026-06-15', { regular: 400, temporary: 410 }), '2026-06-15', null)!
    expect(p).toMatchObject({ basis: null, forecast: null, state: null, diff: null, rise: null, fall: null, rises: [], falls: [], compared: 810 })
    expect(p.categories.every((c) => c.forecast === 0)).toBe(true)
    expect(explanation(p)).toEqual({ kind: 'no-forecast' })
    expect(monthEndForecast(disp, 500, p)).toBeNull()
  })
  it('a forecast but no earlier month: a state, but no category to explain it', () => {
    const fresh = { today: '2026-06-15', people: [], other_categories: [], categories: cats, months: [am(2026, 6, 900, 0, { is_current: true })] }
    const p = monthPace(fresh, '2026-06-15', B)!
    expect(p.forecast).toBeNull()
    expect(p.state).toBe('acima')
    expect(explanation(p)).toEqual({ kind: 'empty' })
  })
})

describe('runwayRange: the interval around the forecast, its spread from the history', () => {
  it('centred on the forecast: lo ≤ ⌊R/c⌋ ≤ hi', () => {
    const ms = history('2026-06-15').map((m, i) => ({ ...m, expenses_regular: i % 2 ? 650 : 550 }))
    const r = runwayRange(ms, '2026-06-15', 10000, 800)!
    expect(r.lo).toBeLessThanOrEqual(Math.floor(10000 / 800))
    expect(r.hi).toBeGreaterThanOrEqual(Math.floor(10000 / 800))
    expect(r.lo).toBeLessThan(r.hi)
    // a larger centre, fewer months
    expect(r.hi).toBeLessThan(runwayRange(ms, '2026-06-15', 10000, 600)!.hi)
    expect(runwayRange(ms, '2026-06-15', 10000, 0)).toBeNull()
  })
  it('no forecast: no interval, whatever the history', () => {
    const ms = history('2026-06-15').map((m, i) => ({ ...m, expenses_regular: i % 2 ? 650 : 550 }))
    expect(runwayRange(ms, '2026-06-15', 10000, null)).toBeNull()
  })
})

const pt = (year: number, month: number, saldo: number) => ({ year, month, reforco: 0, rendimento: 0, liquidacao: 0, entradas: 0, saidas: 0, saldo })
const accounts = (balances: Record<string, ReturnType<typeof pt>[]>, extra: { name: string; type: string; bucket: string; active?: boolean }[] = []): Accounts => ({
  types: [], movements: [], entries: [], buckets: [], main: [], today: '2026-12-18',
  accounts: [
    { row: 1, name: 'Conta poupança', type: 'Depósito a prazo', bucket: 'Poupança', initial: 0, active: true, note: null },
    { row: 2, name: 'Mealheiro', type: 'Depósito a prazo', bucket: 'Poupança', initial: 0, active: true, note: null },
    { row: 3, name: 'Fundo', type: 'Fundos', bucket: 'Investimento', initial: 0, active: true, note: null },
    { row: 4, name: 'Cartão', type: 'Cartão', bucket: 'Outras contas', initial: 0, active: true, note: null },
    ...extra.map((e, i) => ({ row: 10 + i, initial: 0, note: null, active: e.active ?? true, ...e })),
  ],
  balances,
} as unknown as Accounts)

describe('runwayBySource: each source on its own (#181, owner decision 7)', () => {
  const disp = { value: 1500, savings: 4000, investments: 2600 }
  it('without the accounts sheet: the Disponível, the Sumário\'s savings and investments, the total of the card', () => {
    const r = runwayBySource(disp, null, 500, '2026-12-18')
    expect(r.map((x) => [x.label, x.kind, x.value, x.months && monthsDecimal(x.months), x.until && untilShort(x.until)])).toEqual([
      ['Disponível', 'available', 1500, '3,0 meses', 'mar 2027'],
      ['Poupanças', 'bucket', 4000, '8,0 meses', 'ago 2027'],
      ['Investimentos', 'bucket', 2600, '5,2 meses', 'mai 2027'],
      ['Total', 'total', 8100, '16,2 meses', 'abr 2028'],
    ])
    // the Autonomia card's whole months are the floor of the same total (runwayParts over reserveParts)
    expect(Math.floor(r.at(-1)!.months!)).toBe(runwayParts(reserveParts(disp, null, '2026-12-18'), 500)!.total)
    expect(untilText(r[0].until!)).toBe('até março de 2027')
  })
  it('with the accounts sheet: each account at today, the bucket totals, «Outras contas» out', () => {
    const acc = accounts({
      'Conta poupança': [pt(2026, 11, 2900), pt(2026, 12, 3000)], Mealheiro: [pt(2026, 12, 250), pt(2027, 1, 99999)],
      Fundo: [pt(2026, 12, 1999)], Cartão: [pt(2026, 12, -300)],
    })
    // the Sumário's totals are the accounts' sums (the Sumário adds them up through «Movimentos contas»)
    const sumario = { ...disp, savings: 3250, investments: 1999 }
    const r = runwayBySource(sumario, acc, 500, '2026-12-18')
    expect(r.map((x) => [x.label, x.kind, x.value, monthsDecimal(x.months!)])).toEqual([
      ['Disponível', 'available', 1500, '3,0 meses'],
      ['Conta poupança', 'account', 3000, '6,0 meses'],
      ['Mealheiro', 'account', 250, 'menos de 1 mês'],
      ['Total das poupanças', 'bucket', 3250, '6,5 meses'],
      ['Fundo', 'account', 1999, '4,0 meses'],
      ['Total dos investimentos', 'bucket', 1999, '4,0 meses'],
      ['Total', 'total', 6749, '13,5 meses'],
    ])
    // half a month from 18 December runs out in January, not «0 meses» in December
    expect(r[2].until).toEqual({ year: 2027, month: 1 })
    expect(Math.floor(r.at(-1)!.months!)).toBe(runwayParts(reserveParts(sumario, acc, '2026-12-18'), 500)!.total)
  })
  it('negative balances: 0 months, no date; they add nothing to the total', () => {
    const acc = accounts({ 'Conta poupança': [pt(2026, 12, -200)], Mealheiro: [], Fundo: [pt(2026, 12, 1000)] })
    const r = runwayBySource({ value: -80, savings: -200, investments: 1000 }, acc, 500, '2026-12-18')
    expect(monthsDecimal(r[0].months!)).toBe('0 meses')
    expect(r.map((x) => [x.label, x.value, x.months, x.until])).toEqual([
      ['Disponível', -80, 0, null],
      ['Conta poupança', -200, 0, null],
      ['Total das poupanças', 0, 0, null],
      ['Fundo', 1000, 2, { year: 2027, month: 2 }],
      ['Total dos investimentos', 1000, 2, { year: 2027, month: 2 }],
      ['Total', 1000, 2, { year: 2027, month: 2 }],
    ])
    // a closed account with nothing in it is left out; one with money stays even when closed
    const closed = accounts({ 'Conta poupança': [pt(2026, 12, 0)], Mealheiro: [pt(2026, 12, 0)], Velha: [pt(2026, 12, 0)], Antiga: [pt(2026, 12, 70)] },
      [{ name: 'Velha', type: 'Depósito a prazo', bucket: 'Poupança', active: false }, { name: 'Antiga', type: 'Depósito a prazo', bucket: 'Poupança', active: false }])
    expect(runwayBySource({ ...disp, savings: 70, investments: 0 }, closed, 500, '2026-12-18').map((x) => x.label)).toEqual(
      ['Disponível', 'Conta poupança', 'Mealheiro', 'Antiga', 'Total das poupanças', 'Total'])
  })
  it('no monthly expense (no forecast and no history, or no spending): the values, but no months nor dates', () => {
    for (const basis of [null, 0]) {
      const r = runwayBySource(disp, null, basis, '2026-12-18')
      expect(r.map((x) => x.value)).toEqual([1500, 4000, 2600, 8100])
      expect(r.every((x) => x.months == null && x.until == null)).toBe(true)
    }
  })
  it('31 December and 1 January: the date counts from today\'s month, across the turn of the year', () => {
    expect(runwayBySource(disp, null, 500, '2026-12-31')[0].until).toEqual({ year: 2027, month: 3 })
    expect(runwayBySource(disp, null, 500, '2027-01-01')[0].until).toEqual({ year: 2027, month: 4 })
    expect(runwayBySource({ ...disp, value: 400 }, null, 500, '2027-01-01')[0].until).toEqual({ year: 2027, month: 1 })
  })
})

describe('with accounts, only the accounts count: no part for what no account holds (#231, ADR-0008 S6)', () => {
  // invented: the savings account holds 16 258 €, the Sumário 22 858 €; the 6 600 € were typed into the Sumário by
  // hand and are in no account (hand edits are not supported; the migration script warns about them)
  const acc = accounts({ 'Conta poupança': [pt(2026, 11, 15950), pt(2026, 12, 16258)], Mealheiro: [], Fundo: [pt(2026, 12, 6600)] })
  const disp = { value: 4000, savings: 22858, investments: 6600 }
  it('reserveParts is the Disponível and the accounts, by type, without «Outras poupanças»', () => {
    const parts = reserveParts(disp, acc, '2026-12-18')
    expect(parts).toEqual([
      { key: 'available', label: 'Disponível', value: 4000 },
      { key: 'type|Depósito a prazo', label: 'Depósito a prazo', value: 16258, bucket: 'Poupança' },
      { key: 'type|Fundos', label: 'Fundos', value: 6600, bucket: 'Investimento' },
    ])
    expect(parts.reduce((s, p) => s + p.value, 0)).toBe(4000 + 16258 + 6600)
  })
  it('the crisis view: the accounts and their totals, the totals as the card\'s', () => {
    const r = runwayBySource(disp, acc, 1000, '2026-12-18')
    expect(r.map((x) => [x.label, x.kind, x.value])).toEqual([
      ['Disponível', 'available', 4000],
      ['Conta poupança', 'account', 16258],
      ['Total das poupanças', 'bucket', 16258],
      ['Fundo', 'account', 6600],
      ['Total dos investimentos', 'bucket', 6600],
      ['Total', 'total', 26858],
    ])
    expect(r.map((x) => x.label)).not.toContain('Outras poupanças')
    // the emergency fund on «todas as poupanças» reads the same total: the accounts
    const p = fundProgress({ fund: { target: { kind: 'amount', value: 30000 }, source: { kind: 'savings' } }, missing: false }, r, { value: 1000, year: 2027, month: 1 })
    expect(p).toMatchObject({ have: 16258 })
  })
  it('a bucket with money in the Sumário and no account of its own: no row for it', () => {
    const r = runwayBySource({ ...disp, investments: 6900 }, accounts({ 'Conta poupança': [pt(2026, 12, 22858)], Mealheiro: [], Fundo: [] }), 1000, '2026-12-18')
    expect(r.map((x) => [x.label, x.value])).toEqual([
      ['Disponível', 4000], ['Conta poupança', 22858], ['Total das poupanças', 22858], ['Total', 26858],
    ])
  })
  it('the history: each month with that month\'s account balances (not the Sumário\'s total), across the turn of the year', () => {
    const accY = accounts({ 'Conta poupança': [pt(2026, 12, 1000), pt(2027, 1, 1100)], Mealheiro: [], Fundo: [] })
    const tl: Timeline = {
      today: '2027-01-01', sheet_end: null, projection: { until: null, income_growth: 0, expense_growth: 0, return_savings: 0, return_investments: 0 },
      rows: [row(2026, 12, { available: 500, savings: 1300, investments: 0 }), row(2027, 1, { available: 500, savings: 1700, investments: 0 })],
    }
    expect(runwayHistory(tl, accY, 100).map((p) => [p.year, p.month, p.reserve])).toEqual([[2026, 12, 1500], [2027, 1, 1600]])
  })
})

describe('the view\'s months: one decimal, the rows add up, the date from the exact months (owner, 2026-12-18)', () => {
  const disp = { value: 0, savings: 0, investments: 0 }
  it('a source of 0,9 months: «menos de 1 mês», with its date', () => {
    const r = runwayBySource({ ...disp, value: 450 }, null, 500, '2026-06-01')
    expect(r[0].months).toBeCloseTo(0.9)
    expect(monthsDecimal(r[0].months!)).toBe('menos de 1 mês')
    expect(r[0].until).toEqual({ year: 2026, month: 6 })
    expect(monthsDecimal(37.94)).toBe('37,9 meses')
    expect(monthsDecimal(1)).toBe('1,0 meses')
    expect(monthsDecimal(0)).toBe('0 meses')
  })
  it('two accounts whose whole months would not add up to their total now do, within 0,1 per row', () => {
    // 1,7 + 1,6 months: floored 1 + 1 = 2, but the total is 3,3
    const acc = accounts({ 'Conta poupança': [pt(2026, 6, 850)], Mealheiro: [pt(2026, 6, 800)] })
    const r = runwayBySource(disp, acc, 500, '2026-06-01')
    const [a, b, total] = r.filter((x) => x.kind !== 'available' && x.label !== 'Total').map((x) => x.months!)
    expect(Math.floor(a) + Math.floor(b)).not.toBe(Math.floor(total))
    const shown = (n: number) => Number(monthsDecimal(n).split(' ')[0].replace(',', '.'))
    expect(Math.abs(shown(a) + shown(b) - shown(total))).toBeLessThanOrEqual(0.1 * 2 + 1e-9)
    expect([monthsDecimal(a), monthsDecimal(b), monthsDecimal(total)]).toEqual(['1,7 meses', '1,6 meses', '3,3 meses'])
  })
  it('the date comes from the exact months, not the rounded ones', () => {
    // 2,96 months from 1 June: still August (2,96 rounds to «3,0 meses», which would say September)
    const r = runwayBySource({ ...disp, value: 1480 }, null, 500, '2026-06-01')
    expect(monthsDecimal(r[0].months!)).toBe('3,0 meses')
    expect(r[0].until).toEqual({ year: 2026, month: 8 })
    // and the day of today counts: from 20 June, 0,5 months runs into July
    expect(runsOutAt('2026-06-20', 0.5)).toEqual({ year: 2026, month: 7 })
    expect(runsOutAt('2026-12-31', 0.1)).toEqual({ year: 2027, month: 1 })
  })
})

describe('runwayHistory: the total runway over the last 12 months, at today\'s monthly expense', () => {
  const t = (today: string, n: number, from: [number, number]): Timeline => ({
    today, sheet_end: null, projection: { until: null, income_growth: 0, expense_growth: 0, return_savings: 0, return_investments: 0 },
    rows: Array.from({ length: n }, (_, k) => { const { year, month } = ym(ix(...from) + k); return row(year, month, { available: 1000 + 100 * k, savings: 2000, investments: 0 }) }),
  })
  it('13 points (12 months back to now), the last one the card\'s number; never the app\'s projection nor the future', () => {
    const tl = t('2026-12-18', 30, [2025, 1])
    tl.rows.push({ ...row(2027, 7, { available: 1e6 }), extrapolated: true })
    const h = runwayHistory(tl, null, 500)
    expect(h).toHaveLength(13)
    expect(h[0]).toMatchObject({ year: 2025, month: 12 })
    expect(h.at(-1)).toMatchObject({ year: 2026, month: 12, reserve: 1000 + 2300 + 2000 })
    // exact months, like the rows of the view; the card's whole number is the floor
    expect(h.at(-1)!.months).toBeCloseTo(10.6)
    expect(runwayHistory(tl, null, null)).toEqual([])
  })
  it('1 January before the new year is in the file: up to December', () => {
    const h = runwayHistory(t('2027-01-01', 24, [2025, 1]), null, 500)
    expect(h).toHaveLength(12)
    expect(h.at(-1)).toMatchObject({ year: 2026, month: 12 })
  })
})

describe('fundProgress: the emergency fund over the crisis view\'s rows and the forecast (#182)', () => {
  const T = '2026-12-17'
  const F = { value: 780.55, year: 2027, month: 1 }
  const disp = { value: 2140.5, savings: 18300, investments: 24600 } // the Sumário's: Cripto's −300 included
  const pt = (saldo: number) => [{ year: 2026, month: 12, reforco: 0, rendimento: 0, liquidacao: 0, entradas: 0, saidas: 0, saldo }]
  const acc = {
    types: [], movements: [], entries: [], buckets: [], main: [], today: T,
    accounts: [
      { row: 1, name: 'Conta Poupança', type: 'Conta poupança', bucket: 'Poupança', initial: 0, active: true, note: null },
      { row: 2, name: 'Depósito a prazo', type: 'Depósito a prazo', bucket: 'Poupança', initial: 0, active: true, note: null },
      { row: 3, name: 'Corretora', type: 'Ações', bucket: 'Investimento', initial: 0, active: true, note: null },
      { row: 4, name: 'Cripto', type: 'Cripto', bucket: 'Investimento', initial: 0, active: true, note: null },
    ],
    balances: { 'Conta Poupança': pt(4200), 'Depósito a prazo': pt(14100), Corretora: pt(24900), Cripto: pt(-300) },
  } as unknown as Accounts
  const rows = runwayBySource(disp, acc, F.value, T)
  const st = (fund: EmergencyFund, missing = false) => ({ fund, missing })
  const amount = (value: number, source: EmergencyFund['source']): EmergencyFund => ({ target: { kind: 'amount', value }, source })
  const months = (value: number, source: EmergencyFund['source']): EmergencyFund => ({ target: { kind: 'months', value }, source })

  it('no fund: nothing', () => {
    expect(fundProgress(null, rows, F)).toBeNull()
    expect(fundProgress({ fund: null, missing: false }, rows, F)).toBeNull()
  })

  it('an amount target below it: the share rounded down, what is missing, the months it pays', () => {
    const p = fundProgress(st(amount(9000, { kind: 'account', name: 'Conta Poupança' })), rows, F)
    expect(p).toMatchObject({ state: 'tracking', have: 4200, target: 9000, pct: 46, shortfall: 4800, reached: false })
    if (p?.state !== 'tracking') throw new Error()
    expect(p.progress).toBeCloseTo(4200 / 9000)
    expect(monthsDecimal(p.covers!)).toBe('5,4 meses')
  })

  it('a months target: months × the forecast, and it follows the forecast', () => {
    const p = fundProgress(st(months(6, { kind: 'savings' })), rows, F)
    expect(p).toMatchObject({ state: 'tracking', have: 18300, reached: true, pct: 100, shortfall: 0, progress: 1 })
    if (p?.state !== 'tracking') throw new Error()
    expect(p.target).toBeCloseTo(4683.3)
    expect(monthsDecimal(p.covers!)).toBe('23,4 meses')
    const dearer = fundProgress(st(months(6, { kind: 'savings' })), rows, { value: 4000, year: 2027, month: 1 })
    expect(dearer).toMatchObject({ target: 24000, pct: 76, reached: false })
  })

  it('never «100 %» before the target; reached within half a cent', () => {
    expect(fundProgress(st(amount(4200.01, { kind: 'account', name: 'Conta Poupança' })), rows, F)).toMatchObject({ pct: 99, reached: false })
    expect(fundProgress(st(amount(4200.005, { kind: 'account', name: 'Conta Poupança' })), rows, F)).toMatchObject({ pct: 100, reached: true, shortfall: 0 })
  })

  it('each source: the Disponível, the bucket totals (positive types only), an account; below 0 it counts as 0', () => {
    const have = (s: EmergencyFund['source']) => (fundProgress(st(amount(1000, s)), rows, F) as { have: number }).have
    expect(have({ kind: 'available' })).toBe(2140.5)
    expect(have({ kind: 'savings' })).toBe(18300)
    expect(have({ kind: 'investments' })).toBe(24900)
    expect(have({ kind: 'account', name: 'Cripto' })).toBe(0)
    const poor = runwayBySource({ value: -50, savings: 0, investments: 0 }, null, F.value, T)
    expect(fundProgress(st(amount(1000, { kind: 'available' })), poor, F)).toMatchObject({ have: 0, pct: 0, shortfall: 1000, covers: 0 })
  })

  it('a months target without a forecast: no target, no months («sem base»)', () => {
    expect(fundProgress(st(months(6, { kind: 'savings' })), rows, null)).toEqual({ state: 'no-basis', have: 18300, months: 6 })
    // an amount target still tracks; only the months it pays are unknown
    expect(fundProgress(st(amount(9000, { kind: 'savings' })), rows, null)).toMatchObject({ state: 'tracking', reached: true, covers: null })
  })

  it('the fund\'s monthly expense is the forecast; none or 0 reads as no forecast (owner decision 13)', () => {
    expect(fundBasis(F)).toBe(780.55)
    expect(fundBasis(null)).toBeNull()
    expect(fundBasis({ ...F, value: 0 })).toBeNull()
    expect(fundProgress(st(months(6, { kind: 'savings' })), rows, { ...F, value: 0 })).toEqual({ state: 'no-basis', have: 18300, months: 6 })
  })

  it('the account is gone: «missing», no numbers', () => {
    expect(fundProgress(st(amount(9000, { kind: 'account', name: 'Depósito antigo' }), true), rows, F)).toEqual({ state: 'missing', name: 'Depósito antigo' })
  })

  it('the row where it lives and the words for it', () => {
    expect(fundSourceKey({ kind: 'account', name: 'Corretora' })).toBe('account|Corretora')
    expect(rows.some((r) => r.key === fundSourceKey({ kind: 'investments' }))).toBe(true)
    expect([fundWhere({ kind: 'available' }), fundWhere({ kind: 'savings' }), fundWhere({ kind: 'investments' }), fundWhere({ kind: 'account', name: 'Conta Poupança' })])
      .toEqual(['no Disponível', 'em todas as poupanças', 'em todos os investimentos', 'na Conta Poupança'])
  })
})
