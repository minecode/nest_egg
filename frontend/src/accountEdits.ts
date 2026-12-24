import type { Accounts } from './api'

/** The typed movements of Contas › Movimentos, until «Guardar» (#284). Pure, for the page and its tests.
 *
 *  Each edit carries its own year, month and account: the year in the header can change while there is something to
 *  save, and everything typed is saved in one commit, each value in the month where it was typed. */
export type MoveField = 'reforco' | 'rendimento'
export type MoveEdit = { year: number; month: number; account: string; reforco?: string; rendimento?: string }
export type MoveEdits = Record<string, MoveEdit>
export type MoveItem = { year: number; month: number; account: string; reforco?: number; rendimento?: number }
export type MoveCell = { reforco: number; rendimento: number; liquidacao: number; saldo: number }

const FIELDS = ['reforco', 'rendimento'] as const

/** The account last: its name is the user's, with any character in it. */
export const moveKey = (year: number, month: number, account: string) => `${year}|${month}|${account}`

/** What each account has in each month, by `moveKey`. */
export function moveCells(acc: Pick<Accounts, 'balances'>): Record<string, MoveCell> {
  const out: Record<string, MoveCell> = {}
  for (const [account, points] of Object.entries(acc.balances)) for (const p of points) out[moveKey(p.year, p.month, account)] = p
  return out
}

/** A typed amount: «1 234,50», «-10», «−10». Empty, or only a sign, is 0. `null` when it is not a number. */
export function parseMove(text: string): number | null {
  const t = text.trim().replace(/^\u2212/, '-')
  if (!t || t === '-') return 0
  const n = Number(t.replace(/\s/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'))
  return Number.isFinite(n) ? n : null
}

/** The text of a field: what was typed, or the saved value («» when it is 0). */
export function moveText(edits: MoveEdits, cells: Record<string, MoveCell>, key: string, field: MoveField): string {
  const typed = edits[key]?.[field]
  if (typed !== undefined) return typed
  const saved = cells[key]?.[field] ?? 0
  return saved ? String(saved).replace('.', ',') : ''
}

export function setMove(edits: MoveEdits, at: { year: number; month: number; account: string }, field: MoveField, text: string): MoveEdits {
  const key = moveKey(at.year, at.month, at.account)
  return { ...edits, [key]: { ...at, ...edits[key], [field]: text } }
}

/** The same amount with the other sign: the iPhone's decimal keyboard has no minus key. */
export const flipSign = (text: string) => (/^\s*[-\u2212]/.test(text) ? text.replace(/^\s*[-\u2212]\s*/, '') : `-${text.trim()}`)

/** True when the field has something to save: a value that is not the saved one (typing it back undoes the change). */
export function isChanged(edits: MoveEdits, cells: Record<string, MoveCell>, key: string, field: MoveField): boolean {
  const typed = edits[key]?.[field]
  return typed !== undefined && parseMove(typed) !== (cells[key]?.[field] ?? 0)
}

/** What «Guardar» sends: only the changed fields, each with the year and the month where it was typed. `count` is the
 *  number of fields, `invalid` says that some are not a number, `years` are the years with something to save. */
export function moveChanges(edits: MoveEdits, cells: Record<string, MoveCell>) {
  const items: MoveItem[] = []
  let count = 0, invalid = false
  for (const [key, e] of Object.entries(edits)) {
    const item: MoveItem = { year: e.year, month: e.month, account: e.account }
    for (const f of FIELDS) {
      if (!isChanged(edits, cells, key, f)) continue
      count++
      const value = parseMove(e[f]!)
      if (value == null) invalid = true
      else item[f] = value
    }
    if (item.reforco !== undefined || item.rendimento !== undefined) items.push(item)
  }
  return { items, count, invalid, years: [...new Set(items.map((i) => i.year))].sort((a, b) => a - b) }
}

/** «3 alterações por guardar», with the years when they are not only the one on screen. */
export function changesText(count: number, years: number[], shown: number): string {
  if (!count) return ''
  const what = count === 1 ? '1 alteração por guardar' : `${count} alterações por guardar`
  return years.some((y) => y !== shown) ? `${what}, em ${years.length > 1 ? `${years.slice(0, -1).join(', ')} e ${years.at(-1)}` : years[0]}` : what
}
