import { MONTH_SHORT, type AccountEntry, type EntryBody, type MoveEnd } from './api'

/** The movements between accounts and the income of Contas (#334), as the list and the form use them. Pure. */

export const MAIN_END: MoveEnd = { kind: 'main', name: null }
export const OUTSIDE: MoveEnd = { kind: 'outside', name: null }
export const accountEnd = (name: string): MoveEnd => ({ kind: 'account', name })

/** The value of an end in a <select>: an account's name can be anything, so it is never mixed up with the other two. */
export const endKey = (end: MoveEnd | null): string => (end?.kind === 'account' ? `account:${end.name}` : end?.kind ?? '')
export function endOf(key: string): MoveEnd | null {
  if (key.startsWith('account:')) return accountEnd(key.slice('account:'.length))
  return key === 'main' ? MAIN_END : key === 'outside' ? OUTSIDE : null
}

export const endName = (end: MoveEnd): string => (end.kind === 'main' ? 'Conta principal' : end.kind === 'outside' ? 'Fora das contas' : end.name ?? '')

/** What the engine compares before changing an entry (#106). */
export const shownOf = ({ type, year, month, amount, source, target, note, income }: AccountEntry): EntryBody => ({ type, year, month, amount, source, target, note, income })

export const entryKey = (e: AccountEntry) => `${e.row}|${e.type}`

/** «2026-12-03» → [2026, 12], whatever the time zone. */
export const yearMonth = (today: string): [number, number] => {
  const [y, m] = today.split('-').map(Number)
  return [y, m]
}
export const isFuture = (today: string, year: number, month: number) => {
  const [y, m] = yearMonth(today)
  return year > y || (year === y && month > m)
}

export type EntryFilter = { month: number | null; account: string | null }
export type EntryMonth = { month: number; future: boolean; items: AccountEntry[] }

/** The year's entries by month: this month (or December) first and back to January, then the months still to come. */
export function entryMonths(entries: AccountEntry[], year: number, filter: EntryFilter, today: string): EntryMonth[] {
  const has = (e: AccountEntry, name: string) => [e.source, e.target].some((end) => end?.kind === 'account' && end.name === name)
  const items = entries.filter((e) => e.year === year && (filter.month == null || e.month === filter.month) && (filter.account == null || has(e, filter.account)))
  const months = [...new Set(items.map((e) => e.month))].map((month) => ({ month, future: isFuture(today, year, month), items: items.filter((e) => e.month === month) }))
  return [...months.filter((m) => !m.future).sort((a, b) => b.month - a.month), ...months.filter((m) => m.future).sort((a, b) => a.month - b.month)]
}

/** What the movement does to the balances, before saving it. `null` until both ends are chosen. */
export function effectOf(source: MoveEnd | null, target: MoveEnd | null, income: boolean): string | null {
  if (!source || !target) return null
  const [from, to] = [endName(source), endName(target)]
  if (source.kind === 'main') return `O Disponível desce e «${to}» sobe.`
  if (source.kind === 'outside') return `«${to}» sobe com dinheiro que veio de fora. O Disponível não muda e não conta como receita.`
  if (target.kind === 'outside') return `Gastaste ou levantaste este dinheiro diretamente. «${from}» desce e o Disponível não muda.`
  if (target.kind === 'account') return `«${from}» desce e «${to}» sobe. O Disponível não muda.`
  return income ? `«${from}» desce. O Disponível não volta a subir, porque o dinheiro já está nas receitas.` : `«${from}» desce e o Disponível sobe.`
}

/** «em dez 2026», «de out a dez 2026» */
export const monthsText = (first: number, last: number, year: number) =>
  (last > first ? `de ${MONTH_SHORT[first - 1]} a ${MONTH_SHORT[last - 1]} ${year}` : `em ${MONTH_SHORT[first - 1]} ${year}`)
