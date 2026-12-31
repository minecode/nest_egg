import { describe, expect, it } from 'vitest'
import type { Analytics, AnalyticsMonth, ExpensesDetail } from './api'
import { expenseBasis } from './autonomy'
import {
  categoryLines, categoryMoves, defaultMonth, extraordinaryYear, largest, monthForecast, monthRowGroups, monthRows, monthTotal,
  monthWindow, moveModes, moveName, movesScope, regularFoot, regularYear, rowName, uncategorisedCell,
} from './expensesData'
import { paginate } from './paging'
import { withForecast } from './test/forecast'

// invented data only
const sp = (t: string) => t.replace(/\u00a0/g, ' ')
type Cell = { amount: number; items: { expr: string; amount: number; note: string | null; date?: string | null }[] | null }
const cell = (...items: [number, string | null][]): Cell => ({
  amount: items.reduce((s, [v]) => s + v, 0), items: items.map(([amount, note]) => ({ expr: String(amount), amount, note })),
})

/** 2026's sheet: Renda 500 every month; Super with two expenses in March (one without a description); Cafés only in
 *  December; Obras (extraordinary) in March. */
function detail(year = 2026): ExpensesDetail {
  const all = (v: number) => Object.fromEntries(Array.from({ length: 12 }, (_, i) => [String(i + 1), cell([v, 'Renda'])]))
  return {
    year, tab: `Despesas ${year}`,
    rows: [
      { section: 'regular', group: 'Casa', category: 'Renda', months: all(500), total: 6000 },
      { section: 'regular', group: 'Casa', category: 'Super', months: { 3: cell([80, 'Mercado'], [20, null]), 4: cell([-5, 'Devolução']) }, total: 95 },
      { section: 'regular', group: 'Lazer', category: 'Cafés', months: { 12: cell([30, 'Pastelaria']) }, total: 30 },
      { section: 'temporaria', group: null, category: 'Obras', months: { 3: cell([1200, 'Telhado']) }, total: 1200 },
    ],
  } as unknown as ExpensesDetail
}

function am(year: number, month: number, byCat: Record<string, number>, o: Partial<AnalyticsMonth> = {}): AnalyticsMonth {
  const total = Object.values(byCat).reduce((s, v) => s + v, 0)
  return {
    year, month, is_future: false, is_current: false, income: 0, income_forecast: 0, income_expected: 0, pending: 0, by_person: {},
    other_income: 0, other_by_category: {}, expenses: total, expenses_regular: total, expenses_temporary: 0, expenses_projected: total,
    expenses_forecast_avg: null, by_category: byCat, net_worth: null, savings: null, investments: null, available: null, event: null, ...o,
  }
}
const CATS: Analytics['categories'] = [
  { key: 'regular|Renda', section: 'regular', group: 'Casa', category: 'Renda' },
  { key: 'regular|Super', section: 'regular', group: 'Casa', category: 'Super' },
  { key: 'regular|Cafés', section: 'regular', group: 'Lazer', category: 'Cafés' },
  { key: 'temporaria|Obras', section: 'temporaria', group: null, category: 'Obras' },
]
/** 2025: Renda 480 and Super 120 a month. 2026: Renda 500 and Super 100 a month. */
function an(today = '2026-12-31', forecast?: number | null): Analytics {
  const months: AnalyticsMonth[] = []
  for (let m = 1; m <= 12; m++) months.push(am(2025, m, { 'regular|Renda': 480, 'regular|Super': 120 }))
  for (let m = 1; m <= 12; m++) months.push(am(2026, m, { 'regular|Renda': 500, 'regular|Super': 100 }))
  return withForecast({ today, people: [], other_categories: [], categories: CATS, months }, forecast)
}

