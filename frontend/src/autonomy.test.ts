import { describe, expect, it } from 'vitest'
import type { Accounts, AnalyticsMonth, EmergencyFund, Timeline, TimelineRow } from './api'
import {
  basisLine, expenseBasis, forecastExpense, fundBasis, fundProgress, fundSourceKey, fundWhere, monthsDecimal, reserveParts, runsOutAt, runwayBySource, runwayHistory, runwayParts, runwayRange, untilShort, untilText, usualMonth,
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

describe('expenseBasis: the Sumário\'s forecast, the habitual month only when it is missing (ADR-0006, owner decision 5)', () => {
  it('the current month still forecast (nothing registered): its forecast', () => {
    const rows = sumario([2026, 1], 24, [2026, 5])
    expect(forecastExpense(rows, '2026-06-01')).toBe(780.55)
    expect(expenseBasis(rows, history('2026-06-01'), '2026-06-01')).toEqual({ value: 780.55, source: 'previsto' })
  })
  it('the current month already shows its registered expenses: the next month the Sumário still forecasts', () => {
    const rows = sumario([2026, 1], 24, [2026, 6])
    expect(forecastExpense(rows, '2026-06-15')).toBe(780.55)
    // a month with a forecast of its own (not the registered total) is a forecast
    const own = rows.map((r) => (r.year === 2026 && r.month === 6 ? { ...r, expenses: 300, expenses_forecast: 812.4 } : r))
    expect(forecastExpense(own, '2026-06-15')).toBe(812.4)
    // the app's projection after the end of the Sumário never counts
    const ext = sumario([2026, 1], 6, [2026, 6]).concat([{ ...row(2026, 7, { expenses_forecast: 999 }), extrapolated: true }])
    expect(forecastExpense(ext, '2026-06-15')).toBeNull()
  })
  it('no forecast: the habitual month (regular only); neither: null; no spending at all: null', () => {
    const rows = sumario([2026, 1], 6, [2026, 6]) // the file ends this month, every month registered
    expect(forecastExpense(rows, '2026-06-15')).toBeNull()
    expect(expenseBasis(rows, history('2026-06-15'), '2026-06-15')).toEqual({ value: 600, source: 'habitual' })
    expect(expenseBasis(null, history('2026-06-15'), '2026-06-15')).toEqual({ value: 600, source: 'habitual' })
    expect(expenseBasis([], [], '2026-06-15')).toBeNull()
    const zero = history('2026-06-15').map((m) => ({ ...m, expenses_regular: 0 }))
    const none = sumario([2026, 1], 6, [2026, 6], 0, 0)
    expect(expenseBasis(none, zero, '2026-06-15')).toBeNull()
  })
  it('31 December: January\'s forecast when the new year is in the file, else the habitual month', () => {
    const both = sumario([2026, 1], 24, [2026, 12])
    expect(expenseBasis(both, history('2026-12-31'), '2026-12-31')).toEqual({ value: 780.55, source: 'previsto' })
    const only2026 = sumario([2026, 1], 12, [2026, 12])
    expect(expenseBasis(only2026, history('2026-12-31'), '2026-12-31')).toEqual({ value: 600, source: 'habitual' })
  })
  it('1 January: January still forecast; without the new year in the file, the habitual month of 2026', () => {
    const both = sumario([2026, 1], 24, [2026, 12])
    expect(expenseBasis(both, history('2027-01-01', null), '2027-01-01')).toEqual({ value: 780.55, source: 'previsto' })
    const only2026 = sumario([2026, 1], 12, [2026, 12])
    expect(expenseBasis(only2026, history('2027-01-01', null), '2027-01-01')).toEqual({ value: 600, source: 'habitual' })
    expect(usualMonth(history('2027-01-01', null), '2027-01-01')).toEqual({ value: 600, months: 12 })
  })
  it('says where it comes from: «despesa prevista» or «mês habitual», never a mean called «previsto»', () => {
    expect(basisLine({ value: 780.55, source: 'previsto' })).toBe(`Ao ritmo de 780,55${NB}€ por mês (despesa prevista)`)
    expect(basisLine({ value: 600, source: 'habitual' })).toBe(`Ao ritmo de 600,00${NB}€ por mês (mês habitual)`)
    expect(paceWord('dentro', 'previsto')).toBe('Dentro do previsto')
    expect(paceWord('acima', 'habitual')).toBe('Acima do habitual')
    expect(paceText('abaixo', -20, 'habitual')).toBe(`20,00${NB}€ abaixo do habitual`)
    expect(paceText('acima', 38.2, 'previsto')).toBe(`38,20${NB}€ acima do previsto`)
  })
})

describe('the month card and the Disponível at the end of the month on the basis', () => {
  const cats = [{ key: 'regular|Casa', section: 'regular' as const, group: null, category: 'Casa' }, { key: 'temporaria|Obras', section: 'temporaria' as const, group: null, category: 'Obras' }]
  const a = (today: string, current: { regular: number; temporary?: number } | null) => ({ today, people: [], other_categories: [], categories: cats, months: history(today, current) })
  it('with the forecast: the month\'s TOTAL is compared (the forecast includes the extraordinary spending)', () => {
    const p = monthPace(a('2026-06-15', { regular: 400, temporary: 510 }), '2026-06-15', { value: 780.55, source: 'previsto' })!
    expect(p).toMatchObject({ comparesTotal: true, compared: 910, state: 'acima', spent: 400, habitual: 600 })
    expect(p.diff).toBeCloseTo(129.45)
    // the categories keep their own habitual: Casa 400 against 600
    expect(p.falls.map((c) => c.category)).toEqual(['Casa'])
    expect(explanation(p).kind).toBe('movers')
    const f = monthEndForecast({ value: 2000, delta: 0, year: 2026, month: 6, current: true, savings: 0, investments: 0 }, 500, p)!
    // nothing missing: the total is already past the forecast
    expect(f).toEqual({ value: 2500, delta: 500, source: 'previsto' })
    // within 5 % of the forecast: «Dentro»
    expect(monthPace(a('2026-06-15', { regular: 400, temporary: 410 }), '2026-06-15', { value: 780.55, source: 'previsto' })!.state).toBe('dentro')
    const q = monthPace(a('2026-06-15', { regular: 300 }), '2026-06-15', { value: 780.55, source: 'previsto' })!
    expect(q.state).toBe('abaixo')
    expect(monthEndForecast({ value: 2000, delta: 0, year: 2026, month: 6, current: true, savings: 0, investments: 0 }, 0, q)!.value).toBeCloseTo(2000 - 480.55)
  })
  it('without it: the regulars against the habitual month, as before', () => {
    const p = monthPace(a('2026-06-15', { regular: 400, temporary: 410 }), '2026-06-15')!
    expect(p).toMatchObject({ basis: { value: 600, source: 'habitual' }, comparesTotal: false, compared: 400, state: 'abaixo' })
  })
  it('a forecast but no earlier month: a state, but no category to explain it', () => {
    const fresh = { today: '2026-06-15', people: [], other_categories: [], categories: cats, months: [am(2026, 6, 900, 0, { is_current: true })] }
    const p = monthPace(fresh, '2026-06-15', { value: 780.55, source: 'previsto' })!
    expect(p.habitual).toBeNull()
    expect(p.state).toBe('acima')
    expect(explanation(p)).toEqual({ kind: 'empty' })
  })
})

describe('runwayRange: the interval around the basis, its spread from the history', () => {
  it('centred on the given monthly expense: lo ≤ ⌊R/c⌋ ≤ hi', () => {
    const ms = history('2026-06-15').map((m, i) => ({ ...m, expenses_regular: i % 2 ? 650 : 550 }))
    const r = runwayRange(ms, '2026-06-15', 10000, 800)!
    expect(r.lo).toBeLessThanOrEqual(Math.floor(10000 / 800))
    expect(r.hi).toBeGreaterThanOrEqual(Math.floor(10000 / 800))
    // a larger centre, fewer months
    expect(r.hi).toBeLessThan(runwayRange(ms, '2026-06-15', 10000)!.hi)
    expect(runwayRange(ms, '2026-06-15', 10000, 0)).toBeNull()
  })
})

const pt = (year: number, month: number, saldo: number) => ({ year, month, reforco: 0, rendimento: 0, liquidacao: 0, saldo })
const accounts = (balances: Record<string, ReturnType<typeof pt>[]>, extra: { name: string; type: string; bucket: string; active?: boolean }[] = []): Accounts => ({
  enabled: true, types: [], movements: [], buckets: [], main: [], today: '2026-12-18',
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
    const r = runwayBySource(disp, acc, 500, '2026-12-18')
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
    expect(Math.floor(r.at(-1)!.months!)).toBe(runwayParts(reserveParts(disp, acc, '2026-12-18'), 500)!.total)
  })
  it('negative balances: 0 months, no date; they add nothing to the total', () => {
    const acc = accounts({ 'Conta poupança': [pt(2026, 12, -200)], Mealheiro: [], Fundo: [pt(2026, 12, 1000)] })
    const r = runwayBySource({ ...disp, value: -80 }, acc, 500, '2026-12-18')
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
    expect(runwayBySource(disp, closed, 500, '2026-12-18').map((x) => x.label)).toEqual(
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
  const F = { value: 780.55, source: 'previsto' as const }
  const disp = { value: 2140.5, savings: 18300, investments: 24900 }
  const pt = (saldo: number) => [{ year: 2026, month: 12, reforco: 0, rendimento: 0, liquidacao: 0, saldo }]
  const acc = {
    enabled: true, types: [], movements: [], buckets: [], main: [], today: T,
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
    const dearer = fundProgress(st(months(6, { kind: 'savings' })), rows, { value: 4000, source: 'previsto' })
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

  it('the usual month is not a basis for the fund (owner, 2026-12-18): it reads as no forecast', () => {
    const usual = { value: 600, source: 'habitual' as const }
    expect(fundBasis(usual)).toBeNull()
    expect(fundBasis(F)).toBe(780.55)
    expect(fundProgress(st(months(6, { kind: 'savings' })), rows, usual)).toEqual({ state: 'no-basis', have: 18300, months: 6 })
    expect(fundProgress(st(amount(9000, { kind: 'savings' })), rows, usual)).toMatchObject({ covers: null })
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
