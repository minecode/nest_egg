import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { api, type ExpensesDetail, type IncomeDetail, type IncomeHistory } from './api'
import { ymOf } from './period'
import { qk } from './queryKeys'

/** Where an incomplete entry is fixed: the place a row of the «Por completar» panel leads to (the page
 *  then highlights what is missing). */
export type AlertTarget = 'despesas_sem_nota' | 'despesas_sem_categoria' | 'receitas_sem_categoria' | 'receitas_sem_descricao' | 'extras_sem_nota'

/** Where each kind of entry is completed (the page highlights what is missing). */
export const TARGET_ROUTE: Record<AlertTarget, ['despesas' | 'receitas', string]> = {
  despesas_sem_nota: ['despesas', 'tabela'],
  despesas_sem_categoria: ['despesas', 'tabela'],
  extras_sem_nota: ['receitas', 'vencimentos'],
  receitas_sem_categoria: ['receitas', 'outras'],
  receitas_sem_descricao: ['receitas', 'outras'],
}

/** What has no category yet: an income's missing category, and the extraordinary category where a statement's expenses
 *  added with no category wait (#327; engine: statement.UNCATEGORISED). */
export const UNCAT = 'Sem categoria'
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase()  // as the engine compares names
export const isUncategorised = (r: { section: string; category: string }) => r.section === 'temporaria' && fold(r.category) === fold(UNCAT)

/** The counter's name (painel.md decision 30): one constant, as in the mock-up. */
export const INCOMPLETE_LABEL = 'Por completar'

export type IncompleteEntry = {
  key: string
  kind: 'despesa' | 'receita'
  month: number
  /** what the row says the entry is (category, person, or the description it has) */
  label: string
  /** what is missing, in words («sem descrição», «sem categoria», «sem descrição nem categoria») */
  missing: string
  amount: number
  target: AlertTarget
}

export type Incomplete = { year: number; expenses: IncompleteEntry[]; incomes: IncompleteEntry[] }

/** Expenses and incomes of `year` with no description or no category, in the months up to today only
 *  (later ones are projections). Expenses: an item with an amount and no note or no category. Incomes: other incomes
 *  with no category or no description (counted once), and the extra amounts of a payslip with no note.
 *  Same rules as the «Por nomear» banner it replaces (#193). */
export function collectIncomplete(year: number, today: string, exp: ExpensesDetail | undefined,
  hist: IncomeHistory | undefined, inc: IncomeDetail | undefined): Incomplete {
  // the engine's today as a calendar date (new Date('YYYY-MM-DD') is UTC midnight: the day before, west of Greenwich)
  const t = ymOf(today)
  const past = (m: number) => year < t.year || (year === t.year && m <= t.month)
  const expenses: IncompleteEntry[] = []
  for (const r of exp?.rows ?? []) {
    for (const [m, c] of Object.entries(r.months)) {
      if (!c?.items || !past(Number(m))) continue
      c.items.forEach((i, n) => {
        const uncat = isUncategorised(r)
        if ((!i.note || uncat) && i.amount) {
          expenses.push({ key: `d:${r.section}:${r.category}:${m}:${n}`, kind: 'despesa', month: Number(m),
            label: uncat ? i.note || 'Despesa' : r.category,
            missing: !uncat ? 'sem descrição' : i.note ? 'sem categoria' : 'sem descrição nem categoria',
            amount: i.amount, target: uncat ? 'despesas_sem_categoria' : 'despesas_sem_nota' })
        }
      })
    }
  }
  const incomes: IncompleteEntry[] = []
  for (const i of hist?.items ?? []) {
    if (i.year !== year || !past(i.month) || (i.category && i.description)) continue
    incomes.push({
      key: `o:${i.month}:${i.index}`, kind: 'receita', month: i.month,
      label: i.description || i.category || 'Outra receita',
      missing: !i.category && !i.description ? 'sem descrição nem categoria' : !i.category ? 'sem categoria' : 'sem descrição',
      amount: i.amount, target: i.category ? 'receitas_sem_descricao' : 'receitas_sem_categoria',
    })
  }
  for (const s of inc?.payslips ?? []) {
    if (!past(s.month)) continue
    s.extra_items.forEach((x, n) => {
      if (!x.note) {
        incomes.push({ key: `e:${s.person}:${s.month}:${n}`, kind: 'receita', month: s.month, label: `Vencimento de ${s.person}`,
          missing: 'outro valor do recibo sem descrição', amount: x.amount, target: 'extras_sem_nota' })
      }
    })
  }
  const byMonth = (a: IncompleteEntry, b: IncompleteEntry) => a.month - b.month
  return { year, expenses: expenses.sort(byMonth), incomes: incomes.sort(byMonth) }
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** «30 despesas e 7 receitas por completar em 2026», without the side that is 0 (Intl.ListFormat,
 *  plural without «(s)»; painel.md §3.7). Empty when there is nothing to complete. */
export function incompleteText(expenses: number, incomes: number, year: number): string {
  const parts = [expenses ? count(expenses, 'despesa', 'despesas') : '', incomes ? count(incomes, 'receita', 'receitas') : ''].filter(Boolean)
  if (!parts.length) return ''
  return `${new Intl.ListFormat('pt-PT', { type: 'conjunction' }).format(parts)} ${INCOMPLETE_LABEL.toLowerCase()} em ${year}`
}

/** The counter's accessible name: it starts with the visible text (WCAG 2.5.3). */
export const incompleteName = (expenses: number, incomes: number, year: number) =>
  `${INCOMPLETE_LABEL} · ${expenses + incomes}: ${incompleteText(expenses, incomes, year)}`

/** The entries to complete in the year on screen (or, on pages without a year, the last year chosen,
 *  else the default one: that is what `year` already is, useWorkspace). Null until the data is in. */
export function useIncomplete(ws: string | null, year: number | null, today: string | undefined): Incomplete | null {
  const on = !!ws && year != null && !!today
  // keepPreviousData: while another year (or folder) loads, the last answer stays, so the counter and an
  // open panel do not vanish and come back (the panel would remount and take the focus)
  const exp = useQuery({ queryKey: qk.expenses(ws, year), queryFn: () => api.expenses(ws!, year!), enabled: on, retry: false, placeholderData: keepPreviousData })
  const hist = useQuery({ queryKey: qk.incomeHistory(ws), queryFn: () => api.incomeHistory(ws!), enabled: on, placeholderData: keepPreviousData })
  const inc = useQuery({ queryKey: qk.income(ws, year), queryFn: () => api.income(ws!, year!), enabled: on, retry: false, placeholderData: keepPreviousData })
  // a year without its tab (expenses or income fail) counts as nothing to complete there
  const settled = (q: { data?: unknown; error: unknown }) => q.data !== undefined || !!q.error
  if (!on || !settled(exp) || !settled(hist) || !settled(inc)) return null
  // the year of the answers on screen (the previous one while the next loads)
  return collectIncomplete(exp.data?.year ?? year!, today!, exp.data, hist.data, inc.data)
}
