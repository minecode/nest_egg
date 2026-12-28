import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { api, fmt, MONTH_SHORT, type StatementResult, type StatementTx } from './api'
import { Ends } from './AccountEnds'
import { accountEnd, endKey, endName, endOf, MAIN_END, OUTSIDE, shownOf } from './entriesData'
import { UNCAT } from './incomplete'
import { dateClearedNote } from './itemDates'
import { Icon } from './primitives/Icon'
import { qk } from './queryKeys'
import {
  addedText, canFree, catInYear, convertedText, countText, ddmm, destKey, destOf, destText, EARNED, editKind, editLink, expenseKey, groupsOf, isOpen, isSuggestedSalary, itemKey, joined,
  keepsDay, monthsFor, moveOf, peopleOf, plural, recordOf, repeatedSalaries, shortDate, splitDay, splitKey, STATUS, suggestedBy, TO_MAIN, toComplete, withDay, withoutDay,
  type Choice, type Choices, type Dest, type Placed, type Ym,
} from './statementData'
import { ErrorText } from './ui'
import { PHONE, useMedia } from './useMedia'

const sum = (rows: StatementTx[]) => rows.reduce((a, t) => a + Math.abs(t.amount), 0)

/**
 * The review of a statement in one list (#327, owner decisions of 2026-12-28; painel.md §4.4): «Débitos» and
 * «Créditos», the movements already recorded among the others, locked, with «Editar». One bar at the bottom adds what
 * is selected, expenses and incomes together: one save, one Desfazer. A category is not needed to add a movement.
 * Instead of a category, a movement can have an account (money moved from or to it) or, a credit, a person: it is their
 * salary (#335). In the statement of another account (`res.account`, #344) a movement with nothing chosen is money from
 * outside the accounts, or that went there.
 */
