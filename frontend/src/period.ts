/** Year and month of the backend's "today" ('YYYY-MM-DD'), read as a calendar date: `new Date(iso)`
 *  parses it as UTC midnight, which is the previous day (and year, on 1 January) west of Greenwich. */
export function ymOf(todayIso: string): { year: number; month: number } {
  const m = /^(\d{4})-(\d{2})/.exec(todayIso)
  if (m) return { year: Number(m[1]), month: Number(m[2]) }
  const d = new Date(todayIso)
  return { year: d.getFullYear(), month: d.getMonth() + 1 }
}

/** The current year when the app has no data for it. The app shows every year after the file's first one and the
 *  engine creates them on their first write (P0-2, ADR-0010), so in practice the file starts after today (the start
 *  wizard accepts a first month up to the end of next year); a gap between two years only comes from a file edited by hand. */
export function missingCurrentYear(todayIso: string, years: number[]): number | null {
  const { year } = ymOf(todayIso)
  return years.includes(year) ? null : year
}

/** Year shown when the user has not picked one: the current year, or the nearest one the app shows (the
 *  first, for a file that starts after this year; the last, for one that ends before it). Only for viewing: pages
 *  say so (missingCurrentYear) and writes never default to it (see defaultEntryPeriod). */
export function defaultViewYear(todayIso: string, years: number[]): number | null {
  if (!years.length) return null
  const { year } = ymOf(todayIso)
  if (years.includes(year)) return year
  return year < years[0] ? years[0] : years[years.length - 1]
}

/** Why the app has no data of `year`, for the screen: when the data starts, or that the file does not have the year. */
export function noYearText(year: number, years: number[]): string {
  return years.length && year < years[0] ? `Os teus dados começam em ${years[0]}.` : `O ficheiro não tem o ano ${year}.`
}

export type EntryPeriod = { year: number; month: number; yearExists: boolean }

/** Where a new entry goes unless the user chooses otherwise: the current month of the current year,
 *  even when the app has no data of that year (then `yearExists` is false and the form must not write).
 *  Never silently another year (P0-12). `initial` is an explicit choice, e.g. editing a payslip
 *  of the year on screen. */
export function defaultEntryPeriod(todayIso: string, years: number[], initial: { year?: number; month?: number } = {}): EntryPeriod {
  const today = ymOf(todayIso)
  const year = initial.year ?? today.year
  const month = initial.month ?? (year === today.year ? today.month : 1)
  return { year, month, yearExists: years.includes(year) }
}

/** The year of a new entry while the person has not chosen one: today's year, except from January to March for October,
 *  November and December, which are the ones that just went by (#120). In January «dezembro» went to December of the new
 *  year, eleven months ahead, without a word. The form says it (lastYearText) and the year can be changed. */
export function entryYear(todayIso: string, years: number[], month: number): number {
  const today = ymOf(todayIso)
  return today.month <= 3 && month >= 10 && years.includes(today.year - 1) ? today.year - 1 : today.year
}

/** «Fica em dezembro de 2026. Se queres dezembro de 2027, muda o ano.» (`month` by name, `year` where it goes) */
export const lastYearText = (month: string, year: number) => `Fica em ${month} de ${year}. Se queres ${month} de ${year + 1}, muda o ano.`

/** The years to offer in an entry form: the file's years plus `year` when it is missing from them. */
export function entryYearOptions(years: number[], year: number): number[] {
  return years.includes(year) ? years : [...years, year].sort((a, b) => a - b)
}
