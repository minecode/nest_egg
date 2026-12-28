import { expect, it } from 'vitest'
import type { StatementTx } from './api'
import { addedText, countText, destKey, destOf, EARNED, splitDay, TO_MAIN, withDay, withoutDay } from './statementData'

const on = (date: string) => ({ date, year: Number(date.slice(0, 4)), month: Number(date.slice(5, 7)) }) as StatementTx

it('the day before a note is taken only when it is the movement\'s, whole', () => {
  expect(withoutDay('02/03 poupança', on('2026-03-02'))).toBe('poupança')
  expect(withoutDay('2/3 poupança', on('2026-03-02'))).toBe('poupança')
  expect(withoutDay('1/12 renda', on('2026-01-01'))).toBe('1/12 renda')
  expect(withoutDay('03/03 poupança', on('2026-03-02'))).toBe('03/03 poupança')
  expect(withoutDay(null, on('2026-03-02'))).toBe('')
  expect(withDay(' poupança ', on('2026-03-02'))).toBe('02/03 poupança')
  expect(withDay('', on('2026-03-02'))).toBe('02/03')
})

it('the day of an entry is its own, whatever the movement\'s', () => {
  expect(splitDay('12/11 REFORCO')).toEqual({ day: '12/11', text: 'REFORCO' })
  expect(splitDay('1/2')).toEqual({ day: '1/2', text: '' })
  expect(splitDay('12/11 13/11 REFORCO')).toEqual({ day: '12/11', text: '13/11 REFORCO' })
  for (const none of ['REFORCO 12/11', '12/110 REFORCO', '', null]) expect(splitDay(none)).toEqual({ day: '', text: none ?? '' })
})

it('an account or a person in the list of categories never looks like a category', () => {
  for (const d of [{ kind: 'account' as const, name: 'A: B|c' }, { kind: 'salary' as const, name: 'Ana' }, TO_MAIN, EARNED]) expect(destOf(destKey(d))).toEqual(d)
  for (const cat of ['', 'regular|Casa: obras', 'Juros e dividendos', 'temporaria|account']) expect(destOf(cat)).toBeNull()
})

it('counts agree in number and gender', () => {
  const n = { expenses: 0, incomes: 0, moves: 0, salaries: 0 }
  expect(countText({ expenses: 18, incomes: 3, moves: 1, salaries: 2 })).toBe('18 despesas, 3 receitas, 1 movimento entre contas e 2 vencimentos')
  expect(addedText({ ...n, expenses: 1 }, 0, [])).toBe('1 despesa do extrato adicionada.')
  expect(addedText({ ...n, moves: 1 }, 0, [])).toBe('1 movimento entre contas do extrato adicionado.')
  expect(countText({ ...n, moves: 2, earned: 1 }, true)).toBe('2 movimentos e 1 rendimento')
  expect(addedText({ ...n, earned: 2 }, 0, [], 'XTB')).toBe('2 rendimentos do extrato de «XTB» adicionados.')
  expect(addedText({ ...n, expenses: 1 }, 0, [], 'XTB')).toBe('1 despesa do extrato de «XTB» adicionada.')
  expect(addedText({ ...n, incomes: 2, moves: 1, salaries: 2 }, 0, [])).toBe('2 receitas e 1 movimento entre contas do extrato adicionados. 2 vencimentos ficaram como recebidos.')
})