export function StatementReview({ ws, res, choices, placed, onChoose, onFree, incomeCats, busy, excluded, onDone, onSaved }: {
  ws: string; res: StatementResult; choices: Choices
  /** recorded from this list before the last read: one still here was put in a month far from its own */
  placed: Placed
  onChoose: (ids: number[], patch: Partial<Choice>) => void
  /** the movement is not the probable match shown: open it to be recorded */
  onFree: (id: number) => void
  incomeCats: string[]
  /** the PDF is being read again after a save: the list may be about to change */
  busy: boolean
  /** what the toast says about the movements left out */
  excluded: string
  onDone: (msg: string) => void; onSaved: (placed: Placed) => void
}) {
  const qc = useQueryClient()
  const phone = useMedia(PHONE)
  const id = useId()
  const [editing, setEditing] = useState<number | null>(null)
  const [edited, setEdited] = useState<number | null>(null)  // the focus goes back to its «Editar»
  const [opened, setOpened] = useState<number | null>(null)  // just opened with «Não é este movimento»: the focus goes to its fields
  const open = res.transactions.filter(isOpen)
  const picked = open.filter((t) => choices[t.id]?.on)
  const as = (kind: ReturnType<typeof recordOf>) => picked.filter((t) => recordOf(t, res, choices[t.id]) === kind)
  const debits = as('expense'), credits = as('income'), moves = as('move'), earned = as('rendimento'), salaries = as('salary')
  const uncategorised = [...debits, ...credits].filter((t) => !choices[t.id].cat)
  const repeated = repeatedSalaries(picked, choices)
  const complete = toComplete(res)

  const saved = async (msg: string, now: Placed = {}) => {
    await qc.invalidateQueries({ queryKey: qk.ws(ws) })
    onDone(msg)
    onSaved(now)  // compare again: what was added is now recorded
  }
  const add = useMutation({
    mutationFn: () => api.applyStatement(ws, {
      items: debits.map((t) => {
        const c = choices[t.id]
        return { date: t.date, description: t.description, amount: t.amount, year: c.year, month: c.month, note: c.note, ...(c.cat ? splitKey(c.cat) : { category: null }) }
      }),
      income: {
        add: credits.map((t) => {
          const c = choices[t.id]
          return { year: c.year, month: c.month, amount: t.amount, note: c.note.trim() || undefined, category: c.cat || undefined, merchant: t.merchant, date: t.date }
        }),
      },
      moves: [...moves, ...earned].map((t) => {
        const c = choices[t.id]
        return { date: t.date, description: t.description, amount: t.amount, year: c.year, month: c.month, ...moveOf(c), note: c.note }
      }),
      salaries: salaries.map((t) => {
        const c = choices[t.id]
        return { year: c.year, month: c.month, person_index: peopleOf(res, c.year).indexOf(c.dest!.name), amount: t.amount }
      }),
      ...(res.account ? { account: res.account } : {}),
    }),
    onSuccess: (r) => saved(addedText({ expenses: r.added.length, incomes: r.income_added, moves: r.moves_added, salaries: r.salaries_updated, earned: r.rendimentos_added },
      uncategorised.length, uncategorised.map((t) => choices[t.id].year), res.account) + (excluded ? ` ${excluded}` : ''),
      Object.fromEntries(picked.map((t) => [t.id, { year: choices[t.id].year, month: choices[t.id].month }]))),
  })
  const fill = useMutation({
    mutationFn: () => api.applyStatement(ws, {
      notes: complete.filter((t) => t.status === 'registada').map((t) => ({
        year: t.match!.year, month: t.match!.month, section: (t.match!.section ?? 'regular') as 'regular' | 'temporaria',
        category: t.match!.category!, index: t.match!.index!, expected: t.match!.amount, note: t.note_suggestion!.trim(),
        date: t.date,  // the movement's day goes apart from the description (#189)
      })),
      income: {
        notes: complete.filter((t) => t.status === 'receita_registada').map((t) => ({
          year: t.match!.year, month: t.match!.month, index: t.match!.index!, expected: t.match!.amount, note: t.note_suggestion!.trim(),
          date: t.date,
        })),
      },
    }),
    onSuccess: (r) => saved(`${r.updated} ${plural(r.updated, 'movimento completado', 'movimentos completados')} com a descrição do extrato.`
      + (r.skipped ? ` ${r.skipped} ${plural(r.skipped, 'ficou como estava porque mudou', 'ficaram como estavam porque mudaram')} entretanto.` : '')),
  })
  const fix = useMutation({
    mutationFn: (t: StatementTx) => api.editExpenseItem(ws, {
      year: t.match!.year, month: t.match!.month, section: (t.match!.section ?? 'regular') as 'regular' | 'temporaria',
      category: t.match!.category!, index: t.match!.index!, expected: t.match!.amount, amount: Math.abs(t.amount),
    }),
    onSuccess: (_r, t) => saved(`${t.match!.category} de ${MONTH_SHORT[t.match!.month - 1]}: ${fmt.eur(t.match!.amount)} → ${fmt.eur(Math.abs(t.amount))}`),
  })
  const here = res.account ? accountEnd(res.account) : MAIN_END
  // «É o mesmo movimento»: it was recorded from the other account's statement as money from outside, or that went there
  const join = useMutation({
    mutationFn: (t: StatementTx) => {
      const entry = t.already!.entry!
      return api.updateMovement(ws, entry.row, { ...joined(entry, here), expected: shownOf(entry) })
    },
    onSuccess: () => saved('Movimento atualizado.'),
  })
  const pending = add.isPending || fill.isPending || fix.isPending || join.isPending || busy

  const selectAll = (rows: StatementTx[], label: string) => {
    const free = rows.filter((t) => isOpen(t) && !placed[t.id] && !t.already)  // never twice by selecting all
    return free.length > 0 && <SelectAll label={label} total={free.length} on={free.filter((t) => choices[t.id]?.on).length}
      onAll={(on) => onChoose(free.map((t) => t.id), { on })} />
  }
  const rowProps = (t: StatementTx): RowProps => ({
    t, res, incomeCats, placed: isOpen(t) ? placed[t.id] : undefined, choice: isOpen(t) ? choices[t.id] : undefined, choose: (p) => onChoose([t.id], p),
    repeated: repeated.has(t.id), editing: editing === t.id, edited: edited === t.id, pending, ws,
    onEdit: (on) => { setEditing(on ? t.id : null); setEdited(on ? null : t.id) },
    onSaved: async (msg, at) => { await saved(msg, { [t.id]: at }); setEditing(null); setEdited(t.id) }, onFix: () => fix.mutate(t),
    onJoin: () => join.mutate(t), opened: opened === t.id, onFree: () => { setOpened(t.id); onFree(t.id) },
  })
  const todo = open.filter((t) => !placed[t.id]).length
  const known = res.transactions.filter((t) => (!isOpen(t) || placed[t.id]) && t.status !== 'sem_separador' && t.amount !== 0).length

  return (
    <>
      {complete.length > 0 && (
        <div className="notice">
          {complete.length} {plural(complete.length, 'movimento já registado não tem', 'movimentos já registados não têm')} descrição.{' '}
          <button type="button" className="link" disabled={pending} onClick={() => fill.mutate()}>
            {fill.isPending ? 'A guardar…' : 'Completar com a descrição do extrato'}
          </button>
          <ErrorText error={fill.error} />
        </div>
      )}
      {res.account && open.length > 0 && (
        <p className="hint">Se não escolheres outra conta, o dinheiro de cada movimento veio de fora das contas ou foi para fora delas. Muda só o saldo de «{res.account}», e não conta como receita nem como despesa.</p>
      )}
      <div className="stmt-all-row">
        {selectAll(res.transactions, 'Selecionar todos os movimentos')}
        <p className="hint">{todo} por registar{known > 0 && ` · ${known} ${plural(known, 'já registado', 'já registados')}`}</p>
      </div>
      {groupsOf(res).map((g) => (
        <section key={g.key} className="stmt-group" aria-labelledby={`${id}-${g.key}`}>
          <div className="stmt-group__head">
            <h3 id={`${id}-${g.key}`}>{g.title}</h3>
            <span className="hint">{g.rows.length} {plural(g.rows.length, 'movimento', 'movimentos')} · {fmt.eur(sum(g.rows))}</span>
            {selectAll(g.rows, g.all)}
          </div>
          {phone ? (
            <ul className="phone-list" aria-label={g.title}>{g.rows.map((t) => <MoveBlock key={t.id} {...rowProps(t)} />)}</ul>
          ) : (
            <div className="table-wrap">
              <table className="statement stmt-list" aria-labelledby={`${id}-${g.key}`}>
                <thead>
                  <tr>
                    <th className="stmt-list__check"><span className="sr-only">Selecionar</span></th><th className="stmt-list__date">Data</th>
                    <th className="stmt-list__desc">Descrição</th><th className="stmt-list__value num">Valor</th><th>Registo</th>
                  </tr>
                </thead>
                <tbody>{g.rows.map((t) => <Row key={t.id} {...rowProps(t)} />)}</tbody>
              </table>
            </div>
          )}
        </section>
      ))}
      <ErrorText error={fix.error ?? join.error} />
      <Unmatched res={res} />
      {open.length > 0 && (
        <div className={phone ? 'phone-save' : 'stmt-bar'}>
          <ErrorText error={add.error} />
          <p className="stmt-bar__text" role="status">
            {picked.length
              ? <>{countText({ expenses: debits.length, incomes: credits.length, moves: moves.length, salaries: salaries.length, earned: earned.length }, !!res.account)}{uncategorised.length > 0 && ` · ${uncategorised.length} sem categoria`}</>
              : 'Seleciona os movimentos que queres adicionar.'}
          </p>
          {repeated.size > 0 && <p className="form-error">Há mais do que um movimento para o mesmo vencimento. Deixa só um.</p>}
          <button type="button" className="primary" disabled={!picked.length || repeated.size > 0 || pending} onClick={() => add.mutate()}>
            {add.isPending ? 'A guardar…' : picked.length ? `Adicionar ${picked.length} ${plural(picked.length, 'movimento', 'movimentos')}` : 'Adicionar movimentos'}
          </button>
        </div>
      )}
    </>
  )
}