describe('the month shown by default (#221)', () => {
  it('the current month; December of a past year; January of a year to come (31 Dec and 1 Jan)', () => {
    expect(defaultMonth(detail(2026), '2026-12-31')).toBe(12)
    expect(defaultMonth(detail(2026), '2027-01-01')).toBe(12)
    expect(defaultMonth(detail(2027), '2027-01-01')).toBe(1)
    expect(defaultMonth(detail(2027), '2026-12-31')).toBe(1)
    expect(defaultMonth(detail(2026), '2026-05-10')).toBe(5)
  })

  it('from «Por completar»: the latest month up to that one with an expense without a description', () => {
    expect(defaultMonth(detail(2026), '2026-12-31', true)).toBe(3)
    expect(defaultMonth(detail(2026), '2026-02-10', true)).toBe(2)
  })
})

describe('monthForecast: the forecast expense, never «o habitual» (decision 43)', () => {
  it('a month that is not the current one: its own forecast, by category', () => {
    const f = monthForecast(an(), '2026-12-31', 2026, 3)
    // the window is Mar 2025 – Feb 2026: 10 months of 2025 and 2 of 2026
    expect(f.byCategory['regular|Renda']).toBeCloseTo((480 * 10 + 500 * 2) / 12)
    expect(f.total).toBeCloseTo((600 * 12) / 12)
  })

  it('the current month: Visão geral\'s reference (expenseBasis), so both pages agree', () => {
    const a = an('2026-12-31', 650)
    const f = monthForecast(a, '2026-12-31', 2026, 12)
    expect(f.total).toBe(650)
    expect(f.total).toBe(expenseBasis(a.forecast, '2026-12-31')!.value)
    expect(f.byCategory['regular|Renda']).toBeCloseTo((480 + 500 * 11) / 12)
  })

  it('the first month of use: the first month with a forecast, only while it is the current one', () => {
    const a: Analytics = { ...an(), forecast: [{ year: 2027, month: 1, months: 1, total: 600, by_category: { 'regular|Renda': 500, 'regular|Super': 100 } }] }
    expect(monthForecast(a, '2026-12-31', 2026, 12)).toEqual({ total: 600, byCategory: a.forecast[0].by_category })
    expect(monthForecast(a, '2027-01-01', 2026, 12)).toEqual({ total: null, byCategory: {} })
  })

  it('without a forecast: «Sem previsão»', () => {
    expect(monthForecast(an('2026-12-31', null), '2026-12-31', 2026, 12)).toEqual({ total: null, byCategory: {} })
    expect(monthForecast(an(), '2026-12-31', 2025, 1)).toEqual({ total: null, byCategory: {} })
  })
})

