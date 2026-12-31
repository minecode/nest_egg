import { describe, expect, it } from 'vitest'
import type { Analytics, AnalyticsMonth } from './api'
import {
  balanceLabel, categoryChanges, changesScope, cumulative, deltaText, incomeFoot, noCompareText, previousYear, rateFoot,
  savedSentence, yearFigures,
} from './yearData'

// invented data only
const sp = (t: string) => t.replace(/\u00a0/g, ' ')

type Opts = Partial<Pick<AnalyticsMonth, 'is_future' | 'is_current' | 'income' | 'income_expected' | 'expenses_forecast_avg' | 'expenses_temporary'>> & {
  cats?: Record<string, number>
}
function am(year: number, month: number, o: Opts = {}): AnalyticsMonth {
  const cats = o.cats ?? { 'regular|Renda': 500, 'regular|Cafés': 100 }
  const total = Object.values(cats).reduce((s, v) => s + v, 0)
  const temporary = o.expenses_temporary ?? Object.entries(cats).filter(([k]) => k.startsWith('temporaria|')).reduce((s, [, v]) => s + v, 0)
  return {
    year, month, is_future: o.is_future ?? false, is_current: o.is_current ?? false,
    income: o.income ?? 1000, income_forecast: 0, income_expected: o.income_expected ?? o.income ?? 1000, pending: 0,
    by_person: {}, other_income: 0, other_by_category: {}, expenses: total, expenses_regular: total - temporary, expenses_temporary: temporary,
    expenses_projected: total, expenses_forecast_avg: o.expenses_forecast_avg ?? null, by_category: cats,
    net_worth: null, savings: null, investments: null, available: null, event: null,
  }
}
const CATS: Analytics['categories'] = [
  { key: 'regular|Renda', section: 'regular', group: 'Casa', category: 'Renda' },
  { key: 'regular|Cafés', section: 'regular', group: 'Lazer', category: 'Cafés' },
  { key: 'regular|Ginásio', section: 'regular', group: 'Saúde', category: 'Ginásio' },
  { key: 'temporaria|Obras', section: 'temporaria', group: null, category: 'Obras' },
]
const an = (months: AnalyticsMonth[], today = '2026-12-31'): Analytics => ({ today, people: [], other_categories: [], categories: CATS, months, forecast: [] })
/** A whole closed year: 12 months of 1 000 € income and 600 € expenses. */
const closedYear = (year: number, o: Opts = {}) => Array.from({ length: 12 }, (_, i) => am(year, i + 1, o))

describe('yearFigures (#198)', () => {
  it('a closed year: the registered months add up, no forecast', () => {
    const f = yearFigures(an(closedYear(2025)), 2025)!
    expect(f.present).toBe(12)
    expect(f.income).toBe(12000)
    expect(f.expenses).toBe(7200)
    expect(f.balance).toBe(4800)
    expect(f.rate).toBeCloseTo(0.4)
    expect(f.projected).toBe(0)
    expect(balanceLabel(f)).toBe('Saldo em 2025')
    expect(incomeFoot(f)).toBeNull()
  })

  it('the current month counts at least its forecast, the months to come their forecast; the income expected', () => {
    const months = [
      ...Array.from({ length: 10 }, (_, i) => am(2026, i + 1)),
      // November is the current month: 600 € registered, 800 € forecast; 1 000 € expected, 400 € received
      am(2026, 11, { is_current: true, income: 400, income_expected: 1000, expenses_forecast_avg: 800 }),
      am(2026, 12, { is_future: true, income: 1000, cats: {}, expenses_forecast_avg: 800 }),
    ]
    const f = yearFigures(an(months, '2026-11-15'), 2026)!
    expect(f.months[10]).toMatchObject({ projected: true, expenses: 800, income: 1000 })
    expect(f.months[11]).toMatchObject({ projected: true, expenses: 800, income: 1000, noForecast: false })
    expect(f.income).toBe(12000)
    expect(f.expenses).toBe(600 * 10 + 1600)
    expect(f.pending).toBe(600)
    expect(f.projected).toBe(2)
    expect(balanceLabel(f)).toBe('Saldo previsto em 2026')
    expect(sp(incomeFoot(f)!)).toBe('Inclui 600,00 € por receber.')
  })

  it('a registered total above the forecast wins over it', () => {
    const f = yearFigures(an([am(2026, 12, { is_current: true, expenses_forecast_avg: 100 })]), 2026)!
    expect(f.months[11].expenses).toBe(600)
  })

  it('a month to come without the forecast: «Sem previsão» for the year', () => {
    const f = yearFigures(an([am(2026, 11, { is_current: true, expenses_forecast_avg: 500 }), am(2026, 12, { is_future: true, cats: {} })], '2026-11-02'), 2026)!
    expect(f.noForecast).toBe(true)
  })

  it('no month of the year in the file: null', () => {
    expect(yearFigures(an(closedYear(2025)), 2026)).toBeNull()
  })
})

