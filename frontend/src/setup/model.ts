/** The setup's answers (assistente.md): kept only in the page's memory, never in the browser's storage (they
 *  have names and amounts; §2, §11). Ids are local, for React keys, focus and the engine's error fields. */
import type { SetupBody } from '../engine/protocol'
import { ACCOUNT_TYPES, SUGGESTED_GROUPS, tidy } from './rules'

/** `netText`, `balanceText`, `openingText`: what was typed when it is not a number, so that it is there, with its message, when
 *  the person comes back to the step (the amount itself is null). */
export type Person = { id: string; name: string; net: number | null; netInvalid: boolean; netText?: string }
export type Category = { id: string; name: string }
export type Group = { id: string; name: string; categories: Category[] }
export type Account = { id: string; name: string; type: string; balance: number | null; balanceInvalid: boolean; balanceText?: string }

export type Answers = {
  household: string
  /** the person changed the household's name: it no longer follows the folder's */
  householdEdited: boolean
  people: Person[]
  year: number
  month: number
  groups: Group[]
  /** the main account's balance when the first month begins (it is not one of `accounts`): the Disponível opens at it */
  opening: number | null
  openingInvalid: boolean
  openingText?: string
  accounts: Account[]
}

export const STEPS = ['A casa', 'Primeiro mês', 'Despesas', 'Vencimentos', 'Contas', 'Rever'] as const
export type Step = 1 | 2 | 3 | 4 | 5 | 6
export const STEP_COUNT = STEPS.length
export const OPTIONAL_STEPS: readonly Step[] = [4, 5]

export const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']

let seq = 0
export const newId = (prefix: string): string => `${prefix}${++seq}`

/** By default, the month and year of today (the browser's clock). */
export const defaultStart = (today: Date) => ({ year: today.getFullYear(), month: today.getMonth() + 1 })

/** The years the engine accepts, newest first: today's year + 1 down to 2000. */
export const yearOptions = (today: Date, first: number): number[] => {
  const out: number[] = []
  for (let y = today.getFullYear() + 1; y >= first; y--) out.push(y)
  return out
}

export const suggestedGroups = (): Group[] =>
  SUGGESTED_GROUPS.map((g) => ({ id: newId('g'), name: g.name, categories: g.categories.map((c) => ({ id: newId('c'), name: c })) }))

export const newPerson = (): Person => ({ id: newId('p'), name: '', net: null, netInvalid: false })
export const DEFAULT_ACCOUNT_TYPE = 'Conta poupança'  // owner decision 2026-12-24 (Q2)
export const newAccount = (): Account => ({ id: newId('a'), name: '', type: DEFAULT_ACCOUNT_TYPE, balance: null, balanceInvalid: false })

/** The answers a new setup starts with. Folder mode: the household is the folder's name (limited mode: empty). */
export function initialAnswers(folderName: string | null, today: Date): Answers {
  return {
    household: folderName ?? '', householdEdited: false,
    people: [newPerson()],
    ...defaultStart(today),
    groups: suggestedGroups(),
    opening: null, openingInvalid: false,
    accounts: [],
  }
}

/** The same answers, ignoring ids (for «did anything change?»). */
export const answersKey = (a: Answers): string => JSON.stringify([
  a.household, a.people.map((p) => [p.name, p.net, p.netText]), a.year, a.month,
  a.groups.map((g) => [g.name, g.categories.map((c) => c.name)]), a.opening, a.openingText, a.accounts.map((x) => [x.name, x.type, x.balance, x.balanceText]),
])

/** Same groups and categories as the suggestion (names as they would be kept). */
export const isSuggested = (groups: Group[]): boolean =>
  JSON.stringify(groups.map((g) => [tidy(g.name), g.categories.map((c) => tidy(c.name))]))
  === JSON.stringify(SUGGESTED_GROUPS.map((g) => [g.name, [...g.categories]]))

/** An account row added and left with neither a name nor a balance is ignored (§4.5): not an error. */
export const ignoredAccount = (a: Account): boolean => !tidy(a.name) && a.balance == null && !a.balanceInvalid

/** Which local item each index of the body is, to find the field of an engine error (§12.3). */
export type SentIndex = { people: string[]; groups: string[]; categories: string[][]; accounts: string[] }

/** The engine's body (§12.8): people without a salary go with net null, balances left empty with 0, and the
 *  groups always explicit, so what was seen is what is created. */
export function toBody(a: Answers): { body: SetupBody; index: SentIndex } {
  const accounts = a.accounts.filter((x) => !ignoredAccount(x))
  return {
    body: {
      household: tidy(a.household),
      people: a.people.map((p) => ({ name: tidy(p.name), net: p.net })),
      start_year: a.year,
      start_month: a.month,
      groups: a.groups.map((g) => ({ name: tidy(g.name), categories: g.categories.map((c) => tidy(c.name)) })),
      opening_available: a.opening ?? 0,
      accounts: accounts.map((x) => ({ name: tidy(x.name), type: ACCOUNT_TYPES.includes(x.type) ? x.type : DEFAULT_ACCOUNT_TYPE, balance: x.balance ?? 0 })),
    },
    index: {
      people: a.people.map((p) => p.id),
      groups: a.groups.map((g) => g.id),
      categories: a.groups.map((g) => g.categories.map((c) => c.id)),
      accounts: accounts.map((x) => x.id),
    },
  }
}