describe('the month\'s table, total and largest expenses (#221)', () => {
  const f = monthForecast(an(), '2026-12-31', 2026, 3)

  it('every category by group, the extraordinary ones last; value, forecast and difference', () => {
    const rows = monthRows(detail(), 3, f)
    expect(rows.map((r) => (r.kind === 'group' ? `# ${r.name}` : r.category))).toEqual(['# Casa', 'Renda', 'Super', '# Lazer', 'Cafés', '# Extraordinárias', 'Obras'])
    const superRow = rows.find((r) => r.kind === 'cat' && r.category === 'Super')!
    expect(superRow).toMatchObject({ value: 100, unnamed: 1 })
    if (superRow.kind !== 'cat') throw new Error()
    expect(superRow.diff).toBeCloseTo(100 - (120 * 10 + 100 * 2) / 12)
    expect(sp(rowName(superRow, 3))).toMatch(/^Super, março: 100,00 €, previsto 116,67 €, 1 sem descrição$/)
    // an empty cell is a row too (where a new expense goes)
    expect(rows.find((r) => r.kind === 'cat' && r.category === 'Cafés')).toMatchObject({ value: 0 })
  })

  it('without a forecast the rows have none to compare with', () => {
    const rows = monthRows(detail(), 12, { byCategory: {}, total: null })
    expect(rows.filter((r) => r.kind === 'cat').every((r) => r.kind === 'cat' && r.forecast == null && r.diff == null)).toBe(true)
  })

  it('the total counts the extraordinary spending and states ±5 % of the forecast', () => {
    const t = monthTotal(detail(), 3, f)
    expect(t.total).toBe(1800)
    expect(t.temporary).toBe(1200)
    expect(t.state).toBe('acima')
    expect(monthTotal(detail(), 1, f).state).toBe('abaixo')
    expect(monthTotal(detail(), 1, { byCategory: {}, total: 510 }).state).toBe('dentro')
    expect(monthTotal(detail(), 1, { byCategory: {}, total: null }).state).toBeNull()
  })

  it('the largest expenses first, refunds left out', () => {
    expect(largest(detail(), 3).map((i) => [i.category, i.amount, i.index])).toEqual([['Obras', 1200, 0], ['Renda', 500, 0], ['Super', 80, 0], ['Super', 20, 1]])
    expect(largest(detail(), 4).map((i) => i.category)).toEqual(['Renda'])
  })

  it('paged by height, a page that starts inside a group repeats its name, and a name never ends a page', () => {
    const pages = paginate(monthRows(detail(), 3, f), 3, monthRowGroups)
    const names = pages.map((p) => p.map((r) => (r.kind === 'group' ? `# ${r.name}` : r.category)))
    expect(names).toEqual([['# Casa', 'Renda', 'Super'], ['# Lazer', 'Cafés'], ['# Extraordinárias', 'Obras']])
    const tight = paginate(monthRows(detail(), 3, f), 2, monthRowGroups).map((p) => p.map((r) => (r.kind === 'group' ? `# ${r.name}` : r.category)))
    expect(tight[1]).toEqual(['# Casa (cont.)', 'Super'])
  })

  it('the year grid\'s window of months', () => {
    expect(monthWindow(1, 12)).toHaveLength(12)
    expect(monthWindow(10, 6)).toEqual([7, 8, 9, 10, 11, 12])
    expect(monthWindow(-3, 4)).toEqual([1, 2, 3, 4])
  })
})

describe('Por categoria (#221): «Este mês» and «Ano até hoje» around the turn of the year', () => {
  it('«Este mês» only in the current year', () => {
    expect(moveModes(2026, '2026-12-31')).toEqual(['mes', 'ano'])
    expect(moveModes(2026, '2027-01-01')).toEqual(['ano'])
  })

  it('«Ano até hoje» on 31 Dec: January to November against the same months, the largest difference first', () => {
    const m = categoryMoves(an(), null, 2026, '2026-12-31', 'ano')
    expect(m.months).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11])
    expect(m.rows.map((r) => [r.category, r.diff])).toEqual([['Renda', 220], ['Super', -220]])
    expect(movesScope(m, 2026)).toBe('De janeiro a novembro, face aos mesmos meses de 2025.')
    expect(sp(moveName(m.rows[1], 'ano', 2026))).toBe('Super: 1 100,00 €, menos 220,00 € do que em 2025 (1 320,00 €)')
  })

  it('on 1 Jan the year before is closed: the whole year', () => {
    const m = categoryMoves(an('2027-01-01'), null, 2026, '2027-01-01', 'ano')
    expect(m.months).toHaveLength(12)
    expect(movesScope(m, 2026)).toBe('O ano todo, face a 2025.')
  })

  it('on 1 Jan the new year has nothing closed to compare', () => {
    const a = an('2027-01-01')
    a.months.push(am(2027, 1, { 'regular|Renda': 500 }, { is_current: true }))
    expect(categoryMoves(a, null, 2027, '2027-01-01', 'ano').empty).toBe('Ainda não há meses fechados de 2027 para comparar.')
  })

  it('«Este mês» against each category\'s forecast; without a forecast, why', () => {
    const f = { byCategory: { 'regular|Renda': 490, 'regular|Super': 150 }, total: 640 }
    const m = categoryMoves(an(), f, 2026, '2026-12-31', 'mes')
    expect(m.rows.map((r) => [r.category, r.diff])).toEqual([['Super', -50], ['Renda', 10]])
    expect(movesScope(m, 2026)).toBe('Dezembro, face ao previsto de cada categoria.')
    expect(categoryMoves(an(), { byCategory: {}, total: null }, 2026, '2026-12-31', 'mes').empty).toBe('Ainda não há despesa prevista para este mês.')
  })

  it('the year\'s regular and extraordinary spending', () => {
    const r = regularYear(detail(), '2026-12-31')
    expect(r).toMatchObject({ total: 6125, months: 12 })
    expect(sp(regularFoot(r))).toBe('Média de 510,42 € por mês (12 meses).')
    expect(regularYear(detail(2027), '2026-12-31').mean).toBeNull()
    expect(extraordinaryYear(detail())).toEqual({ total: 1200, rows: [{ key: 'temporaria|Obras', category: 'Obras', total: 1200 }] })
  })
})

