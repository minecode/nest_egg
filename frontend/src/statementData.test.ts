import { expect, it } from 'vitest'
import type { StatementTx } from './api'
import { addedText, countText, destKey, destOf, withDay, withoutDay } from './statementData'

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

it('an account or a person in the list of categories never looks like a category', () => {
  for (const d of [{ kind: 'account' as const, name: 'A: B|c' }, { kind: 'salary' as const, name: 'Ana' }]) expect(destOf(destKey(d))).toEqual(d)
  for (const cat of ['', 'regular|Casa: obras', 'Juros e dividendos', 'temporaria|account']) expect(destOf(cat)).toBeNull()
})

it('counts agree in number and gender', () => {
  const n = { expenses: 0, incomes: 0, moves: 0, salaries: 0 }
  expect(countText({ expenses: 18, incomes: 3, moves: 1, salaries: 2 })).toBe('18 despesas, 3 receitas, 1 movimento entre contas e 2 vencimentos')
  expect(addedText({ ...n, expenses: 1 }, 0, [])).toBe('1 despesa do extrato adicionada.')
  expect(addedText({ ...n, moves: 1 }, 0, [])).toBe('1 movimento entre contas do extrato adicionado.')
  expect(addedText({ ...n, incomes: 2, moves: 1, salaries: 2 }, 0, [])).toBe('2 receitas e 1 movimento entre contas do extrato adicionados. 2 vencimentos ficaram como recebidos.')
})
