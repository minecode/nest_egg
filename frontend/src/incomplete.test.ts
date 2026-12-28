import { describe, expect, it } from 'vitest'
import type { ExpensesDetail, IncomeDetail, IncomeHistory } from './api'
import { collectIncomplete, incompleteName, incompleteText } from './incomplete'

// invented data only
const exp = {
  year: 2026, tab: 'Despesas 26',
  rows: [
    { section: 'regular', group: 'Casa', category: 'Renda', total: 0, months: {
      1: { amount: 30, items: [{ expr: '10', amount: 10, note: null }, { expr: '20', amount: 20, note: 'luz' }] },
      7: { amount: 5, items: [{ expr: '5', amount: 5, note: null }] }, // after today: a projection, not counted
    } },
    { section: 'temporaria', group: null, category: 'Obras', total: 0, months: { 3: { amount: 0, items: [{ expr: '0', amount: 0, note: null }] } } },
  ],
} as unknown as ExpensesDetail
const hist = {
  today: '2026-06-10', people: ['Ana'], categories: [], years: [],
  items: [
    { year: 2026, month: 2, is_future: false, index: 0, expr: '', amount: 50, note: null, category: null, description: null },
    { year: 2026, month: 2, is_future: false, index: 1, expr: '', amount: 60, note: null, category: 'Prémios', description: null },
    { year: 2026, month: 4, is_future: false, index: 0, expr: '', amount: 70, note: null, category: 'Prémios', description: 'Sorteio' },
    { year: 2025, month: 4, is_future: false, index: 0, expr: '', amount: 80, note: null, category: null, description: null },
  ],
} as unknown as IncomeHistory
const inc = { year: 2026, payslips: [{ month: 5, person: 'Ana', extra_items: [{ amount: 15, note: null }, { amount: 9, note: 'bónus' }] }] } as unknown as IncomeDetail

describe('collectIncomplete', () => {
  it('counts the months up to today: expenses with no note (and an amount), other incomes with no category or description (once), payslip extras with no note', () => {
    const r = collectIncomplete(2026, '2026-06-10', exp, hist, inc)
    expect(r.expenses.map((e) => [e.month, e.label, e.amount])).toEqual([[1, 'Renda', 10]])
    expect(r.incomes.map((e) => [e.month, e.missing, e.target])).toEqual([
      [2, 'sem descrição nem categoria', 'receitas_sem_categoria'],
      [2, 'sem descrição', 'receitas_sem_descricao'],
      [5, 'outro valor do recibo sem descrição', 'extras_sem_nota'],
    ])
  })
  it('an expense in the extraordinary category «Sem categoria» is to categorise (#327), named by its description', () => {
    const row = (section: string, items: object[]) => ({ section, group: null, category: 'Sem categoria', total: 0, months: { 3: { amount: 0, items } } })
    const d = { year: 2026, rows: [
      row('temporaria', [{ expr: '9', amount: 9, note: 'Loja Nova' }, { expr: '4', amount: 4, note: null }]),
      { ...row('temporaria', [{ expr: '3', amount: 3, note: 'Outra Loja' }]), category: 'sem categoria ' },  // written by hand: the engine uses it too
      row('regular', [{ expr: '2', amount: 2, note: 'só o nome é igual' }])] } as unknown as ExpensesDetail
    expect(collectIncomplete(2026, '2026-06-10', d, undefined, undefined).expenses.map((e) => [e.label, e.missing, e.target])).toEqual([
      ['Loja Nova', 'sem categoria', 'despesas_sem_categoria'], ['Despesa', 'sem descrição nem categoria', 'despesas_sem_categoria'], ['Outra Loja', 'sem categoria', 'despesas_sem_categoria']])
  })
  it('31 Dec counts the whole year; on 1 Jan the past year is complete and the new one starts at January (ymOf, no UTC shift)', () => {
    const dec = { ...exp, rows: [{ ...exp.rows[0], months: { 12: { amount: 9, items: [{ expr: '9', amount: 9, note: null }] } } }] } as unknown as ExpensesDetail
    expect(collectIncomplete(2026, '2026-12-31', dec, undefined, undefined).expenses.map((e) => e.month)).toEqual([12])
    expect(collectIncomplete(2026, '2027-01-01', dec, undefined, undefined).expenses.map((e) => e.month)).toEqual([12])
    const jan = { ...exp, year: 2027, rows: [{ ...exp.rows[0], months: { 1: { amount: 9, items: [{ expr: '9', amount: 9, note: null }] }, 2: { amount: 9, items: [{ expr: '9', amount: 9, note: null }] } } }] } as unknown as ExpensesDetail
    // 1 January: January counts (new Date('2027-01-01') would be 31 Dec 2026 west of Greenwich), February not yet
    expect(collectIncomplete(2027, '2027-01-01', jan, undefined, undefined).expenses.map((e) => e.month)).toEqual([1])
    expect(collectIncomplete(2027, '2026-12-31', jan, undefined, undefined).expenses).toEqual([])
  })
  it('a past year counts every month; a missing tab counts nothing', () => {
    expect(collectIncomplete(2026, '2027-01-02', exp, hist, inc).expenses).toHaveLength(2)
    expect(collectIncomplete(2026, '2026-06-10', undefined, undefined, undefined)).toEqual({ year: 2026, expenses: [], incomes: [] })
  })
})

describe('incompleteText (painel.md §3.7 copy)', () => {
  it('lists both sides with Intl.ListFormat, plural without «(s)»', () => {
    expect(incompleteText(30, 7, 2026)).toBe('30 despesas e 7 receitas por completar em 2026')
    expect(incompleteText(1, 1, 2026)).toBe('1 despesa e 1 receita por completar em 2026')
  })
  it('leaves out the side that is 0; empty at 0', () => {
    expect(incompleteText(0, 7, 2026)).toBe('7 receitas por completar em 2026')
    expect(incompleteText(1, 0, 2025)).toBe('1 despesa por completar em 2025')
    expect(incompleteText(0, 0, 2026)).toBe('')
  })
  it('the accessible name starts with the visible text (WCAG 2.5.3)', () => {
    expect(incompleteName(30, 7, 2026)).toBe('Por completar · 37: 30 despesas e 7 receitas por completar em 2026')
  })
})