/** One checkbox for several movements: part of them selected is neither on nor off. */
function SelectAll({ label, total, on, onAll }: { label: string; total: number; on: number; onAll: (on: boolean) => void }) {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => { if (ref.current) ref.current.indeterminate = on > 0 && on < total }, [on, total])
  return (
    <label className="check-inline stmt-all">
      <input ref={ref} type="checkbox" checked={on === total} onChange={(e) => onAll(e.target.checked)} />{label} ({total})
    </label>
  )
}

interface RowProps {
  t: StatementTx; res: StatementResult; incomeCats: string[]; ws: string
  /** only a movement not recorded yet has one */
  choice?: Choice; choose: (p: Partial<Choice>) => void
  placed?: Ym
  /** another credit selected is the same person's salary of the same month */
  repeated: boolean
  editing: boolean; edited: boolean; onEdit: (on: boolean) => void; onSaved: (msg: string, at: Ym) => Promise<void>
  onFix: () => void; onJoin: () => void; pending: boolean
  opened: boolean; onFree: () => void
}

function Row(p: RowProps) {
  const { t, choice } = p
  return (
    <tr className={choice ? '' : 'stmt-locked'}>
      <td>
        {choice
          ? <label className="stmt-tick"><input type="checkbox" checked={choice.on} onChange={(e) => p.choose({ on: e.target.checked })} aria-label={`Adicionar ${t.description}`} /></label>
          : <Icon name="lock" size={16} />}
      </td>
      <td className="nowrap">{ddmm(t.date)}<small className="muted"> {t.year}</small></td>
      <td className="stmt-desc">{t.description}<Hints {...p} /></td>
      <td className={`num ${t.amount > 0 ? 'pos' : ''}`}>{fmt.eur(t.amount)}</td>
      <td><Record {...p} /></td>
    </tr>
  )
}

