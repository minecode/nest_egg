import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { api, fmt, MONTH_SHORT, type StatementItem, type StatementResult, type StatementStatus, type StatementTx } from './api'
import { qk } from './queryKeys'
import { StatementMonthEnd } from './Reconciliation'
import { ErrorText, Field, Segmented } from './ui'

type Filter = 'em_falta' | 'registada' | 'diferencas' | 'receitas' | 'todas'
const DIFF: StatementStatus[] = ['valor_diferente', 'dividida', 'com_devolucao', 'devolucao', 'devolucao_registada']
type Choice = { on: boolean; cat: string; month: number; note: string }
type NoteChoice = { on: boolean; note: string }
type IncomeChoice = { on: boolean; cat: string; note: string; month: number }

const STATUS: Record<StatementStatus, { label: string; cls: string }> = {
  em_falta: { label: 'Em falta', cls: 'pending' },
  registada: { label: 'Já registada', cls: 'ok' },
  receita: { label: 'Receita', cls: '' },
  receita_registada: { label: 'Receita registada', cls: 'ok' },
  sem_separador: { label: 'Ano sem separador', cls: 'bad' },
  valor_diferente: { label: 'Valor diferente', cls: 'pending' },
  dividida: { label: 'Dividida na folha', cls: 'ok' },
  com_devolucao: { label: 'Com devolução', cls: 'ok' },
  devolucao: { label: 'Devolução', cls: 'ok' },
  devolucao_registada: { label: 'Devolução registada', cls: 'ok' },
}

