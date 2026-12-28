import { describe, expect, it } from 'vitest'
import { fmt } from '../api'
import { flipSign, formatDecimal, onlySign, parseDecimal } from './number'

const value = (text: string, o?: Parameters<typeof parseDecimal>[1]) => {
  const r = parseDecimal(text, o)
  return r.ok ? r.value : `invalid:${r.reason}`
}

describe('parseDecimal (pt-PT)', () => {
  it.each([
    ['', null],
    ['   ', null],
    ['0', 0],
    ['12', 12],
    ['12,5', 12.5],
    ['1234,50', 1234.5],
    ['1 234,50', 1234.5],
    ['1 234,50', 1234.5],   // Intl's no-break space (what fmt.eur prints, pasted back)
    ['1 234,50', 1234.5],   // narrow no-break space
    ['1.234,50', 1234.5],
    ['1.234.567,89', 1234567.89],
    [',5', 0.5],
    ['12.5', 12.5],               // a lone dot with 1–2 decimals reads as a decimal point
    ['1.234', 1234],              // groups of 3 after the dot: thousands
    ['1.234.567', 1234567],
    ['-80', -80],
    ['−80,00', -80],              // U+2212
    ['+3', 3],
    ['1 234,50 €', 1234.5],
    ['-0', 0],
  ])('%j → %j', (text, expected) => {
    expect(value(text)).toBe(expected)
  })

  it.each([
    ['abc', 'format'],
    ['1,2,3', 'format'],
    ['12,', 12],            // a trailing comma is fine while typing
    ['1.23.4', 'format'],
    ['12.34.56', 'format'],
    ['1.2345', 'decimals'],
    ['1,234', 'decimals'],
    ['-', 'format'],
    ['1e3', 'format'],
  ])('%j is %j', (text, expected) => {
    expect(value(text)).toBe(typeof expected === 'number' ? expected : `invalid:${expected}`)
  })

  it('honours decimals and allowNegative', () => {
    expect(value('1,234', { decimals: 3 })).toBe(1.234)
    expect(value('2,5', { decimals: 0 })).toBe('invalid:decimals')
    expect(value('-5', { allowNegative: false })).toBe('invalid:negative')
    expect(value('5', { allowNegative: false })).toBe(5)
  })
})

describe('formatDecimal and fmt.eur', () => {
  it('groups thousands also with 4 digits (voz.md V2) and uses a comma decimal', () => {
    expect(formatDecimal(1234.5)).toBe('1 234,50')
    expect(formatDecimal(1234567.891, 2)).toBe('1 234 567,89')
    expect(formatDecimal(12, 0)).toBe('12')
  })

  // Regression (known deviation in frontend/CLAUDE.md): Intl pt-PT leaves 4-digit amounts ungrouped,
  // so 1234,50 € sat next to 12 345,67 € in the same column.
  it('fmt.eur groups 4-digit amounts', () => {
    expect(fmt.eur(1234.5)).toBe('1 234,50 €')
    expect(fmt.eur(-1234.5)).toBe('-1 234,50 €')
    expect(fmt.eur(999)).toBe('999,00 €')
  })

  it('NumberField text and fmt.eur agree on the number part', () => {
    for (const n of [0, 7.5, 1234.5, 79492.85, -1234567.8]) {
      expect(fmt.eur(n)).toBe(`${formatDecimal(n)} €`)
    }
  })

  it('what fmt.eur prints parses back to the same number', () => {
    for (const n of [0, 7.5, 1234.5, 79492.85, -1234567.8]) {
      expect(value(fmt.eur(n).replace(/ €$/, ''))).toBe(n)
    }
  })
})

describe('the sign button (#328)', () => {
  it('changes the sign of an amount, with either minus sign, and starts a negative one from nothing', () => {
    expect(['12,5', '-12,5', '\u221212,5', ' - 12,5', '', '-', '1 234,50'].map(flipSign)).toEqual(['-12,5', '12,5', '12,5', '12,5', '-', '', '-1 234,50'])
    expect(value(flipSign('1 234,50'))).toBe(-1234.5)
  })

  it('a sign alone is not a number yet', () => {
    expect(['-', '\u2212', ' + ', '-1', '', '--'].map(onlySign)).toEqual([true, true, true, false, false, false])
  })
})