/** One movement on a phone (telemovel.md §7.10): what it is, where it goes, and «Incluir». */
function MoveBlock(p: RowProps) {
  const { t, choice } = p
  return (
    <li className={`phone-list__row stmt-move${choice ? '' : ' stmt-locked'}`}>
      <div className="phone-list__line">
        <span className="phone-list__name">{t.description}</span>
        <span className={`phone-list__value ${t.amount > 0 ? 'pos' : ''}`}><b>{fmt.eur(t.amount)}</b></span>
      </div>
      <div className="phone-list__line phone-list__line--sub"><span>{!choice && <Icon name="lock" size={16} />} {shortDate(t.date)}</span></div>
      <Hints {...p} />
      <Record {...p} />
      {choice && (
        <label className="check-inline">
          <input type="checkbox" checked={choice.on} onChange={(e) => p.choose({ on: e.target.checked })} aria-label={`Incluir: ${t.description}`} />Incluir
        </label>
      )}
    </li>
  )
}

const Hints = ({ t, res, placed, choice, pending, onJoin }: RowProps) => (
  <>
    {t.already && choice && (
      <div className="hint warn">
        {t.already.text}
        {t.already.entry && <>{' '}<button type="button" className="link" disabled={pending} onClick={onJoin} aria-label={`É o mesmo movimento: ${t.description}`}>É o mesmo movimento</button></>}
      </div>
    )}
    {placed && <div className="hint warn">Registado há pouco em {when(placed)}. Seleciona-o só se o quiseres registar outra vez.</div>}
    {t.hint && !t.already && (!choice?.dest || isSuggestedSalary(t, res, choice)) && <div className="hint warn">{t.hint}</div>}
    {t.maybe_previous_year && <div><span className="badge pending stmt-prev-year">Pode ser de {t.year - 1}</span></div>}
  </>
)

