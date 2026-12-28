/** The review of a bank statement (#327): what each movement is, what can be done with it and its texts. */
import { MONTH_SHORT, type StatementItem, type StatementResult, type StatementStatus, type StatementTx } from './api'
import { isUncategorised } from './incomplete'

export const plural = (n: number, one: string, many: string) => (n === 1 ? one : many)
export const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`
/** «3 mar 2026», read from the ISO text (never through Date, which shifts the day west of Greenwich) */
export const shortDate = (iso: string, withYear = true) => {
  const [y, m, d] = iso.slice(0, 10).split('-')
  return `${Number(d)} ${MONTH_SHORT[Number(m) - 1]}${withYear ? ` ${y}` : ''}`
}
const list = new Intl.ListFormat('pt-PT', { type: 'conjunction' })

export type Ym = { year: number; month: number }
/** What the user chose for a movement not recorded yet. `cat`: «secção|categoria» of an expense, the name of an
 *  income's category, '' = with no category (to categorise later). */
export type Choice = Ym & { on: boolean; cat: string; note: string }
export type Choices = Record<number, Choice>
/** The movements just recorded from this list, by id, with the month chosen for each. */
export type Placed = Record<number, Ym>

export const STATUS: Record<StatementStatus, { label: string; cls: string }> = {
  em_falta: { label: 'Por registar', cls: 'pending' },
  receita: { label: 'Por registar', cls: 'pending' },
  registada: { label: 'Já registado', cls: 'ok' },
  receita_registada: { label: 'Já registado', cls: 'ok' },
  sem_separador: { label: 'Ano sem categorias', cls: 'bad' },
  valor_diferente: { label: 'Valor diferente', cls: 'pending' },
  dividida: { label: 'Dividido em várias compras', cls: 'ok' },
  com_devolucao: { label: 'Com devolução', cls: 'ok' },
  devolucao: { label: 'Devolução', cls: 'ok' },
  devolucao_registada: { label: 'Devolução registada', cls: 'ok' },
}

/** Not recorded yet, and it can be: its row has the fields to record it. (A movement of 0,00 € has nothing to record.) */
export const isOpen = (t: StatementTx) => (t.status === 'em_falta' || t.status === 'receita') && t.amount !== 0

export const expenseKey = (section: string, category: string) => (isUncategorised({ section, category }) ? '' : `${section}|${category}`)
export function splitKey(key: string): { section: 'regular' | 'temporaria'; category: string } {
  const at = key.indexOf('|')
  return { section: key.slice(0, at) as 'regular' | 'temporaria', category: key.slice(at + 1) }
}

/** The category the engine suggests for a movement not recorded yet ('' = none). */
const suggestedCat = (t: StatementTx) => t.status === 'receita' ? t.income_suggestion ?? ''
  : t.suggestion ? expenseKey(t.suggestion.section, t.suggestion.category) : ''

/** The choices of a statement just read. When the same PDF is read again after a save, `old` has the ones to keep and
 *  `placed` what that save recorded: a movement put in a month too far for the engine to recognise it is still in the
 *  list, never selected, so the next save does not record it twice. */
export function initialChoices(res: StatementResult, old: Choices = {}, placed: Placed = {}): Choices {
  const out: Choices = {}
  for (const t of res.transactions) {
    if (!isOpen(t)) continue
    const c = old[t.id] ?? {
      cat: suggestedCat(t), year: t.year, month: t.month,
      ...(t.status === 'receita' ? { on: !!t.learned, note: t.note_suggestion ?? '' }
        : { on: !!t.suggestion && !t.hint, note: t.description.replace(/\s+/g, ' ').slice(0, 60) }),
    }
    out[t.id] = placed[t.id] ? { ...c, on: false } : c
  }
  return out
}

/** The months a movement can be recorded in: those of its year and, across the turn of the year, the one next to
 *  them, when the file has that year. `at`, the month it is in now, is always one of them. */
export function monthsFor(t: StatementTx, res: StatementResult, at: Ym): Ym[] {
  const has = (year: number) => !!res.categories[String(year)]
  const list = [
    ...(has(t.year - 1) ? [{ year: t.year - 1, month: 12 }] : []),
    ...Array.from({ length: 12 }, (_, i) => ({ year: t.year, month: i + 1 })),
    ...(has(t.year + 1) ? [{ year: t.year + 1, month: 1 }] : []),
  ]
  return list.some((m) => m.year === at.year && m.month === at.month) ? list : [at, ...list]
}
/** Does the category exist in that year? (An extraordinary one belongs to its year.) */
export const catInYear = (res: StatementResult, year: number, cat: string) =>
  !cat || (res.categories[String(year)] ?? []).some((c) => expenseKey(c.section, c.category) === cat)
/** An expense or an income keeps its day only in the month of that day or the ones next to it (ADR-0006). */
export const keepsDay = (t: StatementTx, at: Ym) => Math.abs((at.year * 12 + at.month) - (t.year * 12 + t.month)) <= 1

/** The two groups of the list (owner, 2026-12-28): money out, then money in. */
export const groupsOf = (res: StatementResult) => [
  { key: 'debit', title: 'Débitos', all: 'Selecionar todos os débitos', rows: res.transactions.filter((t) => t.amount <= 0) },
  { key: 'credit', title: 'Créditos', all: 'Selecionar todos os créditos', rows: res.transactions.filter((t) => t.amount > 0) },
].filter((g) => g.rows.length > 0)

/** «18 despesas e 3 receitas», without the side that is 0. */
export const countText = (expenses: number, incomes: number) => list.format([
  ...(expenses ? [`${expenses} ${plural(expenses, 'despesa', 'despesas')}`] : []),
  ...(incomes ? [`${incomes} ${plural(incomes, 'receita', 'receitas')}`] : []),
])

/** The toast after «Adicionar N movimentos». `years`: of the ones with no category; «Por completar» shows one year. */
export function addedText(expenses: number, incomes: number, uncategorised: number, years: number[]): string {
  const text = `${countText(expenses, incomes)} do extrato ${plural(expenses + incomes, 'adicionada', 'adicionadas')}.`
  return uncategorised
    ? `${text} ${uncategorised} ${plural(uncategorised, 'ficou sem categoria: está', 'ficaram sem categoria: estão')} em «Por completar» de ${list.format([...new Set(years)].sort().map(String))}.`
    : text
}

/** How a movement already recorded is edited here: the expense or the other income it matched, on its own row. */
export function editKind(t: StatementTx): 'expense' | 'income' | null {
  const m = t.match
  if (!m || m.index == null) return null
  if (t.status === 'receita_registada') return m.kind === 'outras receitas' ? 'income' : null
  return ['registada', 'valor_diferente', 'com_devolucao', 'devolucao_registada'].includes(t.status) && m.section && m.category ? 'expense' : null
}
/** Where to edit what is not one expense or one other income (a salary, an account's movement, several expenses). */
export function editLink(t: StatementTx): { href: string; label: string } | null {
  if (editKind(t)) return null
  if (t.status === 'receita_registada') return { href: '#receitas/vencimentos', label: 'Editar em Receitas' }
  if (t.status === 'registada') return { href: '#contas', label: 'Editar em Contas' }
  return t.status === 'dividida' || t.status === 'devolucao' ? { href: '#despesas/tabela', label: 'Editar em Despesas' } : null
}

/** Recorded with no description, which the statement can fill in. The probable matches are left out: those are
 *  confirmed one by one, with «Editar», and so is an income's missing category (a guess is never saved unseen). */
export const toComplete = (res: StatementResult) => res.transactions.filter((t) => !!t.note_suggestion?.trim() && t.match?.index != null
  && t.confidence !== 'baixa' && (t.status === 'registada' ? !t.match.note : t.status === 'receita_registada' && !t.match.description))

/** Why the category is already chosen; nothing once the user chose another. */
export function suggestedBy(t: StatementTx, cat: string): string | null {
  if (!cat || cat !== suggestedCat(t)) return null
  if (t.learned || t.suggestion?.source === 'regra aprendida') return 'Categoria que usaste da última vez'
  if (t.suggestion?.source === 'nota anterior') return 'Categoria de uma despesa parecida'
  return t.suggestion || (t.status === 'receita' && t.income_suggestion) ? 'Categoria sugerida pelo nome' : null
}

export const itemKey = (i: StatementItem) => `${i.year}-${i.month}-${i.section}-${i.category}-${i.index}`
