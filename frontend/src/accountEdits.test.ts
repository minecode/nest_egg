import { describe, expect, it } from 'vitest'
import { changesText, flipSign, isChanged, moveCells, moveChanges, moveKey, moveText, parseMove, setMove } from './accountEdits'

// invented data only
const point = (year: number, month: number, reforco = 0, rendimento = 0) => ({ year, month, reforco, rendimento, liquidacao: 0, saldo: 0, is_future: false })
const cells = moveCells({ balances: { Cofre: [point(2025, 3, 100), point(2026, 3, 50, 1.5)], 'A|B': [point(2026, 3)] } } as never)
const at = (year: number, month: number, account: string) => ({ year, month, account })

describe('Contas › Movimentos: what was typed, until «Guardar» (#284)', () => {
  it('keeps the year, the month and the account where each value was typed', () => {
    let e = setMove({}, at(2026, 3, 'Cofre'), 'reforco', '75')
    e = setMove(e, at(2025, 12, 'Cofre'), 'rendimento', '2,5')
    expect(moveChanges(e, cells)).toEqual({
      items: [{ year: 2026, month: 3, account: 'Cofre', reforco: 75 }, { year: 2025, month: 12, account: 'Cofre', rendimento: 2.5 }],
      count: 2, invalid: false, years: [2025, 2026],
    })
  })

  it('an account with «|» in its name keeps its name', () => {
    expect(moveChanges(setMove({}, at(2026, 3, 'A|B'), 'reforco', '5'), cells).items).toEqual([{ year: 2026, month: 3, account: 'A|B', reforco: 5 }])
  })

  it('counts the fields, sends one item per account and month, and only what changed', () => {
    let e = setMove({}, at(2026, 3, 'Cofre'), 'reforco', '60')
    e = setMove(e, at(2026, 3, 'Cofre'), 'rendimento', '3')
    expect(moveChanges(e, cells)).toMatchObject({ count: 2, items: [{ reforco: 60, rendimento: 3 }] })
    // typed back to the saved value: nothing to save
    e = setMove(e, at(2026, 3, 'Cofre'), 'reforco', '50,00')
    expect(isChanged(e, cells, moveKey(2026, 3, 'Cofre'), 'reforco')).toBe(false)
    expect(moveChanges(e, cells)).toMatchObject({ count: 1, items: [{ year: 2026, month: 3, account: 'Cofre', rendimento: 3 }] })
    expect(moveChanges(e, cells).items[0]).not.toHaveProperty('reforco')
  })

  it('clearing a value saves 0; an amount that is not a number blocks the save', () => {
    expect(moveChanges(setMove({}, at(2025, 3, 'Cofre'), 'reforco', ''), cells).items).toEqual([{ year: 2025, month: 3, account: 'Cofre', reforco: 0 }])
    expect(moveChanges(setMove({}, at(2025, 3, 'Cofre'), 'reforco', 'abc'), cells)).toMatchObject({ count: 1, invalid: true, items: [] })
  })

  it('reads amounts as they are typed in Portuguese, and either minus sign', () => {
    expect(['1 234,50', '1.234,50', '-10', '\u221210', '', '-', 'x'].map(parseMove)).toEqual([1234.5, 1234.5, -10, -10, 0, 0, null])
    expect([flipSign('12,5'), flipSign('-12,5'), flipSign('\u221212,5'), flipSign('')]).toEqual(['-12,5', '12,5', '12,5', '-'])
  })

  it('shows what was typed, else the saved value', () => {
    const k = moveKey(2026, 3, 'Cofre')
    expect(moveText({}, cells, k, 'rendimento')).toBe('1,5')
    expect(moveText({}, cells, moveKey(2026, 4, 'Cofre'), 'reforco')).toBe('')
    expect(moveText(setMove({}, at(2026, 3, 'Cofre'), 'rendimento', '7,'), cells, k, 'rendimento')).toBe('7,')
  })

  it('says how many, and the years when they are not only the one on screen', () => {
    expect(changesText(0, [], 2026)).toBe('')
    expect(changesText(1, [2026], 2026)).toBe('1 alteração por guardar')
    expect(changesText(3, [2026], 2026)).toBe('3 alterações por guardar')
    expect(changesText(3, [2025], 2026)).toBe('3 alterações por guardar, em 2025')
    expect(changesText(3, [2024, 2025, 2026], 2026)).toBe('3 alterações por guardar, em 2024, 2025 e 2026')
  })
})