/** Where the movement is going to be recorded, or where it already is. */
function Record(p: RowProps) {
  const { t, res, choice, choose, incomeCats } = p
  if (choice) {
    const { dest } = choice
    const why = !dest ? suggestedBy(t, choice.cat) : isSuggestedSalary(t, res, choice) ? 'Vencimento detetado no extrato' : null
    const income = t.status === 'receita', effect = destText(t, res, choice)
    const moveTo = (at: Ym) => choose({
      ...at, ...(income || catInYear(res, at.year, choice.cat) ? {} : { cat: '' }),
      ...(dest?.kind === 'salary' && !peopleOf(res, at.year).includes(dest.name) ? { dest: undefined } : {}),
    })
    return (
      <div className="stmt-fields">
        <CategorySelect t={t} res={res} year={choice.year} incomeCats={incomeCats} value={dest ? destKey(dest) : choice.cat} blank={res.account ? endName(OUTSIDE) : UNCAT} withDest autoFocus={p.opened}
          onChange={(v) => { const to = destOf(v); choose(to ? { dest: to, on: true } : { dest: undefined, cat: v, ...(v && { on: true }) }) }} />
        <MonthSelect t={t} res={res} value={choice} onChange={moveTo} />
        {dest?.kind !== 'salary' && <NoteField t={t} value={choice.note} onChange={(note) => choose({ note })} />}
        {why && <small className="muted">{why}</small>}
        {effect && <small className="muted">{effect}</small>}
        {p.repeated && dest && <small className="form-error">Escolheste outro movimento para este vencimento. Deixa só um.</small>}
      </div>
    )
  }
  return !p.editing ? <Recorded {...p} /> : editKind(t) === 'move' ? <EditMove {...p} /> : <EditRecord {...p} />
}

function CategorySelect({ t, res, year, incomeCats, value, blank, withDest, onChange, autoFocus }: {
  t: StatementTx; res: StatementResult; year: number; incomeCats: string[]; value: string
  /** also the accounts and, for a credit, the people whose salary it can be */
  withDest?: boolean
  /** the text of «no category»; null when it is not an option */
  blank: string | null; onChange: (v: string) => void; autoFocus?: boolean
}) {
  const income = t.status === 'receita' || t.status === 'receita_registada'
  const cats = (res.categories[String(year)] ?? []).filter((c) => expenseKey(c.section, c.category))
  const accounts = withDest ? res.accounts ?? [] : [], people = withDest && income ? peopleOf(res, year) : []
  const dest = withDest && !!destOf(value), other = withDest && !!res.account
  const incomes = [...new Set([...incomeCats, ...(value && !dest ? [value] : [])])].map((c) => <option key={c} value={c}>{c}</option>)
  const what = other ? [income ? 'Origem' : 'Destino', ...(income ? [] : ['categoria'])]
    : ['Categoria', ...(accounts.length ? ['conta'] : []), ...(people.length ? ['vencimento'] : [])]
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} aria-label={`${orList.format(what)} de ${t.description}`} autoFocus={autoFocus}>
      {blank && <option value="">{blank}</option>}
      {other && income && <option value={destKey(EARNED)}>Rendimento</option>}
      {(accounts.length > 0 || other) && (
        <optgroup label={income ? 'Veio da conta' : 'Passou para a conta'}>
          {other && <option value={destKey(TO_MAIN)}>{endName(MAIN_END)}</option>}
          {accounts.map((name) => <option key={name} value={destKey({ kind: 'account', name })}>{name}</option>)}
        </optgroup>
      )}
      {people.length > 0 && (
        <optgroup label="Vencimentos">
          {people.map((name) => <option key={name} value={destKey({ kind: 'salary', name })}>Vencimento de {name}</option>)}
        </optgroup>
      )}
      {income
        ? other ? null : accounts.length + people.length > 0 ? incomes.length > 0 && <optgroup label="Categorias de receitas">{incomes}</optgroup> : incomes
        : (['regular', 'temporaria'] as const).map((s) => (
          <optgroup key={s} label={s === 'regular' ? 'Regulares' : 'Extraordinárias'}>
            {cats.filter((c) => c.section === s).map((c) => <option key={c.category} value={`${s}|${c.category}`}>{c.category}</option>)}
          </optgroup>
        ))}
    </select>
  )
}

