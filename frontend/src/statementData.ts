/** The review of a bank statement (#327): what each movement is, what can be done with it and its texts. */
import { fmt, MONTH_SHORT, type AccountEntry, type EntryBody, type MoveEnd, type StatementItem, type StatementMove, type StatementResult, type StatementStatus, type StatementTx } from './api'
import { shownOf } from './entriesData'
import { isUncategorised } from './incomplete'
import { DATE_CLEARED } from './itemDates'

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
export type Choice = Ym & { on: boolean; cat: string; note: string; dest?: Dest }
/** What a movement is when it is not an expense nor an income (#335): money moved between the statement's account and
 *  another one, or a person's salary. In the statement of another account (#344) also money of the main account, or an
 *  income of that account, both with no name. With one, `cat` does not count. */
export type Dest = { kind: 'account' | 'salary' | 'main' | 'rendimento'; name: string }
export const TO_MAIN: Dest = { kind: 'main', name: '' }
export const EARNED: Dest = { kind: 'rendimento', name: '' }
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

/** The value of an account or a person in the <select> of categories, and back (null: it is a category). */
export const destKey = (d: Dest) => `${d.kind}:${d.name}`
export function destOf(key: string): Dest | null {
  const at = key.indexOf(':'), kind = key.slice(0, at)
  return kind === 'account' || kind === 'salary' || kind === 'main' || kind === 'rendimento' ? { kind, name: key.slice(at + 1) } : null
}

/** What saving a movement records. In the statement of another account one with nothing chosen is money from outside or
 *  that goes there, and only a debit with a category is an expense. */
export function recordOf(t: StatementTx, res: StatementResult, c: Choice): 'expense' | 'income' | 'move' | 'rendimento' | 'salary' {
  if (c.dest) return c.dest.kind === 'salary' || c.dest.kind === 'rendimento' ? c.dest.kind : 'move'
  if (res.account && !(t.amount < 0 && c.cat)) return 'move'
  return t.amount < 0 ? 'expense' : 'income'
}
/** The other end of a movement chosen, as the engine takes it. */
export function moveOf(c: Choice): Pick<StatementMove, 'kind' | 'account'> {
  return !c.dest ? { kind: 'outside' } : c.dest.kind === 'account' ? { account: c.dest.name } : { kind: c.dest.kind as 'main' | 'rendimento' }
}
export const peopleOf = (res: StatementResult, year: number) => res.people?.[String(year)] ?? []

/** The salary the engine detected in a credit: the person and the month it is waited for in. */
function suggestedSalary(t: StatementTx, res: StatementResult): (Ym & { dest: Dest }) | null {
  const s = t.salary_suggestion
  const name = s && peopleOf(res, s.year)[s.person_index]
  return name ? { year: s.year, month: s.month, dest: { kind: 'salary', name } } : null
}
export const isSuggestedSalary = (t: StatementTx, res: StatementResult, c: Choice) => {
  const s = suggestedSalary(t, res)
  return !!s && c.dest?.kind === 'salary' && c.dest.name === s.dest.name && c.year === s.year && c.month === s.month
}

/** The choices of a statement just read. When the same PDF is read again after a save, `old` has the ones to keep and
 *  `placed` what that save recorded: a movement put in a month too far for the engine to recognise it is still in the
 *  list, never selected, so the next save does not record it twice. */
export function initialChoices(res: StatementResult, old: Choices = {}, placed: Placed = {}): Choices {
  const out: Choices = {}
  for (const t of res.transactions) {
    if (!isOpen(t)) continue
    const c = old[t.id] ?? {
      cat: suggestedCat(t), year: t.year, month: t.month,
      ...(t.status === 'receita' ? { on: !!t.learned && !t.already, note: t.note_suggestion ?? '', ...(suggestedSalary(t, res) && { on: t.salary_suggestion!.sure, ...suggestedSalary(t, res) }) }
        : { on: !!t.suggestion && !t.hint && !t.already, note: t.description.replace(/\s+/g, ' ').slice(0, 60) }),
    }
    out[t.id] = placed[t.id] ? { ...c, on: false } : c
  }
  return out
}