const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`

export function StatementImport({ ws, onDone }: { ws: string; onDone: (msg: string) => void }) {
  const qc = useQueryClient()
  const [file, setFile] = useState<File | null>(null)
  const [password, setPassword] = useState('')
  const [filter, setFilter] = useState<Filter>('em_falta')
  const [choices, setChoices] = useState<Record<number, Choice>>({})
  const [notes, setNotes] = useState<Record<number, NoteChoice>>({})
  const [incomes, setIncomes] = useState<Record<number, IncomeChoice>>({})
  const history = useQuery({ queryKey: qk.incomeHistory(ws), queryFn: () => api.incomeHistory(ws) })
  const incomeCats = history.data?.categories ?? []

  const read = useMutation({
    mutationFn: () => api.readStatement(ws, file!, password || undefined),
    onSuccess: (r) => {
      const c: Record<number, Choice> = {}
      const n: Record<number, NoteChoice> = {}
      const inc: Record<number, IncomeChoice> = {}
      for (const t of r.transactions) {
        if (t.status === 'receita') inc[t.id] = { on: !!t.learned, cat: t.income_suggestion ?? '', note: t.note_suggestion ?? '', month: t.month }
        if (t.status === 'receita_registada' && t.match?.kind === 'outras receitas' && t.note_suggestion != null)
          inc[t.id] = { on: !!t.match.category || !!t.income_suggestion, cat: t.match.category ?? t.income_suggestion ?? '', note: t.note_suggestion, month: t.match.month }
        if (t.status === 'registada' && t.note_suggestion) n[t.id] = { on: t.confidence !== 'baixa', note: t.note_suggestion }
        if (t.status !== 'em_falta') continue
        const s = t.suggestion
        c[t.id] = { on: !!s && !t.hint, cat: s ? `${s.section}|${s.category}` : '', month: t.month, note: t.description.replace(/\s+/g, ' ').slice(0, 60) }
      }
      setChoices(c)
      setNotes(n)
      setIncomes(inc)
    },
  })
  const res = read.data
  const selected = res ? res.transactions.filter((t) => choices[t.id]?.on && choices[t.id].cat) : []

  const apply = useMutation({
    mutationFn: () => api.applyStatement(ws, selected.map((t) => {
      const c = choices[t.id]
      const [section, category] = c.cat.split('|') as ['regular' | 'temporaria', string]
      return { date: t.date, description: t.description, amount: t.amount, year: t.year, month: c.month, category, section, note: c.note }
    })),
    onSuccess: async (r) => {
      await qc.invalidateQueries({ queryKey: qk.ws(ws) })
      onDone(`${r.added.length} despesa(s) do extrato adicionadas · ${r.recalculated} fórmulas recalculadas`)
      read.mutate()  // re-reconcile: the added ones now show as registered
    },
  })

  const toNote = res ? res.transactions.filter((t) => notes[t.id]?.on && notes[t.id].note.trim() && t.match?.index != null) : []
  const saveNotes = useMutation({
    mutationFn: () => api.statementNotes(ws, toNote.map((t) => ({
      year: t.match!.year, month: t.match!.month, section: (t.match!.section ?? 'regular') as 'regular' | 'temporaria',
      category: t.match!.category!, index: t.match!.index!, expected: t.match!.amount, note: notes[t.id].note.trim(),
    }))),
    onSuccess: async (r) => {
      await qc.invalidateQueries({ queryKey: qk.ws(ws) })
      onDone(`Descrição adicionada a ${r.updated} despesa(s)${r.skipped.length ? ` · ${r.skipped.length} ignorada(s) porque mudaram na folha` : ''}`)
      read.mutate()
    },
  })

  const incomeSel = res ? res.transactions.filter((t) => incomes[t.id]?.on) : []
  const saveIncome = useMutation({
    mutationFn: () => api.statementIncome(ws, {
      add: incomeSel.filter((t) => t.status === 'receita').map((t) => {
        const c = incomes[t.id]
        return { year: t.year, month: c.month, amount: t.amount, note: c.note.trim() || undefined, category: c.cat || undefined, merchant: t.merchant }
      }),
      notes: incomeSel.filter((t) => t.status === 'receita_registada' && t.match?.index != null).map((t) => {
        const c = incomes[t.id]
        return { year: t.match!.year, month: t.match!.month, index: t.match!.index!, expected: t.match!.amount, note: c.note.trim(), category: c.cat, merchant: t.merchant }
      }),
    }),
    onSuccess: async (r) => {
      await qc.invalidateQueries({ queryKey: qk.ws(ws) })
      onDone(`${r.added?.length ?? 0} receita(s) adicionada(s) a “Outras receitas”${r.updated ? ` · ${r.updated} categorizada(s)` : ''}`)
      read.mutate()
    },
  })
  const setIncome = (id: number, patch: Partial<IncomeChoice>) => setIncomes((c) => ({ ...c, [id]: { ...c[id], ...patch } }))

  const shown = useMemo(() => (res?.transactions ?? []).filter((t) =>
    filter === 'todas' ? true
      : filter === 'receitas' ? t.amount > 0
        : filter === 'registada' ? t.status === 'registada'
          : filter === 'diferencas' ? DIFF.includes(t.status)
          : t.status === 'em_falta' || t.status === 'sem_separador'), [res, filter])

  const fix = useMutation({
    mutationFn: (t: StatementTx) => api.editExpenseItem(ws, {
      year: t.match!.year, month: t.match!.month, section: (t.match!.section ?? 'regular') as 'regular' | 'temporaria',
      category: t.match!.category!, index: t.match!.index!, expected: t.match!.amount, amount: Math.abs(t.amount),
    }),
    onSuccess: async (_r, t) => {
      await qc.invalidateQueries({ queryKey: qk.ws(ws) })
      onDone(`${t.match!.category} de ${MONTH_SHORT[t.match!.month - 1]}: ${fmt.eur(t.match!.amount)} → ${fmt.eur(Math.abs(t.amount))}`)
      read.mutate()
    },
  })
  const diffCount = res ? res.transactions.filter((t) => DIFF.includes(t.status)).length + (res.unmatched_items?.length ?? 0) : 0

  const set = (id: number, patch: Partial<Choice>) => setChoices((c) => ({ ...c, [id]: { ...c[id], ...patch } }))
  const setNote = (id: number, patch: Partial<NoteChoice>) => setNotes((c) => ({ ...c, [id]: { ...c[id], ...patch } }))
  const noteable = Object.keys(notes).length
  const withCheck = filter === 'em_falta' || filter === 'registada' || filter === 'receitas'

  return (
    <div className="grid">
      <section className="card span-12">
        <h2>Importar extrato bancário</h2>
        <p className="hint">Lê os movimentos de um extrato em PDF e compara cada débito com as despesas já registadas na folha (mesmo valor, no mesmo mês ou — nos primeiros e últimos 7 dias — no mês ao lado; a nota com o dia “dd/mm” dá confiança alta). O PDF é lido em memória e não fica guardado.</p>
        <form className="form statement-form" onSubmit={(e) => { e.preventDefault(); read.mutate() }}>
          <div className="row-3">
            <Field label="Extrato (.pdf)"><input type="file" accept="application/pdf,.pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} required /></Field>
            <Field label="Palavra-passe (se tiver)"><input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="off" /></Field>
            <div className="form-actions bottom"><button type="submit" className="primary" disabled={!file || read.isPending}>{read.isPending ? 'A ler…' : 'Ler extrato'}</button></div>
          </div>
          <ErrorText error={read.error} />
        </form>
      </section>

      {res && <IncomeMoves key={res.transactions.filter((t) => t.income_move).map((t) => t.id).join(',')} ws={ws} res={res} cats={incomeCats} onDone={(msg) => { onDone(msg); read.mutate() }} />}
      {res && <StatementMonthEnd ws={ws} monthEnd={res.month_end ?? []} onDone={onDone} />}
      {res && (
        <section className="card span-12">
          <div className="card-head">
            <div>
              <h2>{res.transactions.length} movimentos · {new Date(res.period[0]).toLocaleDateString('pt-PT')} a {new Date(res.period[1]).toLocaleDateString('pt-PT')}</h2>
              <p className="hint">
                {(['em_falta', 'registada', 'receita', 'receita_registada', 'sem_separador', ...DIFF] as const)
                  .filter((k) => res.counts[k]).map((k) => `${STATUS[k].label}: ${res.counts[k]}`).join(' · ')}
              </p>
            </div>
            <Segmented value={filter} onChange={setFilter}
              options={[['em_falta', 'Em falta'], ['registada', 'Já registadas'], ['diferencas', `Diferenças${diffCount ? ` (${diffCount})` : ''}`], ['receitas', 'Receitas'], ['todas', 'Todas']]} />
          </div>
          {res.warnings.map((w) => <div key={w} className="notice">{w}</div>)}
          {filter !== 'registada' && noteable > 0 && (
            <div className="notice">
              {noteable} despesa(s) já registada(s) não têm descrição.{' '}
              <button className="link" onClick={() => setFilter('registada')}>Ver em “Já registadas”</button> para lhes juntar a descrição do extrato.
            </div>
          )}
          <div className="table-wrap">
            <table className="statement">
              <thead>
                <tr>
                  {withCheck && <th aria-label={filter === 'registada' ? 'Adicionar descrição' : 'Adicionar'} />}
                  <th>Data</th><th>Descrição</th><th className="num">Valor</th><th>Estado / destino</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((t) => <Row key={t.id} t={t} res={res} choice={choices[t.id]} noteChoice={notes[t.id]} withCheck={withCheck}
                  set={(p) => set(t.id, p)} setNote={(p) => setNote(t.id, p)}
                  income={filter === 'receitas' ? incomes[t.id] : undefined} setIncome={(p) => setIncome(t.id, p)} incomeCats={incomeCats}
                  onFix={() => fix.mutate(t)} fixing={fix.isPending && fix.variables?.id === t.id} />)}
                {!shown.length && <tr><td colSpan={5} className="empty">Nada nesta vista.</td></tr>}
              </tbody>
            </table>
          </div>
          <ErrorText error={apply.error} />
          <ErrorText error={saveNotes.error} />
          <ErrorText error={fix.error} />
          <ErrorText error={saveIncome.error} />
          {filter === 'diferencas' && <Unmatched items={res.unmatched_items ?? []} />}
          {filter === 'diferencas' ? (
            <p className="hint">Movimentos que só batem com a folha de outra forma: dividido por várias despesas do mês, compra com a devolução descontada, devolução registada como despesa negativa, ou valor próximo mas diferente (≤ 1 € ou 3 %). Só combina despesas do mesmo mês.</p>
          ) : filter === 'receitas' ? (
            <div className="form-actions">
              <span className="hint">Os créditos em falta entram em “Outras receitas” do mês como <code>valor+N("[Categoria] dd/mm descrição")</code>; os já registados recebem a categoria e a descrição. Vencimentos ficam como estão. A categoria fica memorizada para este ordenante.</span>
              <button className="primary" disabled={!incomeSel.length || saveIncome.isPending} onClick={() => saveIncome.mutate()}>
                {saveIncome.isPending ? 'A gravar…' : `Gravar ${incomeSel.length} receita(s)`}
              </button>
            </div>
          ) : filter === 'registada' ? (
            <div className="form-actions">
              <span className="hint">A descrição fica na própria despesa (<code>valor+N("dd/mm descrição")</code>), sem mudar valores nem totais. Confirma as de confiança baixa: com valores iguais, a associação pode não ser a certa.</span>
              <button className="primary" disabled={!toNote.length || saveNotes.isPending} onClick={() => saveNotes.mutate()}>
                {saveNotes.isPending ? 'A gravar…' : `Adicionar descrição a ${toNote.length} despesa(s)`}
              </button>
            </div>
          ) : (
          <div className="form-actions">
            <span className="hint">Cada despesa fica na folha como <code>valor+N("dd/mm descrição")</code>; a categoria escolhida é memorizada para este comerciante.</span>
            <button className="primary" disabled={!selected.length || apply.isPending} onClick={() => apply.mutate()}>
              {apply.isPending ? 'A gravar…' : `Adicionar ${selected.length} despesa(s) · ${fmt.eur(selected.reduce((a, t) => a - t.amount, 0))}`}
            </button>
          </div>
          )}
        </section>
      )}
    </div>
  )
}

type MoveChoice = { on: boolean; cat: string; note: string }

/** Credits registered in the sheet as a negative expense (−X in a category) that don't look like a
 *  shop refund: an MB Way from a friend, a reimbursement, a sale… Suggest moving them to income. */
function IncomeMoves({ ws, res, cats, onDone }: { ws: string; res: StatementResult; cats: string[]; onDone: (msg: string) => void }) {
  const qc = useQueryClient()
  const rows = res.transactions.filter((t) => t.income_move && t.match?.index != null)
  const [sel, setSel] = useState<Record<number, MoveChoice>>(() =>
    Object.fromEntries(rows.map((t) => [t.id, { on: true, cat: t.income_move!.income_category ?? '', note: t.income_move!.note }])))
  const pick = rows.filter((t) => sel[t.id]?.on)
  const move = useMutation({
    mutationFn: () => api.statementToIncome(ws, pick.map((t) => ({
      year: t.match!.year, month: t.match!.month, section: t.match!.section ?? 'regular', category: t.match!.category!,
      index: t.match!.index!, expected: t.match!.amount, note: sel[t.id].note.trim() || undefined,
      income_category: sel[t.id].cat || undefined, merchant: t.merchant,
    }))),
    onSuccess: async (r) => {
      await qc.invalidateQueries({ queryKey: qk.ws(ws) })
      onDone(`${r.moved.length} valor(es) passaram de despesa negativa para “Outras receitas” · total de despesas e de receitas sobem o mesmo, a poupança não muda`)
    },
  })
  if (!rows.length) return null
  const set = (id: number, p: Partial<MoveChoice>) => setSel((c) => ({ ...c, [id]: { ...c[id], ...p } }))
  return (
    <section className="card span-12 income-moves">
      <div className="card-head">
        <div>
          <h3>Despesas negativas que parecem receitas</h3>
          <p className="hint">
            Estes créditos estão na folha como despesa negativa, mas não são a devolução de uma compra no mesmo sítio (transferências de
            amigos, reembolsos do seguro, vendas…). Passá-los para “Outras receitas” mantém a poupança igual e deixa as despesas e as
            receitas com os valores reais.
          </p>
        </div>
      </div>
      <div className="table-wrap">
        <table className="statement">
          <thead><tr><th aria-label="Mover" /><th>Data</th><th>Descrição</th><th className="num">Valor</th><th>Na folha</th><th>Categoria de receita</th><th>Descrição na receita</th></tr></thead>
          <tbody>
            {rows.map((t) => {
              const c = sel[t.id] ?? { on: false, cat: '', note: '' }
              return (
                <tr key={t.id} className={c.on ? '' : 'muted'}>
                  <td><input type="checkbox" checked={c.on} onChange={(e) => set(t.id, { on: e.target.checked })} aria-label="Mover para receitas" /></td>
                  <td className="nowrap">{ddmm(t.date)}</td>
                  <td>{t.description}</td>
                  <td className="num">{fmt.eur(t.amount)}</td>
                  <td className="nowrap"><small>{t.match!.category} · {MONTH_SHORT[t.match!.month - 1]} {t.match!.year}: {fmt.eur(t.match!.amount)}</small></td>
                  <td>
                    <input list="income-move-cats" value={c.cat} onChange={(e) => set(t.id, { cat: e.target.value })} placeholder="ex.: Transferências" aria-label="Categoria de receita" />
                  </td>
                  <td><input value={c.note} onChange={(e) => set(t.id, { note: e.target.value })} maxLength={120} aria-label="Descrição" /></td>
                </tr>
              )
            })}
          </tbody>
        </table>
        <datalist id="income-move-cats">{[...new Set([...cats, 'Transferências', 'Reembolsos', 'Vendas'])].map((c) => <option key={c} value={c} />)}</datalist>
      </div>
      <ErrorText error={move.error} />
      <div className="form-actions">
        <span className="hint">Tira o <code>−X</code> da despesa e junta <code>X+N("[Categoria] descrição")</code> às “Outras receitas” do mesmo mês. Dá para desfazer.</span>
        <button className="primary" disabled={!pick.length || move.isPending} onClick={() => move.mutate()}>
          {move.isPending ? 'A mover…' : `Mover ${pick.length} para receitas · ${fmt.eur(pick.reduce((a, t) => a + t.amount, 0))}`}
        </button>
      </div>
    </section>
  )
}

const itemLabel = (i: { category?: string | null; amount: number }) => `${i.category} ${fmt.eur(i.amount)}`

function Unmatched({ items }: { items: StatementItem[] }) {
  if (!items.length) return <p className="hint">Todas as despesas da folha nestes meses têm um movimento no extrato.</p>
  return (
    <div className="unmatched">
      <h3>Na folha sem movimento neste extrato ({items.length})</h3>
      <p className="hint">Podem ter sido pagas por outra conta ou cartão, em dinheiro, ou ser parte de um movimento registado de outra forma.</p>
      <ul>
        {items.map((i) => (
          <li key={`${i.year}-${i.month}-${i.section}-${i.category}-${i.index}`}>
            <span className="muted">{MONTH_SHORT[i.month - 1]} {i.year}</span> · {i.category}{' '}
            <strong className="num">{fmt.eur(i.amount)}</strong>{i.note ? <small className="muted"> · {i.note}</small> : null}
          </li>
        ))}
      </ul>
    </div>
  )
}

function Row({ t, res, choice, noteChoice, withCheck, set, setNote, onFix, fixing, income, setIncome, incomeCats }: {
  t: StatementTx; res: StatementResult; choice?: Choice; noteChoice?: NoteChoice; withCheck: boolean
  set: (p: Partial<Choice>) => void; setNote: (p: Partial<NoteChoice>) => void; onFix: () => void; fixing: boolean
  income?: IncomeChoice; setIncome: (p: Partial<IncomeChoice>) => void; incomeCats: string[]
}) {
  const st = STATUS[t.status]
  const cats = res.categories[String(t.year)] ?? []
  return (
    <tr className={t.amount > 0 ? 'credit' : ''}>
      {withCheck && (
        <td>
          {choice && <input type="checkbox" checked={choice.on} onChange={(e) => set({ on: e.target.checked })} aria-label={`Adicionar ${t.description}`} />}
          {income && <input type="checkbox" checked={income.on} onChange={(e) => setIncome({ on: e.target.checked })} aria-label={`Gravar receita ${t.description}`} />}
          {noteChoice && <input type="checkbox" checked={noteChoice.on} onChange={(e) => setNote({ on: e.target.checked })} aria-label={`Adicionar descrição a ${t.description}`} />}
        </td>
      )}
      <td className="nowrap">{ddmm(t.date)}<small className="muted"> {t.year}</small></td>
      <td>
        <div className="desc">{t.description}</div>
        {t.hint && <div className="hint warn">{t.hint}</div>}
      </td>
      <td className={`num ${t.amount > 0 ? 'pos' : ''}`}>{fmt.eur(t.amount)}</td>
      <td>
        {income ? (
          <div className="dest">
            {t.status === 'receita_registada' && t.match && (
              <span><span className={`badge ${st.cls}`}>{st.label}</span> {MONTH_SHORT[t.match.month - 1]} {t.match.year}</span>
            )}
            <select value={income.cat} onChange={(e) => setIncome({ cat: e.target.value, on: true })} aria-label="Categoria da receita">
              <option value="">— sem categoria —</option>
              {[...new Set([...incomeCats, ...(income.cat ? [income.cat] : [])])].map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            {t.status === 'receita' && (
              <select value={income.month} onChange={(e) => setIncome({ month: Number(e.target.value) })} aria-label="Mês">
                {MONTH_SHORT.map((l, i) => <option key={l} value={i + 1}>{l}</option>)}
              </select>
            )}
            <input value={income.note} onChange={(e) => setIncome({ note: e.target.value, on: true })} aria-label="Descrição" maxLength={120} />
            {t.status === 'receita' && <small className="muted">{t.learned ? 'categoria memorizada' : 'não está nas receitas — marca para juntar às “Outras receitas”'}</small>}
          </div>
        ) : t.status === 'em_falta' && choice ? (
          <div className="dest">
            <select value={choice.cat} onChange={(e) => set({ cat: e.target.value, on: !!e.target.value })} aria-label="Categoria">
              <option value="">— escolher categoria —</option>
              {(['regular', 'temporaria'] as const).map((s) => (
                <optgroup key={s} label={s === 'regular' ? 'Regulares' : 'Temporárias'}>
                  {cats.filter((c) => c.section === s).map((c) => <option key={c.category} value={`${s}|${c.category}`}>{c.category}</option>)}
                </optgroup>
              ))}
            </select>
            <select value={choice.month} onChange={(e) => set({ month: Number(e.target.value) })} aria-label="Mês">
              {MONTH_SHORT.map((l, i) => <option key={l} value={i + 1}>{l}</option>)}
            </select>
            <input value={choice.note} onChange={(e) => set({ note: e.target.value })} aria-label="Nota" />
            {t.suggestion && <small className="muted">sugestão: {t.suggestion.source}</small>}
          </div>
        ) : DIFF.includes(t.status) ? (
          <span>
            <span className={`badge ${st.cls}`}>{st.label}</span>{' '}
            {t.status === 'dividida' && t.matches
              ? <>{t.matches.map(itemLabel).join(' + ')} · {MONTH_SHORT[t.matches[0].month - 1]}</>
              : t.match && <>{itemLabel(t.match)} · {MONTH_SHORT[t.match.month - 1]} {t.match.year}</>}
            {t.status === 'com_devolucao' && t.refund && <small className="muted"> · menos a devolução de {fmt.eur(t.refund.amount)} a {ddmm(t.refund.date)}</small>}
            {t.status === 'devolucao' && t.refund_of && <small className="muted"> · da compra de {fmt.eur(Math.abs(t.refund_of.amount))} a {ddmm(t.refund_of.date)}</small>}
            {t.status === 'devolucao_registada' && <small className="muted"> · registada como despesa negativa{t.income_move ? ' — parece uma receita (ver acima)' : ''}</small>}
            {t.status === 'valor_diferente' && t.diff != null && (
              <>
                <small className="warn"> · na folha {t.diff > 0 ? '+' : ''}{fmt.eur(t.diff)}</small>{' '}
                <button className="link" disabled={fixing} onClick={onFix}>{fixing ? 'A corrigir…' : `Corrigir para ${fmt.eur(Math.abs(t.amount))}`}</button>
              </>
            )}
          </span>
        ) : t.match ? (
          <span>
            <span className={`badge ${st.cls}`}>{st.label}</span>{' '}
            {t.match.category ?? t.match.kind}{t.match.who ? ` (${t.match.who})` : ''} · {MONTH_SHORT[t.match.month - 1]} {t.match.year}
            {t.match.note ? <small className="muted"> · {t.match.note}</small> : null}
            {t.confidence && t.confidence !== 'alta' && <small className={t.confidence === 'baixa' ? 'warn' : 'muted'}> · confiança {t.confidence}</small>}
            {noteChoice && withCheck && (
              <input className="note-input" value={noteChoice.note} onChange={(e) => setNote({ note: e.target.value, on: true })}
                aria-label="Descrição a adicionar" maxLength={120} />
            )}
          </span>
        ) : (
          <span>
            <span className={`badge ${st.cls}`}>{st.label}</span>{' '}
            {t.status === 'receita' && <small className="muted">não encontrada nas receitas — vê em “Receitas” para a juntar</small>}
            {t.status === 'sem_separador' && <small className="muted">não há “Despesas {String(t.year).slice(2)}” na folha</small>}
          </span>
        )}
      </td>
    </tr>
  )
}