/** The months of the movement's year, and the ones next to it with their year («dez 2025»). */
function MonthSelect({ t, res, value, onChange }: { t: StatementTx; res: StatementResult; value: Ym; onChange: (at: Ym) => void }) {
  const months = monthsFor(t, res, value)
  const key = (m: Ym) => (m.year === t.year ? `${m.month}` : `${m.year}-${m.month}`)
  return (
    <select value={key(value)} onChange={(e) => onChange(months.find((m) => key(m) === e.target.value)!)} aria-label={`Mês de ${t.description}`}>
      {months.map((m) => <option key={key(m)} value={key(m)}>{MONTH_SHORT[m.month - 1]}{m.year === t.year ? '' : ` ${m.year}`}</option>)}
    </select>
  )
}

/** The description that is saved: a field that grows with its text, so a long one can be read (one line, no breaks). */
const NoteField = ({ t, value, onChange }: { t: StatementTx; value: string; onChange: (v: string) => void }) => (
  <textarea rows={2} value={value} maxLength={120} onChange={(e) => onChange(e.target.value.replace(/\s*\n\s*/g, ' '))}
    aria-label={`Descrição a guardar de ${t.description}`} placeholder="Descrição" />
)

const orList = new Intl.ListFormat('pt-PT', { type: 'disjunction' })
const when = (m: Ym) => `${MONTH_SHORT[m.month - 1]} ${m.year}`

/** An income that became a salary has no «Editar» any more: the focus goes to the link in its place. */
const focusIt = (el: HTMLElement | null) => el?.focus()

/** A movement already recorded: where it is, what is different from the statement, and how to change it. */
function Recorded({ t, onEdit, edited, onFix, onFree, pending }: RowProps) {
  const st = STATUS[t.status]
  const m = t.match
  const link = editLink(t)
  const place = (): ReactNode => {
    if (t.status === 'sem_separador') return `O ficheiro não tem categorias de despesa em ${t.year}.`
    if (t.amount === 0) return 'Sem valor para registar.'
    if (t.status === 'dividida' && t.matches?.length) return <>{t.matches.map((i) => `${i.category} ${fmt.eur(i.amount)}`).join(' + ')} · {when(t.matches[0])}</>
    if (!m) return null
    if (m.entry) return <>{m.category && `${m.category} · `}{m.entry.source ? <Ends source={m.entry.source} target={m.entry.target} /> : 'Rendimento'} · {when(m)}</>
    if (m.kind === 'vencimento') return <>Vencimento{m.who ? ` de ${m.who}` : ''} · {when(m)}</>
    if (t.status === 'receita_registada') return <>Outras receitas · {m.category ?? UNCAT} · {when(m)}</>
    return <>{m.category} · {when(m)}</>
  }
  const note = t.status === 'receita_registada' ? m?.description : m?.entry ? withoutDay(m.note, t) : m?.note
  return (
    <div className="stmt-record">
      <div><span className={`badge ${st.cls}`}>{t.amount === 0 ? 'Sem valor' : st.label}</span> {place()}</div>
      {note && <small className="muted">{note}</small>}
      {t.confidence === 'baixa' && <small className="warn">Correspondência provável: confirma se é este movimento.</small>}
      {t.status === 'com_devolucao' && t.refund && <small className="muted">Menos a devolução de {fmt.eur(t.refund.amount)} a {ddmm(t.refund.date)}.</small>}
      {t.status === 'devolucao' && t.refund_of && <small className="muted">Da compra de {fmt.eur(Math.abs(t.refund_of.amount))} a {ddmm(t.refund_of.date)}.</small>}
      {t.status === 'devolucao_registada' && <small className="muted">Registada como despesa negativa{t.income_move ? ': parece uma receita (ver acima)' : ''}.</small>}
      {t.status === 'valor_diferente' && m && <small className="warn">Está registado com {fmt.eur(m.amount)}.</small>}
      <div className="stmt-record__actions">
        {t.status === 'valor_diferente' && (
          <button type="button" className="link" disabled={pending} onClick={onFix}>Corrigir para {fmt.eur(Math.abs(t.amount))}</button>
        )}
        {editKind(t) && <button type="button" className="link" autoFocus={edited} onClick={() => onEdit(true)} aria-label={`Editar ${t.description}`}>Editar</button>}
        {canFree(t) && <button type="button" className="link" disabled={pending} onClick={onFree} aria-label={`Não é este movimento: ${t.description}`}>Não é este movimento</button>}
        {link && <a href={link.href} ref={edited ? focusIt : undefined} aria-label={`${link.label}: ${t.description}`}>{link.label}</a>}
      </div>
    </div>
  )
}

