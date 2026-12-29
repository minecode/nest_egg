import { describe, expect, it } from 'vitest'
import { defaultEntryPeriod, defaultViewYear, entryYear, entryYearOptions, lastYearText, missingCurrentYear, noYearText, ymOf } from './period'

describe('defaultEntryPeriod (P0-12)', () => {
  it('in January with the new year tab: January of the new year', () => {
    expect(defaultEntryPeriod('2027-01-10', [2025, 2026, 2027])).toEqual({ year: 2027, month: 1, yearExists: true })
  })

  it('in January without the new year tab: still January of the new year, flagged as missing', () => {
    // before the fix this became January 2026: a 2027 expense written into 2026
    expect(defaultEntryPeriod('2027-01-10', [2025, 2026])).toEqual({ year: 2027, month: 1, yearExists: false })
  })

  it('uses the current month of the current year', () => {
    expect(defaultEntryPeriod('2026-12-15', [2025, 2026])).toEqual({ year: 2026, month: 12, yearExists: true })
  })

  it('keeps an explicit choice (editing a payslip of the year on screen)', () => {
    expect(defaultEntryPeriod('2027-01-10', [2025, 2026], { year: 2025, month: 7 })).toEqual({ year: 2025, month: 7, yearExists: true })
    expect(defaultEntryPeriod('2026-06-01', [2025, 2026], { year: 2025 })).toEqual({ year: 2025, month: 1, yearExists: true })
    expect(defaultEntryPeriod('2026-06-01', [2025, 2026], { month: 3 })).toEqual({ year: 2026, month: 3, yearExists: true })
  })
})

describe('ymOf', () => {
  it('reads the ISO date as a calendar date, whatever the time zone', () => {
    expect(ymOf('2027-01-01')).toEqual({ year: 2027, month: 1 })
    expect(ymOf('2026-12-31')).toEqual({ year: 2026, month: 12 })
  })
})

describe('viewing', () => {
  it('shows the current year, or the last one when the current year has no tab', () => {
    expect(defaultViewYear('2026-12-15', [2025, 2026])).toBe(2026)
    expect(defaultViewYear('2027-01-10', [2025, 2026])).toBe(2026)
    expect(defaultViewYear('2027-01-10', [])).toBeNull()
    // a file that starts after this year (a new one, P0-1): its first year, not the end of the horizon
    expect(defaultViewYear('2026-12-24', [2027, 2028, 2029])).toBe(2027)
  })

  it('reports the missing current year', () => {
    expect(missingCurrentYear('2027-01-10', [2025, 2026])).toBe(2027)
    expect(missingCurrentYear('2026-12-15', [2025, 2026])).toBeNull()
  })

  it('says when the data starts, or that the file does not have the year (#195)', () => {
    expect(noYearText(2026, [2027, 2028, 2029])).toBe('Os teus dados começam em 2027.')
    expect(noYearText(2026, [2025, 2027])).toBe('O ficheiro não tem o ano 2026.')  // a gap: only a file edited by hand
    expect(noYearText(2026, [])).toBe('O ficheiro não tem o ano 2026.')
  })

  it('offers the missing year in the entry form, in order', () => {
    expect(entryYearOptions([2025, 2026], 2027)).toEqual([2025, 2026, 2027])
    expect(entryYearOptions([2025, 2026], 2026)).toEqual([2025, 2026])
  })
})

describe('entryYear: the months that just went by, at the start of a year (#120)', () => {
  const years = [2026, 2027, 2028]
  const of = (today: string, ys = years) => Array.from({ length: 12 }, (_, i) => entryYear(today, ys, i + 1))
  const all = (y: number) => Array.from({ length: 12 }, () => y)

  it('from 1 January to 31 March, October to December are last year\'s', () => {
    for (const today of ['2027-01-01', '2027-02-14', '2027-03-31']) {
      expect(of(today)).toEqual([2027, 2027, 2027, 2027, 2027, 2027, 2027, 2027, 2027, 2026, 2026, 2026])
    }
  })
  it('the rest of the year, every month is this year\'s', () => {
    for (const today of ['2027-04-01', '2027-09-30', '2027-12-31']) expect(of(today)).toEqual(all(2027))
  })
  it('without last year in the app, every month is this year\'s', () => {
    expect(of('2027-01-10', [2027, 2028])).toEqual(all(2027))
  })
  it('says where it goes and how to get the other year', () => {
    expect(lastYearText('dezembro', 2026)).toBe('Fica em dezembro de 2026. Se queres dezembro de 2027, muda o ano.')
  })
})
