import { describe, expect, it } from 'vitest'
import { fmt } from './api'

const NBSP = ' '

// voz.md V2: money always grouped, also with 4 digits; the separator is Intl's no-break space.
describe('fmt', () => {
  it('eur groups thousands, also with 4 digits', () => {
    expect(fmt.eur(1234.5)).toBe(`1${NBSP}234,50${NBSP}€`)
    expect(fmt.eur(79492.85)).toBe(`79${NBSP}492,85${NBSP}€`)
    expect(fmt.eur(-42.3)).toBe(`-42,30${NBSP}€`)
  })

  it('regression: num groups like eur (Despesas mixed «8 766,65 €» with «2171,60»)', () => {
    expect(fmt.num(2171.6)).toBe(`2${NBSP}171,60`)
    expect(fmt.num(8766.65)).toBe(`8${NBSP}766,65`)
    expect(fmt.num(12)).toBe('12,00')
    expect(fmt.num(null)).toBe('—')
    // same digits and separator as eur, without the currency
    expect(fmt.eur(2171.6).startsWith(fmt.num(2171.6))).toBe(true)
  })
})