/** «Editar» on a movement already recorded: the category, the month and the description of its expense or income. An income
 *  can also become a movement from an account, or somebody's salary (#348). */
function EditRecord({ t, res, incomeCats, ws, onEdit, onSaved, pending }: RowProps) {
  const m = t.match!
  const income = editKind(t) === 'income'
  const was = income ? m.category ?? '' : expenseKey(m.section!, m.category!)
  // an income with no category opens on the suggested one: seen here before it is saved
  const [cat, setCat] = useState(was || (income && t.income_suggestion) || '')
  const [dest, setDest] = useState<Dest | null>(null)
  const [at, setAt] = useState<Ym>({ year: m.year, month: m.month })
  const moved = at.year !== m.year || at.month !== m.month
  const noCat = !income && !!was && !cat  // its category does not exist in the year chosen
  const [note, setNote] = useState((income ? m.description : m.note) ?? t.note_suggestion ?? '')
  const save = useMutation({
    mutationFn: () => {
      const item = { year: m.year, month: m.month, index: m.index!, expected: m.amount, note: note.trim() }
      const day = !m.date && keepsDay(t, at) ? { date: t.date } : {}  // one with no day takes the movement's
      const to_at = moved ? { to_year: at.year, to_month: at.month } : {}
      if (dest?.kind === 'salary') return api.convertOtherIncome(ws, { year: m.year, month: m.month, index: m.index!, expected: m.amount, ...to_at, person_index: peopleOf(res, at.year).indexOf(dest.name), date: t.date })  // the bank's day: received
      if (dest) return api.convertOtherIncome(ws, { ...item, ...day, ...to_at, account: dest.name })
      if (income) return api.editOtherIncome(ws, { ...item, ...day, category: cat, ...to_at })
      const to = cat ? splitKey(cat) : { section: m.section as 'regular' | 'temporaria', category: m.category! }
      return api.editExpenseItem(ws, {
        ...item, ...day, section: m.section as 'regular' | 'temporaria', category: m.category!, ...to_at,
        ...(cat !== was || moved ? { to_category: to.category, to_section: to.section } : {}),
      })
    },
    onSuccess: (r) => onSaved(dest ? convertedText(dest, at, r) : `Movimento atualizado${dateClearedNote(r) || '.'}`, at),
  })
  const submit = (e: FormEvent) => { e.preventDefault(); if (!save.isPending) save.mutate() }
  const effect = dest && destText(t, res, { ...at, dest, cat, note, on: true })
  return (
    <form className="stmt-fields" onSubmit={submit} onKeyDown={(e) => { if (e.key === 'Escape') onEdit(false) }}>
      <CategorySelect t={t} res={res} year={at.year} incomeCats={incomeCats} value={dest ? destKey(dest) : cat} withDest={income}
        onChange={(v) => { const to = income ? destOf(v) : null; setDest(to); if (!to) setCat(v) }}
        blank={income || !was ? UNCAT : noCat ? 'Escolher categoria' : null} autoFocus />
      <MonthSelect t={t} res={res} value={at} onChange={(next) => {
        setAt(next)
        if (!income && !catInYear(res, next.year, cat)) setCat('')
        if (dest?.kind === 'salary' && !peopleOf(res, next.year).includes(dest.name)) setDest(null)
      }} />
      {dest?.kind !== 'salary' && <NoteField t={t} value={note} onChange={setNote} />}
      {effect && <small className="muted">{effect}</small>}
      <div className="stmt-record__actions">
        <button type="submit" className="primary" disabled={pending || save.isPending || noCat}>{save.isPending ? 'A guardar…' : 'Guardar'}</button>
        <button type="button" onClick={() => onEdit(false)}>Cancelar</button>
      </div>
      <ErrorText error={save.error} />
    </form>
  )
}

