import { describe, expect, it } from 'vitest'
import { newAccount, newPerson } from './model'
import { followFolder, hasAnswers } from './kept'
import { newSession, withAnswers, type SetupSession } from './session'

const today = new Date(2026, 11, 24)
const start = (): SetupSession => newSession('Casa Teste', today)

describe('hasAnswers (does leaving lose something?)', () => {
  it('a new setup has none; an answer, or text that is not a number, counts; the file created ends it', () => {
    const s = start()
    expect(hasAnswers(s)).toBe(false)
    const named = withAnswers(s, { ...s.answers, people: [{ ...s.answers.people[0], name: 'Ana' }] })
    expect(hasAnswers(named)).toBe(true)
    expect(hasAnswers({ ...named, done: { previousBackups: 0 } })).toBe(false)
    expect(hasAnswers(withAnswers(s, { ...s.answers, people: [{ ...s.answers.people[0], netInvalid: true, netText: 'abc' }] }))).toBe(true)
    expect(hasAnswers(withAnswers(s, { ...s.answers, opening: 0 }))).toBe(true)
    expect(hasAnswers(withAnswers(s, { ...s.answers, openingInvalid: true, openingText: 'abc' }))).toBe(true)
  })

  it('the household\'s name that follows another folder is not an answer; a name the person wrote stays', () => {
    const moved = followFolder(start(), 'Outra')
    expect(moved.answers.household).toBe('Outra')
    expect(hasAnswers(moved)).toBe(false)
    const s = start()
    const written = withAnswers(s, { ...s.answers, household: 'Nossa', householdEdited: true })
    expect(followFolder(written, 'Outra').answers.household).toBe('Nossa')
  })
})

describe('withAnswers: when an error the engine found goes', () => {
  const withErrors = (): SetupSession => {
    const s = start()
    const person = s.answers.people[0].id, cat = s.answers.groups[0].categories[0].id
    return { ...s, engineErrors: {
      [`person:${person}`]: { step: 1, message: 'casa' }, [`net:${person}`]: { step: 4, message: 'vencimento' },
      groups: { step: 3, message: 'grupos' }, [`cat:${cat}`]: { step: 3, message: 'categoria' }, 'balance:a1': { step: 5, message: 'conta' },
    } }
  }
  const messages = (s: SetupSession) => Object.values(s.engineErrors).map((e) => e.message)

  it('its own field changes: only that one', () => {
    const s = withErrors()
    const key = `person:${s.answers.people[0].id}`
    expect(messages(withAnswers(s, { ...s.answers, people: [{ ...s.answers.people[0], name: 'Ana' }] }, key))).toEqual(['vencimento', 'grupos', 'categoria', 'conta'])
  })

  it('its list grows or shrinks: every error of that list, which nothing else would clear', () => {
    const s = withErrors()
    expect(messages(withAnswers(s, { ...s.answers, people: [...s.answers.people, newPerson()] }))).toEqual(['grupos', 'categoria', 'conta'])
    expect(messages(withAnswers(s, { ...s.answers, accounts: [newAccount()] }))).toEqual(['casa', 'vencimento', 'grupos', 'categoria'])
    const [g, ...rest] = s.answers.groups
    expect(messages(withAnswers(s, { ...s.answers, groups: [{ ...g, categories: g.categories.slice(1) }, ...rest] }))).toEqual(['casa', 'vencimento', 'conta'])
  })

  it('a move changes nothing in the list: the errors stay', () => {
    const s = withErrors()
    expect(messages(withAnswers(s, { ...s.answers, groups: [...s.answers.groups].reverse() }))).toHaveLength(5)
  })
})