describe('previousYear (#198)', () => {
  it('compares only with a whole year', () => {
    expect(previousYear(an(closedYear(2026)), 2026)).toEqual({ kind: 'none' })
    const partial = an([am(2025, 11), am(2025, 12), ...closedYear(2026)])
    expect(previousYear(partial, 2026)).toEqual({ kind: 'partial', months: 2 })
    expect(noCompareText({ kind: 'partial', months: 2 }, 2026)).toBe('2025 só tem 2 meses no ficheiro: sem comparação.')
    expect(noCompareText({ kind: 'partial', months: 1 }, 2026)).toBe('2025 só tem 1 mês no ficheiro: sem comparação.')
    expect(noCompareText({ kind: 'none' }, 2026)).toBe('Ainda não há 2025 no ficheiro para comparar.')
    const p = previousYear(an([...closedYear(2025), ...closedYear(2026)]), 2026)
    expect(p.kind).toBe('ok')
  })

  it('words for the difference and the savings rate', () => {
    expect(sp(deltaText(1234.5, 2025))).toBe('+1 234,50 € do que em 2025')
    expect(deltaText(0.001, 2025)).toBe('Igual a 2025')
    const a = an([...closedYear(2025), ...closedYear(2026)])
    const f = yearFigures(a, 2026)!
    expect(rateFoot(f, previousYear(a, 2026))).toMatch(/^Taxa de poupança: .+ \(2025: .+\)$/)
    expect(rateFoot(f, { kind: 'none' })).not.toContain('2025')
  })
})

describe('categoryChanges: the months compared around the turn of the year (#198)', () => {
  // Cafés rose 50 € a month in 2026; Ginásio fell 40 € a month; Renda the same; Obras extraordinary
  const y2025 = closedYear(2025, { cats: { 'regular|Renda': 500, 'regular|Cafés': 100, 'regular|Ginásio': 40 } })
  const y2026 = closedYear(2026, { cats: { 'regular|Renda': 500, 'regular|Cafés': 150, 'temporaria|Obras': 25 } })
  const a = an([...y2025, ...y2026])

  it('on 31 Dec the running December is left out: January to November', () => {
    const ch = categoryChanges(a, 2026, '2026-12-31')
    expect(ch.months).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11])
    expect(ch.rises.map((c) => [c.category, c.diff])).toEqual([['Cafés', 550]])
    expect(ch.falls.map((c) => [c.category, c.diff])).toEqual([['Ginásio', -440]])
    expect(changesScope(ch.months, 2026)).toBe('De jan a nov, face aos mesmos meses de 2025.')
    // the extraordinary spending apart, every month registered so far (December included)
    expect(ch.extraordinary.map((c) => c.category)).toEqual(['Obras'])
    expect(ch.temporary).toBe(300)
  })

  it('on 1 Jan the year before is closed: all 12 months', () => {
    const ch = categoryChanges(a, 2026, '2027-01-01')
    expect(ch.months).toHaveLength(12)
    expect(ch.rises[0].diff).toBe(600)
    expect(changesScope(ch.months, 2026)).toBe('O ano todo, face aos mesmos meses de 2025.')
  })

  it('on 1 Jan the new year has no closed month yet', () => {
    const ch = categoryChanges(an([...y2026, am(2027, 1, { is_current: true })], '2027-01-01'), 2027, '2027-01-01')
    expect(ch.months).toEqual([])
    expect(ch.rises).toEqual([])
    expect(changesScope(ch.months, 2027)).toBe('Ainda não há meses fechados de 2027 para comparar as categorias.')
  })

  it('in February only January: «Janeiro, face ao mesmo mês»', () => {
    expect(changesScope([1], 2026)).toBe('Janeiro, face ao mesmo mês de 2025.')
  })

  it('a change under the threshold (max(10 €, 5 %)) is not named', () => {
    const small = an([am(2025, 1, { cats: { 'regular|Renda': 500 } }), am(2026, 1, { cats: { 'regular|Renda': 520 } })])
    expect(categoryChanges(small, 2026, '2026-03-01').rises).toEqual([])
  })
})

describe('the sentences and the running saldo (#198)', () => {
  it('saved more, less, the same; with the forecast in the present tense', () => {
    expect(sp(savedSentence(1200, 2025, false))).toBe('Poupaste mais 1 200,00 € do que em 2025.')
    expect(sp(savedSentence(-50, 2025, true))).toBe('Com a previsão, poupas menos 50,00 € do que em 2025.')
    expect(savedSentence(0, 2025, false)).toBe('Poupaste o mesmo que em 2025.')
  })

  it('the running saldo skips the months the file does not have', () => {
    const f = yearFigures(an([am(2026, 1), am(2026, 2), am(2026, 4)]), 2026)
    expect(cumulative(f).slice(0, 5)).toEqual([400, 800, null, 1200, null])
    expect(cumulative(null)).toEqual(Array(12).fill(null))
  })
})
