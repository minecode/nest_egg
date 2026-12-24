import { describe, expect, it } from 'vitest'
import { defaultStart, initialAnswers, isSuggested, newAccount, suggestedGroups, toBody, yearOptions } from './model'

describe('the first month by default (today fixed, test_year_rollover)', () => {
  it('on 31 December: December of this year, and next year can be chosen', () => {
    const today = new Date(2026, 11, 31, 23, 59)
    expect(defaultStart(today)).toEqual({ year: 2026, month: 12 })
    const years = yearOptions(today, 2000)
    expect(years[0]).toBe(2027)
    expect(years.at(-1)).toBe(2000)
  })
  it('on 1 January: January of the new year, up to the year after', () => {
    const today = new Date(2027, 0, 1, 0, 1)
    expect(defaultStart(today)).toEqual({ year: 2027, month: 1 })
    expect(yearOptions(today, 2000)[0]).toBe(2028)
  })
})

describe('the answers', () => {
  it('start with the folder\'s name (empty in limited mode), one person and the suggested list', () => {
    const a = initialAnswers('Casa Inventada', new Date(2026, 5, 1))
    expect(a.household).toBe('Casa Inventada')
    expect(a.people).toHaveLength(1)
    expect(isSuggested(a.groups)).toBe(true)
    expect(initialAnswers(null, new Date()).household).toBe('')
  })

  it('go to the engine tidy, groups always explicit, empty accounts left out, no balance as 0 (§12.8)', () => {
    const a = initialAnswers('  Casa   Inventada ', new Date(2026, 11, 31))
    a.people[0] = { ...a.people[0], name: ' Ana ', net: null }
    const kept = { ...newAccount(), name: 'Poupança', balance: null }
    a.accounts = [newAccount(), kept]
    const { body, index } = toBody(a)
    expect(body.household).toBe('Casa Inventada')
    expect(body.people).toEqual([{ name: 'Ana', net: null }])
    expect(body.start_year).toBe(2026)
    expect(body.start_month).toBe(12)
    expect(body.groups).toHaveLength(5)
    expect(body.accounts).toEqual([{ name: 'Poupança', type: 'Conta poupança', balance: 0 }])
    expect(body.opening_available).toBe(0)
    expect(toBody({ ...a, opening: -80.5 }).body.opening_available).toBe(-80.5)
    expect(index.accounts).toEqual([kept.id])
    expect(index.categories[0]).toHaveLength(4)
  })

  it('a changed list is not the suggestion any more; a tidied one still is', () => {
    const g = suggestedGroups()
    g[0] = { ...g[0], name: ' Casa ' }
    expect(isSuggested(g)).toBe(true)
    expect(isSuggested(g.slice(1))).toBe(false)
  })
})