describe('expenses to categorise (#327)', () => {
  const withUncat = (months: object, year = 2026) => ({ ...detail(year), rows: [...detail(year).rows,
    { section: 'temporaria', group: null, category: 'Sem categoria', months, total: 0 }] }) as unknown as ExpensesDetail
  it('opens the latest month up to today with one: December on 31 Dec, the same December on 1 Jan', () => {
    const d = withUncat({ 3: cell([9, 'Loja']), 12: cell([4, 'Café']) })
    expect(uncategorisedCell(d, '2026-11-30')).toEqual({ cat: 'Sem categoria', section: 'temporaria', month: 3 })
    expect(uncategorisedCell(d, '2026-12-31')).toEqual({ cat: 'Sem categoria', section: 'temporaria', month: 12 })
    expect(uncategorisedCell(d, '2027-01-01')).toEqual({ cat: 'Sem categoria', section: 'temporaria', month: 12 })
    expect(uncategorisedCell(withUncat({ 1: cell([4, 'Café']) }, 2027), '2027-01-01')).toMatchObject({ month: 1 })
    // the month of the entry chosen in «Por completar», if it still has one
    expect(uncategorisedCell(d, '2026-12-31', 3)).toMatchObject({ month: 3 })
    expect(uncategorisedCell(d, '2026-12-31', 5)).toMatchObject({ month: 12 })
  })
  it('nothing to open without them, or once they were all moved to a category', () => {
    expect(uncategorisedCell(detail(), '2026-12-31')).toBeNull()
    expect(uncategorisedCell(withUncat({ 3: { amount: 0, items: [] } }), '2026-12-31')).toBeNull()
  })
})

describe('Todas as categorias (#221)', () => {
  it('search ignores accents and case, by name or group; sorting by value, name or difference', () => {
    expect(categoryLines(detail(), an(), 'cafes', 'valor').map((l) => l.category)).toEqual(['Cafés'])
    expect(categoryLines(detail(), an(), 'CASA', 'nome').map((l) => l.category)).toEqual(['Renda', 'Super'])
    expect(categoryLines(detail(), an(), '', 'valor').map((l) => l.category)).toEqual(['Renda', 'Obras', 'Super', 'Cafés'])
    const lines = categoryLines(detail(), an(), '', 'diferenca')
    // Super −1 345 €, Obras +1 200 € (none in 2025), Renda +240 €, Cafés +30 €
    expect(lines.map((l) => l.category)).toEqual(['Super', 'Obras', 'Renda', 'Cafés'])
    const renda = lines.find((l) => l.category === 'Renda')!
    expect(renda).toMatchObject({ before: 5760, diff: 240 })
    expect(renda.share).toBeCloseTo(6000 / 6125)
    expect(lines.find((l) => l.category === 'Obras')!.share).toBe(1)
  })
})
