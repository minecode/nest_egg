import { describe, expect, it } from 'vitest'
import { initialAnswers, newAccount, newPerson, type Answers, type Group } from './model'
import { DUP_ACCOUNT, DUP_PERSON, EMPTY_GROUP, INVISIBLE, NEGATIVE_NET, NO_GROUPS, NUMBER_FORMAT, PARENTHESES, validateAll, validateStep } from './validate'

const today = new Date(2026, 11, 31)
const answers = (patch: Partial<Answers> = {}): Answers => {
  const a = initialAnswers('Casa Teste', today)
  a.people[0].name = 'Ana'
  return { ...a, ...patch }
}
const group = (name: string, ...cats: string[]): Group => ({ id: `g-${name}`, name, categories: cats.map((c, i) => ({ id: `c-${name}-${i}`, name: c })) })

describe('validateStep 1: the household and the people (§6)', () => {
  it('accepts the defaults with one named person', () => {
    expect(validateAll(answers())).toEqual([])
  })

  it('names, in the order of the fields', () => {
    const a = answers({ household: '  ', people: [{ ...newPerson(), id: 'p1', name: '' }, { ...newPerson(), id: 'p2', name: '=Bruno' }] })
    expect(validateStep(1, a).map((e) => [e.key, e.label, e.message])).toEqual([
      ['household', 'Nome da casa', 'Escreve o nome da casa.'],
      ['person:p1', 'Pessoa sem nome', 'Escreve o nome da pessoa.'],
      ['person:p2', '=Bruno', 'O nome não pode começar por «=».'],
    ])
  })

  it('too long counts code points; invisible characters; parentheses', () => {
    const long = 'a'.repeat(61)
    const a = answers({ household: long, people: [{ ...newPerson(), id: 'p1', name: 'Ana\u0007' }, { ...newPerson(), id: 'p2', name: 'Bruno (filho)' }] })
    expect(validateStep(1, a).map((e) => e.message)).toEqual(['Usa até 60 caracteres. Tens 61.', INVISIBLE, PARENTHESES])
  })

  it('a duplicate person ignores case, accents and spaces, and marks the later one', () => {
    const a = answers({ people: [{ ...newPerson(), id: 'p1', name: 'João' }, { ...newPerson(), id: 'p2', name: '  joao ' }] })
    expect(validateStep(1, a)).toEqual([{ key: 'person:p2', step: 1, label: 'joao', message: DUP_PERSON }])
  })
})

describe('validateStep 3: groups and categories', () => {
  it('no groups', () => {
    expect(validateStep(3, answers({ groups: [] }))).toEqual([{ key: 'groups', step: 3, label: 'Despesas', message: NO_GROUPS }])
  })

  it('an empty group, a duplicate in another group, a category named like a group, a reserved name', () => {
    const a = answers({ groups: [group('Casa', 'Seguros', 'Total'), group('Outras', 'seguros', 'CASA'), group('Vazio')] })
    expect(validateStep(3, a).map((e) => [e.key, e.message])).toEqual([
      ['cat:c-Casa-1', 'A app já usa «Total» para outra coisa. Escolhe outro nome.'],
      ['cat:c-Outras-0', 'Já existe «Seguros» no grupo «Casa».'],
      ['cat:c-Outras-1', 'Já existe «Casa» como nome de grupo.'],
      ['group:g-Vazio', EMPTY_GROUP],
    ])
  })

  it('the reserved prefix «Despesas temporárias…»', () => {
    const a = answers({ groups: [group('Casa', 'Despesas Temporárias 2027')] })
    expect(validateStep(3, a)[0].message).toBe('A app já usa «Despesas Temporárias 2027» para outra coisa. Escolhe outro nome.')
  })

  it('an unnamed group with no categories says only that the name is missing', () => {
    const a = answers({ groups: [group('Casa', 'Renda'), { id: 'g0', name: '', categories: [] }] })
    expect(validateStep(3, a)).toEqual([{ key: 'group:g0', step: 3, label: 'Grupo sem nome', message: 'Escreve o nome do grupo.' }])
  })
})

describe('validateStep 4 and 5: amounts and accounts', () => {
  it('a salary that is not a number is the field\'s own message; a negative one is ours', () => {
    const a = answers({ people: [{ ...newPerson(), id: 'p1', name: 'Ana', netInvalid: true }, { ...newPerson(), id: 'p2', name: '', net: -1 }] })
    expect(validateStep(4, a)).toEqual([
      { key: 'net:p1', step: 4, label: 'Vencimento de Ana', message: NUMBER_FORMAT, own: true },
      { key: 'net:p2', step: 4, label: 'Vencimento de pessoa 2', message: NEGATIVE_NET },
    ])
  })

  it('a row with neither name nor balance is ignored; a balance without a name is not', () => {
    const a = answers({ accounts: [
      { ...newAccount(), id: 'a1' },
      { ...newAccount(), id: 'a2', balance: 10 },
      { ...newAccount(), id: 'a3', name: 'Poupança' },
      { ...newAccount(), id: 'a4', name: 'poupanca', balanceInvalid: true },
    ] })
    expect(validateStep(5, a).map((e) => [e.key, e.message, e.own ?? false])).toEqual([
      ['account:a2', 'Escreve o nome da conta.', false],
      ['account:a4', DUP_ACCOUNT, false],
      ['balance:a4', NUMBER_FORMAT, true],
    ])
  })

  it('the main account\'s balance: optional, may be negative, first in the step when it is not a number', () => {
    expect(validateStep(5, answers({ opening: null }))).toEqual([])
    expect(validateStep(5, answers({ opening: -80 }))).toEqual([])
    const a = answers({ openingInvalid: true, openingText: 'abc', accounts: [{ ...newAccount(), id: 'a1', balance: 10 }] })
    expect(validateStep(5, a)).toEqual([
      { key: 'opening', step: 5, label: 'Saldo da conta principal', message: NUMBER_FORMAT, own: true },
      { key: 'account:a1', step: 5, label: 'Conta sem nome', message: 'Escreve o nome da conta.' },
    ])
  })

  it('step 2 and step 6 have no fields of their own', () => {
    expect(validateStep(2, answers())).toEqual([])
    expect(validateStep(6, answers())).toEqual([])
  })
})
