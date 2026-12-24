import { describe, expect, it } from 'vitest'
import { EngineError } from '../transport'
import { initialAnswers, toBody, type Answers } from './model'
import { engineFieldError, fieldLabel, GENERIC } from './engineErrors'

const answers = (): Answers => {
  const a = initialAnswers('Casa Teste', new Date(2026, 0, 1))
  a.people[0].name = 'Ana'
  a.accounts = [{ id: 'a1', name: 'Poupança', type: 'Conta poupança', balance: 5, balanceInvalid: false }]
  return a
}
const refusal = (params: Record<string, unknown>, detail = 'texto técnico') =>
  new EngineError('validation', detail, { status: 400, params })

describe('engineFieldError: the engine says the field and the rule, the app says the text (§4.7, P3)', () => {
  const a = answers()
  const { index } = toBody(a)
  const at = (params: Record<string, unknown>) => engineFieldError(refusal(params), index, a, 2026)

  it('maps dot paths to the step and the field', () => {
    expect(at({ field: 'household', rule: 'required' })).toEqual({ step: 1, key: 'household', message: 'Escreve o nome da casa.' })
    expect(at({ field: 'people.0.net', rule: 'negative' })).toEqual({ step: 4, key: `net:${a.people[0].id}`, message: 'O vencimento não pode ser negativo.' })
    expect(at({ field: 'groups.1.categories.2', rule: 'too_long', max: 60 })).toEqual({ step: 3, key: `cat:${a.groups[1].categories[2].id}`, message: 'Usa até 60 caracteres.' })
    expect(at({ field: 'groups.0', rule: 'leading_char', char: '+' })).toEqual({ step: 3, key: `group:${a.groups[0].id}`, message: 'O nome não pode começar por «+».' })
    expect(at({ field: 'accounts.0.balance', rule: 'not_number' })).toMatchObject({ step: 5, key: 'balance:a1', message: 'Escreve um número, por exemplo 12,50.' })
    expect(at({ field: 'accounts.0.type', rule: 'invalid' })).toMatchObject({ step: 5, key: 'type:a1' })
    expect(at({ field: 'opening_available', rule: 'not_number' })).toEqual({ step: 5, key: 'opening', message: 'Escreve um número, por exemplo 12,50.' })
  })

  it('never shows the engine\'s detail', () => {
    const e = engineFieldError(refusal({ field: 'groups.0', rule: 'reserved' }, 'segredo do motor'), index, a, 2026)!
    expect(e.message).toBe(`A app já usa «${a.groups[0].name}» para outra coisa. Escolhe outro nome.`)
    expect(e.message).not.toContain('segredo')
  })

  it('too_many says which list; out_of_range gives the range', () => {
    expect(at({ field: 'people', rule: 'too_many', max: 6 })?.message).toBe('Podes ter até 6 pessoas.')
    expect(at({ field: 'groups', rule: 'too_many', items: 'groups' })?.message).toBe('Podes ter até 30 grupos.')
    expect(at({ field: 'groups', rule: 'too_many', items: 'categories' })?.message).toBe('Podes ter até 200 categorias.')
    expect(at({ field: 'start_year', rule: 'out_of_range', min: 2000, max: 2027 })).toEqual({ step: 2, key: 'start', message: 'Escolhe um ano entre 2000 e 2027.' })
    expect(at({ field: 'start_month', rule: 'out_of_range' })?.message).toBe('Escolhe um mês de janeiro a dezembro.')
  })

  it('duplicates: the browser\'s text when it sees the same problem, else the rule\'s', () => {
    const b = answers()
    b.people.push({ id: 'p9', name: 'ana', net: null, netInvalid: false })
    const { index: i2 } = toBody(b)
    expect(engineFieldError(refusal({ field: 'people.1', rule: 'duplicate' }), i2, b, 2026)?.message).toBe('Já há uma pessoa com este nome.')
    b.groups[1].categories[0].name = b.groups[0].categories[0].name
    expect(engineFieldError(refusal({ field: 'groups.1.categories.0', rule: 'duplicate' }), i2, b, 2026)?.message)
      .toBe(`Já existe «${b.groups[0].categories[0].name}» no grupo «${b.groups[0].name}».`)
  })

  it('an unknown rule on a known field is the generic text; an unknown field or no params is null', () => {
    expect(at({ field: 'household', rule: 'whatever' })).toEqual({ step: 1, key: 'household', message: GENERIC })
    expect(at({ field: 'nowhere.3', rule: 'required' })).toBeNull()
    expect(at({ field: 'people.7', rule: 'required' })).toBeNull()
    expect(engineFieldError(new EngineError('validation', 'x'), index, a, 2026)).toBeNull()
  })
})

describe('fieldLabel', () => {
  it('names each field as the summary does', () => {
    const a = answers()
    a.people[0].name = ''
    expect(fieldLabel(a, 'household')).toBe('Nome da casa')
    expect(fieldLabel(a, `person:${a.people[0].id}`)).toBe('Pessoa sem nome')
    expect(fieldLabel(a, `net:${a.people[0].id}`)).toBe('Vencimento de pessoa 1')
    expect(fieldLabel(a, `cat:${a.groups[0].categories[0].id}`)).toBe(a.groups[0].categories[0].name)
    expect(fieldLabel(a, 'balance:a1')).toBe('Saldo de Poupança')
    expect(fieldLabel(a, 'start')).toBe('Primeiro mês')
    expect(fieldLabel(a, 'opening')).toBe('Saldo da conta principal')
  })
})
