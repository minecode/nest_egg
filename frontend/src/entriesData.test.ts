import { describe, expect, it } from 'vitest'
import type { AccountEntry } from './api'
import { accountEnd, effectOf, endKey, endOf, entryMonths, isFuture, MAIN_END, monthsText, OUTSIDE } from './entriesData'

// Invented data only.
const move = (month: number, over: Partial<AccountEntry> = {}): AccountEntry => ({
  row: month + 10, type: 'movimento', year: 2026, month, amount: 10, source: MAIN_END, target: accountEnd('Cofre'), note: null, income: null, editable: true, fixed_note: false, ...over,
})
const all = { month: null, account: null }

describe('entryMonths', () => {
  it('this month first, back to January, then the months still to come', () => {
    const months = entryMonths([move(1), move(3), move(5), move(2), move(4), move(3, { row: 40 }), move(6, { year: 2025 })], 2026, all, '2026-03-20')
    expect(months.map((m) => [m.month, m.future, m.items.length])).toEqual([[3, false, 2], [2, false, 1], [1, false, 1], [4, true, 1], [5, true, 1]])
  })

  it.each([['2026-12-31', [12, 1]], ['2027-01-01', [12, 1]], ['2026-01-01', [1, 12]]])('today %s: %j', (today, order) => {
    expect(entryMonths([move(1), move(12)], 2026, all, today).map((m) => m.month)).toEqual(order)
  })

  it('an account finds its movements on both ends and its income', () => {
    const items = [move(1), move(2, { source: accountEnd('Cofre'), target: OUTSIDE }), move(3, { type: 'rendimento', source: null }), move(4, { target: accountEnd('Outra') })]
    expect(entryMonths(items, 2026, { month: null, account: 'Cofre' }, '2026-12-01').map((m) => m.month)).toEqual([3, 2, 1])
    expect(entryMonths(items, 2026, { month: 2, account: 'Outra' }, '2026-12-01')).toEqual([])
  })
})

it('an account called like one of the other ends is still an account', () => {
  for (const end of [MAIN_END, OUTSIDE, accountEnd('main'), accountEnd('outside'), accountEnd('account:x')]) expect(endOf(endKey(end))).toEqual(end)
  expect(endOf('')).toBeNull()
})

it('isFuture does not depend on the time zone or the hour', () => {
  expect(isFuture('2026-12-31', 2026, 12)).toBe(false)
  expect(isFuture('2026-12-31', 2027, 1)).toBe(true)
  expect(isFuture('2027-01-01', 2027, 1)).toBe(false)
})

it('says what happens to each balance', () => {
  const [a, b] = [accountEnd('A'), accountEnd('B')]
  expect(effectOf(MAIN_END, a, false)).toBe('O Disponível desce e «A» sobe.')
  expect(effectOf(a, MAIN_END, false)).toBe('«A» desce e o Disponível sobe.')
  expect(effectOf(a, MAIN_END, true)).toContain('O Disponível não volta a subir')
  expect(effectOf(a, b, false)).toBe('«A» desce e «B» sobe. O Disponível não muda.')
  expect(effectOf(a, OUTSIDE, false)).toContain('o Disponível não muda')
  expect(effectOf(OUTSIDE, a, false)).toBe('«A» sobe com dinheiro que veio de fora. O Disponível não muda e não conta como receita.')
  expect(effectOf(a, null, false)).toBeNull()
})

it('monthsText', () => {
  expect(monthsText(10, 12, 2026)).toBe('de out a dez 2026')
  expect(monthsText(12, 12, 2026)).toBe('em dez 2026')
})