const INCOME = 'rendimento'

/** «Editar» on a movement of an account already recorded (#335): the other account, the month and the description. The day
 *  of the statement goes before the description when the entry has none, so the next reading recognises it for certain;
 *  one that has a day keeps it, because the statement it came from looks for that one. In the statement of
 *  another account (#344) the other end can be the main one or outside, and a credit can be an income. */
function EditMove({ t, res, ws, onEdit, onSaved, pending }: RowProps) {
  const entry = t.match!.entry!
  const out = t.amount < 0
  const was = entry.type === 'rendimento' ? INCOME : endKey(out ? entry.target : entry.source)
  const [other, setOther] = useState(was)
  const names = [...(res.accounts ?? []).map((name) => endKey(accountEnd(name))), ...(was.startsWith('account:') ? [was] : [])]
  const [at, setAt] = useState<Ym>({ year: entry.year, month: entry.month })
  const { day, text } = splitDay(entry.note)
  const [note, setNote] = useState(text)
  const save = useMutation({
    mutationFn: () => {
      const here = res.account ? accountEnd(res.account) : MAIN_END, amount = Math.abs(entry.amount)
      const ends = other === INCOME ? { type: 'rendimento' as const, amount: out ? -amount : amount, source: null, target: here }
        : { type: 'movimento' as const, amount, source: out ? here : endOf(other), target: out ? endOf(other)! : here }
      return api.updateMovement(ws, entry.row, {
        ...ends, year: at.year, month: at.month, note: day ? `${day} ${note.trim()}`.trim() : withDay(note, t), income: other === was ? entry.income : null, expected: shownOf(entry),
      })
    },
    onSuccess: () => onSaved('Movimento atualizado.', at),
  })
  const submit = (e: FormEvent) => { e.preventDefault(); if (!save.isPending) save.mutate() }
  return (
    <form className="stmt-fields" onSubmit={submit} onKeyDown={(e) => { if (e.key === 'Escape') onEdit(false) }}>
      <select value={other} onChange={(e) => setOther(e.target.value)} aria-label={`${!res.account ? 'Conta' : out ? 'Destino' : 'Origem'} de ${t.description}`} autoFocus>
        {res.account && <option value={endKey(OUTSIDE)}>{endName(OUTSIDE)}</option>}
        {res.account && (!out || was === INCOME) && <option value={INCOME}>Rendimento</option>}
        {res.account && <option value={endKey(MAIN_END)}>{endName(MAIN_END)}</option>}
        {[...new Set(names)].map((key) => <option key={key} value={key}>{endName(endOf(key)!)}</option>)}
      </select>
      <MonthSelect t={t} res={res} value={at} onChange={setAt} />
      <NoteField t={t} value={note} onChange={setNote} />
      <div className="stmt-record__actions">
        <button type="submit" className="primary" disabled={pending || save.isPending}>{save.isPending ? 'A guardar…' : 'Guardar'}</button>
        <button type="button" onClick={() => onEdit(false)}>Cancelar</button>
      </div>
      <ErrorText error={save.error} />
    </form>
  )
}

/** Expenses of these months with no movement in the statement: listed after it, never changed from here. */
function Unmatched({ res }: { res: StatementResult }) {
  const items = res.unmatched_items ?? []
  if (!items.length) return null
  return (
    <details className="stmt-excluded unmatched">
      <summary>Registadas, mas não aparecem neste extrato ({items.length})</summary>
      <p className="hint">Podem ter sido pagas por outra conta ou cartão, em dinheiro, ou fazer parte de um movimento registado de outra forma.</p>
      <ul>
        {items.map((i) => (
          <li key={itemKey(i)}>
            <span className="muted">{when(i)}</span> · {i.category}{' '}
            <strong className="num">{fmt.eur(i.amount)}</strong>{i.note ? <small className="muted"> · {i.note}</small> : null}
          </li>
        ))}
      </ul>
    </details>
  )
}
