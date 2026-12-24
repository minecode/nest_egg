/** Year and month of the backend's "today" ('YYYY-MM-DD'), read as a calendar date: `new Date(iso)`
 *  parses it as UTC midnight, which is the previous day (and year, on 1 January) west of Greenwich. */
export function ymOf(todayIso: string): { year: number; month: number } {
  const m = /^(\d{4})-(\d{2})/.exec(todayIso)
  if (m) return { year: Number(m[1]), month: Number(m[2]) }
  const d = new Date(todayIso)
  return { year: d.getFullYear(), month: d.getMonth() + 1 }
}

/** The current year when the file has no tab for it yet (e.g. in January, before it is prepared). */
export function missingCurrentYear(todayIso: string, years: number[]): number | null {
  const { year } = ymOf(todayIso)
  return years.includes(year) ? null : year
}

/** Year shown when the user has not picked one: the current year, or the nearest one the app shows (the
 *  first, for a file that starts after this year; the last, for one that ends before it). Only for viewing: pages say so (missingCurrentYear) and writes never
 *  default to it (see defaultEntryPeriod). */
export function defaultViewYear(todayIso: string, years: number[]): number | null {
  if (!years.length) return null
  const { year } = ymOf(todayIso)
  if (years.includes(year)) return year
  return year < years[0] ? years[0] : years[years.length - 1]
}

export type EntryPeriod = { year: number; month: number; yearExists: boolean }

/** Where a new entry goes unless the user chooses otherwise: the current month of the current year,
 *  even when that year has no tab yet (then `yearExists` is false and the form must not write).
 *  Never silently another year (P0-12). `initial` is an explicit choice, e.g. editing a payslip
 *  of the year on screen. */
export function defaultEntryPeriod(todayIso: string, years: number[], initial: { year?: number; month?: number } = {}): EntryPeriod {
  const today = ymOf(todayIso)
  const year = initial.year ?? today.year
  const month = initial.month ?? (year === today.year ? today.month : 1)
  return { year, month, yearExists: years.includes(year) }
}

/** The years to offer in an entry form: the file's years plus `year` when it is missing from them. */
export function entryYearOptions(years: number[], year: number): number[] {
  return years.includes(year) ? years : [...years, year].sort((a, b) => a - b)
}