/** Matches that are only probable: the user can say it is another movement, and record it. */
export const canFree = (t: StatementTx) => t.status === 'dividida' || t.status === 'valor_diferente' || (!!t.match && (t.confidence === 'baixa' || !!t.loose))
/** The statement with those of `ids` open again, as if nothing had matched them. */
export const freed = (res: StatementResult, ids: number[]): StatementResult => ({
  ...res,
  transactions: res.transactions.map((t) => (!ids.includes(t.id) || !canFree(t) ? t : {
    ...t, status: t.amount < 0 ? 'em_falta' : 'receita', match: undefined, matches: undefined, diff: undefined, confidence: undefined, loose: undefined,
    hint: undefined, note_suggestion: t.amount < 0 ? undefined : t.description.replace(/\s+/g, ' ').slice(0, 60),
  })),
})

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

export type Counts = { expenses: number; incomes: number; moves: number; salaries: number; earned?: number }
/** «18 despesas, 3 receitas, 1 movimento entre contas e 1 vencimento», without the ones that are 0. `other`: in the
 *  statement of another account, where a movement can also be with outside. */
export const countText = ({ expenses, incomes, moves, salaries, earned = 0 }: Counts, other = false) => list.format([
  ...(expenses ? [`${expenses} ${plural(expenses, 'despesa', 'despesas')}`] : []),
  ...(incomes ? [`${incomes} ${plural(incomes, 'receita', 'receitas')}`] : []),
  ...(moves ? [`${moves} ${plural(moves, 'movimento', 'movimentos')}${other ? '' : ' entre contas'}`] : []),
  ...(earned ? [`${earned} ${plural(earned, 'rendimento', 'rendimentos')}`] : []),
  ...(salaries ? [`${salaries} ${plural(salaries, 'vencimento', 'vencimentos')}`] : []),
])

/** The toast after «Adicionar N movimentos». `years`: of the ones with no category; «Por completar» shows one year. */
export function addedText(n: Counts, uncategorised: number, years: number[], account?: string | null): string {
  const earned = n.earned ?? 0, added = n.expenses + n.incomes + n.moves + earned
  const text = [
    ...(added ? [`${countText({ ...n, salaries: 0 }, !!account)} do extrato${account ? ` de «${account}»` : ''} ${n.moves + earned ? plural(added, 'adicionado', 'adicionados') : plural(added, 'adicionada', 'adicionadas')}.`] : []),
    ...(n.salaries ? [`${n.salaries} ${plural(n.salaries, 'vencimento ficou como recebido', 'vencimentos ficaram como recebidos')}.`] : []),
  ].join(' ')
  return uncategorised
    ? `${text} ${uncategorised} ${plural(uncategorised, 'ficou sem categoria: está', 'ficaram sem categoria: estão')} em «Por completar» de ${list.format([...new Set(years)].sort().map(String))}.`
    : text
}

/** The credits chosen as the salary of the same person and month as another one: a month has one salary. */
export function repeatedSalaries(rows: StatementTx[], choices: Choices): Set<number> {
  const by = new Map<string, number[]>()
  for (const t of rows) {
    const c = choices[t.id]
    if (c.dest?.kind !== 'salary') continue
    const key = `${c.year}-${c.month}-${c.dest.name}`
    by.set(key, [...(by.get(key) ?? []), t.id])
  }
  return new Set([...by.values()].filter((ids) => ids.length > 1).flat())
}

/** What saving does to the account or to the salary chosen, said before it. */
export function destText(t: StatementTx, res: StatementResult, c: Choice): string | null {
  if (res.account && c.dest?.kind !== 'salary') {
    const here = `«${res.account}»`
    if (!c.dest) return t.amount < 0 && c.cat ? `Despesa paga por ${here}. O saldo da conta principal não muda.` : null
    if (c.dest.kind === 'rendimento') return `Rendimento de ${here}. Não conta como receita.`
    const there = c.dest.kind === 'main' ? 'a conta principal' : `«${c.dest.name}»`
    return t.amount < 0 ? `De ${here} para ${there}. Não conta como despesa.`
      : `${c.dest.kind === 'main' ? 'Da conta principal' : `De ${there}`} para ${here}. Não conta como receita.`
  }
  if (!c.dest) return null
  const { kind, name } = c.dest
  if (kind === 'account') return t.amount < 0 ? `Da conta principal para «${name}». Não conta como despesa.` : fromAccountText(name)
  return salaryText(name, c, t.amount, res.salaries?.find((s) => s.year === c.year && s.month === c.month && s.person_index === peopleOf(res, c.year).indexOf(name)))
}

