import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Fragment, useState } from 'react'
import type { AlertTarget } from './incomplete'
import { api, fmt, MONTH_SHORT, type IncomeHistory, type OtherIncomeItem } from './api'
import { qk } from './queryKeys'
import { IncomeYearsChart } from './charts'
import { IrsCheckCard, IrsSituationCard } from './IrsSituation'
import { useConfirm } from './primitives/confirmContext'
import { ErrorText } from './ui'
import { ItemDateInput } from './ItemDateInput'
import { dateClearedNote, dayMonth, inMonth, splitByDate } from './itemDates'

const UNCAT = 'Sem categoria'
const NO_DESC = '__sem_descricao__'

const num = (s: string) => {
  const n = Number(s.replace(/\s|€/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'))
  return s.trim() && Number.isFinite(n) ? n : null
}

function useHistory(ws: string) {
  return useQuery({ queryKey: qk.incomeHistory(ws), queryFn: () => api.incomeHistory(ws) })
}
const Loading = ({ error }: { error: unknown }) => (
  <section className="card span-12">{error ? <ErrorText error={error} /> : <div className="empty">A carregar…</div>}</section>
)

/** Receitas › Resumo: every year and the other income by category. */
export function IncomeHistoryCards({ ws }: { ws: string }) {
  const q = useHistory(ws)
  if (!q.data) return <Loading error={q.error} />
  return (
    <>
      <section className="card span-12">
        <h3>Receitas por ano</h3>
        <p className="hint">Vencimentos líquidos de cada pessoa e outras receitas, em todos os separadores “Receitas”. A parte às riscas é o que ainda está por receber ou é projeção.</p>
        <IncomeYearsChart h={q.data} title="Receitas por ano" />
      </section>
      <OtherByCategory h={q.data} />
    </>
  )
}

/** Receitas › Outras receitas: the items of the year, editable, with a category. */
export function OtherIncomePage({ ws, year, onDone, focus }: { ws: string; year: number; onDone: (msg: string) => void; focus?: AlertTarget | null }) {
  const q = useHistory(ws)
  if (!q.data) return <Loading error={q.error} />
  return <OtherIncomeYear ws={ws} h={q.data} year={year} onDone={onDone}
    initialFilter={focus === 'receitas_sem_categoria' ? UNCAT : focus === 'receitas_sem_descricao' ? NO_DESC : ''} />
}

/** Receitas › IRS: the situation over time and the check of every month. */
export function IrsPage({ ws, onDone }: { ws: string; onDone: (msg: string) => void }) {
  return (
    <>
      <IrsSituationCard ws={ws} onDone={onDone} />
      <IrsCheckCard ws={ws} onDone={onDone} />
    </>
  )
}

function OtherByCategory({ h }: { h: IncomeHistory }) {
  const years = h.years.filter((y) => Object.keys(y.other_by_category).length)
  const cats = [...new Set(years.flatMap((y) => Object.keys(y.other_by_category)))]
    .sort((a, b) => (a === UNCAT ? 1 : b === UNCAT ? -1 : a.localeCompare(b)))
  const uncat = h.items.filter((i) => !i.category).length
  return (
    <section className="card span-12">
      <h3>Outras receitas por categoria</h3>
      <p className="hint">
        Histórico do que entrou além dos vencimentos. A categoria fica na nota de cada valor na folha
        (<code>valor+N("[Categoria] descrição")</code>).{uncat ? ` ${uncat} valor(es) ainda sem categoria: categoriza-os abaixo ou em “Outras receitas” ou ao importar um extrato.` : ''}
      </p>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Categoria</th>{years.map((y) => <th key={y.year}>{y.year}</th>)}<th>Total</th></tr></thead>
          <tbody>
            {cats.map((c) => (
              <tr key={c}>
                <td className={c === UNCAT ? 'muted' : ''}>{c}</td>
                {years.map((y) => <td key={y.year}>{y.other_by_category[c] ? fmt.eur(y.other_by_category[c]) : <span className="muted">—</span>}</td>)}
                <td><b>{fmt.eur(years.reduce((a, y) => a + (y.other_by_category[c] ?? 0), 0))}</b></td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr><td>Total</td>{years.map((y) => <td key={y.year}>{fmt.eur(y.other.received + y.other.projected)}</td>)}
              <td>{fmt.eur(years.reduce((a, y) => a + y.other.received + y.other.projected, 0))}</td></tr>
          </tfoot>
        </table>
      </div>
    </section>
  )
}

/** `date` null: untouched (an edit keeps the item's date; the engine takes it away on a move out of its window) */
type Draft = { amount: string; category: string; note: string; month: number; date: string | null }

function OtherIncomeYear({ ws, h, year, onDone, initialFilter = '' }: { ws: string; h: IncomeHistory; year: number; onDone: (msg: string) => void; initialFilter?: string }) {
  const qc = useQueryClient()
  const ask = useConfirm()
  const items = h.items.filter((i) => i.year === year)
  const [editing, setEditing] = useState<string | null>(null)  // `${month}-${index}` or `new-${month}`
  const [draft, setDraft] = useState<Draft>({ amount: '', category: '', note: '', month: 1, date: '' })
  const [catFilter, setCatFilter] = useState<string>(initialFilter)
  const done = async (msg: string) => { await qc.invalidateQueries({ queryKey: qk.ws(ws) }); setEditing(null); onDone(msg) }
  const save = useMutation({
    mutationFn: (it: OtherIncomeItem | null) => {
      const amount = num(draft.amount)
      if (amount == null || amount === 0) throw new Error('Indica um valor diferente de 0')
      return it
        ? api.editOtherIncome(ws, { year, month: it.month, index: it.index, expected: it.amount, amount, note: draft.note, category: draft.category,
          ...(draft.date != null ? { date: draft.date || null } : {}),
          ...(draft.month !== it.month ? { to_year: year, to_month: draft.month } : {}) })
        : api.addOtherIncome(ws, { year, month: draft.month, amount, note: draft.note || undefined, category: draft.category || undefined, date: draft.date || undefined })
    },
    onSuccess: (r, it) => done((it ? 'Receita atualizada' : `Receita de ${draft.amount} € adicionada (${MONTH_SHORT[draft.month - 1]} ${year})`) + dateClearedNote(r)),
  })
  const del = useMutation({
    mutationFn: (it: OtherIncomeItem) => api.editOtherIncome(ws, { year, month: it.month, index: it.index, expected: it.amount, delete: true }),
    onSuccess: (_r, it) => done(`Receita de ${fmt.eur(it.amount)} apagada (${MONTH_SHORT[it.month - 1]} ${year})`),
  })
  const open = (key: string, d: Draft) => { setEditing(key); setDraft(d) }
  const shownItems = catFilter === NO_DESC ? items.filter((i) => !i.description) : catFilter ? items.filter((i) => (i.category ?? UNCAT) === catFilter) : items
  const cats = [...new Set([...h.categories, ...items.map((i) => i.category).filter((c): c is string => !!c)])]

  const editor = (it: OtherIncomeItem | null) => (
    <tr className="extras-tr"><td colSpan={5}>
      <div className="other-editor">
        <input inputMode="decimal" value={draft.amount} onChange={(e) => setDraft({ ...draft, amount: e.target.value })} placeholder="valor (€)" aria-label="Valor" autoFocus />
        <select value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value })} aria-label="Categoria">
          <option value="">— sem categoria —</option>
          {cats.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <input value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} placeholder="descrição (ex.: MB WAY de João)" aria-label="Descrição" maxLength={120} />
        <ItemDateInput year={year} month={draft.month} value={draft.date ?? it?.date ?? ''} onChange={(v) => setDraft({ ...draft, date: v })} label="Data (opcional)" />
        <select value={draft.month} onChange={(e) => {
          const month = Number(e.target.value)
          setDraft({ ...draft, month, date: draft.date && !inMonth(draft.date, year, month) ? (it ? null : '') : draft.date })
        }} aria-label="Mês">
          {MONTH_SHORT.map((l, i) => <option key={l} value={i + 1}>{l}</option>)}
        </select>
        <button type="button" onClick={() => setEditing(null)}>Cancelar</button>
        <button type="button" className="primary" disabled={save.isPending} onClick={() => save.mutate(it)}>{save.isPending ? 'A gravar…' : 'Gravar'}</button>
      </div>
      <ErrorText error={save.error} />
    </td></tr>
  )

  return (
    <section className="card span-12" ref={(el) => { if (el && initialFilter) el.scrollIntoView({ behavior: 'smooth' }) }}>
      <div className="card-head">
        <div>
          <h2>Outras receitas — {year}</h2>
          <p className="hint">Cada valor da linha “Outras receitas” da folha, mês a mês. Negativos são acertos (ex.: parte de uma transferência que foi passada a outra pessoa).</p>
        </div>
        <div className="inline">
          <select value={catFilter} onChange={(e) => setCatFilter(e.target.value)} aria-label="Filtrar categoria">
            <option value="">Todas as categorias</option>
            {[...cats, UNCAT].map((c) => <option key={c} value={c}>{c}</option>)}
            <option value={NO_DESC}>Sem descrição</option>
          </select>
          <button className="primary" onClick={() => open('new', { amount: '', category: '', note: '', date: '', month: Math.min(12, new Date(h.today).getFullYear() === year ? new Date(h.today).getMonth() + 1 : 1) })}>+ Outra receita</button>
        </div>
      </div>
      <ErrorText error={del.error} />
      <div className="table-wrap">
        <table className="other-income">
          <thead><tr><th>Mês</th><th className="num">Valor</th><th>Categoria</th><th>Descrição</th><th aria-label="Ações" /></tr></thead>
          <tbody>
            {editing === 'new' && editor(null)}
            {MONTH_SHORT.map((label, mi) => {
              const month = mi + 1
              // #189: by day, the undated ones after them
              const { dated, undated } = splitByDate(shownItems.filter((i) => i.month === month))
              const list = [...dated, ...undated]
              if (!list.length) return null
              const total = list.reduce((a, i) => a + i.amount, 0)
              return (
                <Fragment key={month}>
                  {list.map((it, k) => {
                    const key = `${month}-${it.index}`
                    return (
                      <Fragment key={key}>
                        <tr className={it.is_future ? 'future-row' : ''}>
                          <td>{k === 0 ? <><b>{label}</b> <small className="muted">{fmt.eur(total)}</small></> : ''}</td>
                          <td className={`num ${it.amount < 0 ? 'neg' : ''}`}>{fmt.eur(it.amount)}{it.expr !== String(it.amount) && /[-+*/]/.test(it.expr.slice(1)) ? <small className="muted"> ({it.expr})</small> : null}</td>
                          <td>{it.category
                            ? <span className="badge">{it.category}</span>
                            : <span className="muted">—</span>}</td>
                          <td>{it.date && <span className="muted num">{dayMonth(it.date)} </span>}{it.description ?? (it.date ? null : <span className="muted">—</span>)}</td>
                          <td className="nowrap">
                            <button className="link" onClick={() => open(key, { amount: String(it.amount).replace('.', ','), category: it.category ?? '', note: it.description ?? '', month, date: null })}>Editar</button>{' '}
                            <button className="link danger" disabled={del.isPending} onClick={async () => {
                              if (await ask({ title: 'Apagar esta receita?', body: `${fmt.eur(it.amount)} em ${label}.`, confirmLabel: 'Apagar receita', tone: 'danger' })) del.mutate(it)
                            }}>Apagar</button>
                          </td>
                        </tr>
                        {editing === key && editor(it)}
                      </Fragment>
                    )
                  })}
                </Fragment>
              )
            })}
            {!shownItems.length && editing !== 'new' && <tr><td colSpan={5} className="empty">Sem outras receitas em {year}{catFilter === NO_DESC ? ' sem descrição' : catFilter ? ` na categoria “${catFilter}”` : ''}.</td></tr>}
          </tbody>
          <tfoot>
            <tr><td>Total</td><td className="num">{fmt.eur(shownItems.reduce((a, i) => a + i.amount, 0))}</td><td colSpan={3} /></tr>
          </tfoot>
        </table>
      </div>
    </section>
  )
}
