import { describe, expect, it } from 'vitest'
import type { ExpensesDetail } from './api'
import { dateClearedNote, dayMonth, inMonth, lastExpenseDate, monthBounds, splitByDate } from './itemDates'

// invented data only
describe('item dates (#189)', () => {
  it('month bounds for the native date input, leap years included', () => {
    expect(monthBounds(2026, 12)).toEqual({ min: '2026-12-01', max: '2026-12-31' })
    expect(monthBounds(2028, 2)).toEqual({ min: '2028-02-01', max: '2028-02-29' })
    expect(monthBounds(2027, 2).max).toBe('2027-02-28')
    expect(inMonth('2026-12-05', 2026, 12)).toBe(true)
    expect(inMonth('2026-11-30', 2026, 12)).toBe(false)
  })
  it('short date as voz.md writes it: «3 dez»', () => {
    expect(dayMonth('2026-12-03')).toBe('3 dez')
    expect(dayMonth('2027-01-15')).toBe('15 jan')
  })
  it('dated items by day (stable), the undated ones apart in their own order', () => {
    const items = [{ id: 'a', date: null }, { id: 'b', date: '2026-12-09' }, { id: 'c', date: '2026-12-02' }, { id: 'd' }, { id: 'e', date: '2026-12-09' }]
    const asc = splitByDate(items)
    expect(asc.dated.map((i) => i.id)).toEqual(['c', 'b', 'e'])
    expect(asc.undated.map((i) => i.id)).toEqual(['a', 'd'])
    expect(splitByDate(items, 'desc').dated.map((i) => i.id)).toEqual(['b', 'e', 'c'])
  })
  it('the most recent date of the month up to today; null without dates', () => {
    const d = { year: 2026, tab: 'Despesas 26', rows: [
      { section: 'regular', group: 'Casa', category: 'Super', total: 0, months: { 12: { amount: 30, items: [
        { expr: '10', amount: 10, note: null, date: '2026-12-04' }, { expr: '20', amount: 20, note: null, date: '2026-12-20' }] } } },
      { section: 'regular', group: 'Casa', category: 'Luz', total: 0, months: { 12: { amount: 5, items: [{ expr: '5', amount: 5, note: null, date: '2026-11-30' }] },
        11: { amount: 5, items: [{ expr: '5', amount: 5, note: null, date: '2026-11-12' }] } } },
    ] } as unknown as ExpensesDetail
    expect(lastExpenseDate(d, 2026, 12, '2026-12-12')).toBe('2026-12-04')  // the 20th is still ahead
    expect(lastExpenseDate(d, 2026, 12, '2026-12-31')).toBe('2026-12-20')
    expect(lastExpenseDate(d, 2026, 10, '2026-12-31')).toBeNull()
    expect(lastExpenseDate(d, 2027, 12, '2027-12-31')).toBeNull()  // another year's data
    expect(lastExpenseDate(undefined, 2026, 12, '2026-12-31')).toBeNull()
  })
  it('1 January: a 31 December date kept in January\'s column is not «Despesas até 31 dez» (#189 review)', () => {
    const jan = (dates: (string | null)[]) => ({ year: 2027, rows: [
      { section: 'regular', group: 'Casa', category: 'Mercado', total: 0,
        months: { 1: { amount: dates.length, items: dates.map((date) => ({ expr: '1', amount: 1, note: null, date })) } } },
    ] }) as unknown as ExpensesDetail
    expect(lastExpenseDate(jan(['2026-12-31', null]), 2027, 1, '2027-01-01')).toBeNull()
    expect(lastExpenseDate(jan(['2026-12-31', '2027-01-01']), 2027, 1, '2027-01-01')).toBe('2027-01-01')
  })
  it('the move warning only when the engine took the date away', () => {
    expect(dateClearedNote({ date_cleared: true })).toBe(' · A data foi retirada porque não é do mês novo.')
    expect(dateClearedNote({})).toBe('')
  })
})