export const fromAccountText = (name: string) => `De «${name}» para a conta principal. Não conta como receita.`
/** What a month's salary becomes. `now`: what it is; `received` false: an income of a month still to come (#348). */
export function salaryText(name: string, at: Ym, amount: number, now?: { amount: number; extras: number; received: boolean }, received = true): string {
  const who = `O vencimento de ${name} em ${MONTH_SHORT[at.month - 1]} ${at.year}`, end = received ? 'como recebido' : 'por receber'
  if (!now) return `${who} fica com ${fmt.eur(amount)} e ${end}.`
  if (Math.abs(now.amount - amount) < 0.005) return `${who} fica ${end}.`
  return `${who} passa de ${fmt.eur(now.amount)} para ${fmt.eur(amount)}${now.received === received ? '' : ` e fica ${end}`}.`
    + (now.extras ? ` Inclui ${fmt.eur(now.extras)} de outros valores do recibo, que não mudam.` : '')
}
/** The toast after a recorded income became something else (#348). */
export const convertedText = ({ kind, name }: Dest, at: Ym, r: { date_cleared?: unknown }) => (kind === 'salary'
  ? `A receita passou a ser o vencimento de ${name} em ${MONTH_SHORT[at.month - 1]} ${at.year}.`
  : `A receita passou a ser um movimento com «${name}».${r.date_cleared ? ` ${DATE_CLEARED}` : ''}`)

/** The note of an account's movement without the day the import puts before it («12/11 Reforço»), and with it again. */
export const withoutDay = (note: string | null | undefined, t: StatementTx) => (note ?? '').replace(new RegExp(`^0?${Number(t.date.slice(8, 10))}/0?${t.month}(?!\\d)\\s*`), '')
export const withDay = (note: string, t: StatementTx) => `${ddmm(t.date)} ${note.trim()}`.trim()
/** The day a note starts with («13/11») and the rest of it. An entry keeps its own day when it is edited: the other bank can
 *  have dated the same transfer some days apart (#344), and its statement finds the entry by that day. */
export function splitDay(note: string | null | undefined): { day: string; text: string } {
  const m = /^(\d{1,2}\/\d{1,2})(?!\d)\s*/.exec(note ?? '')
  return { day: m?.[1] ?? '', text: (note ?? '').slice(m?.[0].length ?? 0) }
}
/** The entry with `here` in place of outside: the same money, seen from the other account's statement. */
export function joined(e: AccountEntry, here: MoveEnd): EntryBody {
  const end = <T extends MoveEnd | null>(x: T) => (x?.kind === 'outside' ? here : x)
  return { ...shownOf(e), source: end(e.source), target: end(e.target) as MoveEnd }
}

/** How a movement already recorded is edited here: the expense, the other income or the account's movement it matched. */
export function editKind(t: StatementTx): 'expense' | 'income' | 'move' | null {
  const m = t.match
  if (m?.entry) return m.entry.editable && !m.entry.fixed_note && !m.category ? 'move' : null
  if (!m || m.index == null) return null
  if (t.status === 'receita_registada') return m.kind === 'outras receitas' ? 'income' : null
  return ['registada', 'valor_diferente', 'com_devolucao', 'devolucao_registada'].includes(t.status) && m.section && m.category ? 'expense' : null
}
/** Where to edit what is not one expense or one other income (a salary, an account's movement, several expenses). */
export function editLink(t: StatementTx): { href: string; label: string } | null {
  if (editKind(t)) return null
  if (t.status === 'receita_registada') return { href: '#receitas/vencimentos', label: 'Editar em Receitas' }
  // an expense that account paid is also a movement: its description and its category are the expense's
  if (t.status === 'registada') return t.match?.category ? { href: '#despesas/tabela', label: 'Editar em Despesas' } : { href: '#contas', label: 'Editar em Contas' }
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
