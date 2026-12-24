import { describe, expect, it } from 'vitest'
import rules from './engineRules.json'
import { hasInvisible, isReserved, nameProblem, normalize, tidy } from './rules'

describe('normalize: the engine\'s parsing.normalize', () => {
  it.each(rules.normalizeCases)('%j → %j (the engine\'s own cases)', (input, expected) => {
    expect(normalize(input)).toBe(expected)
  })

  it('folds what Python folds and keeps what it keeps', () => {
    expect(normalize('Ｃａｓａ')).toBe('casa')  // full-width (NFKD)
    expect(normalize('a\u00a0\u2003b')).toBe('a b')  // non-breaking and em spaces are whitespace in Python
    expect(normalize('a\u001cb')).toBe('a b')  // U+001C is whitespace for str.split() and re \s
    expect(normalize('\ufeffa')).toBe('\ufeffa')  // U+FEFF is not (JS \s would take it)
  })
})

describe('tidy and the name rules (blank_workbook._name)', () => {
  it('takes out spaces before, after and repeated', () => {
    expect(tidy('  Água,   luz\te gás ')).toBe('Água, luz e gás')
  })
  it('in the engine\'s order: invisible, empty, too long, first character', () => {
    expect(nameProblem('a\u0007b')).toEqual({ rule: 'invalid_chars' })
    expect(nameProblem('\ud800x')).toEqual({ rule: 'invalid_chars' })  // a lone surrogate cannot be UTF-8
    expect(hasInvisible('😀')).toBe(false)  // a pair is fine
    expect(nameProblem('   ')).toEqual({ rule: 'required' })
    expect(nameProblem('x'.repeat(61))).toEqual({ rule: 'too_long', length: 61 })
    expect(nameProblem('😀'.repeat(60))).toBeNull()  // code points, not UTF-16 units
    expect(nameProblem(' -Renda')).toEqual({ rule: 'leading_char', char: '-' })
    expect(nameProblem('Renda')).toBeNull()
  })
  it('reserved names, also with the prefix and in another case or accents', () => {
    expect(isReserved('TOTAL')).toBe(true)
    expect(isReserved('Despesas Temporárias de verão')).toBe(true)
    expect(isReserved('Vencimento líquido')).toBe(true)
    expect(isReserved('Totais')).toBe(false)
  })
})
