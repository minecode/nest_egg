import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { api, fmt, MONTH_SHORT, type IrsCheckMonth, type IrsSituation, type Situacao } from './api'
import { ErrorText } from './ui'

export const SITUACAO_LABEL: Record<Situacao, string> = {
  nao_casado: 'Não casado(a)',
  casado_dois_titulares: 'Casado(a), dois titulares',
  casado_unico_titular: 'Casado(a), único titular',
}
const SHORT: Record<Situacao, string> = { nao_casado: 'Não casado', casado_dois_titulares: 'Casado 2 tit.', casado_unico_titular: 'Casado 1 tit.' }

/** Short label of a situation: "Casado 2 tit. · 1 dep. · T. I". */
export function situationShort(s: Pick<IrsSituation, 'situacao' | 'dependentes' | 'deficiencia'> & { table?: string }) {
  return `${SHORT[s.situacao]}${s.dependentes ? ` · ${s.dependentes} dep.` : ''}${s.deficiencia ? ' · def.' : ''}${s.table ? ` · T. ${s.table}` : ''}`
}

/** The situation of `person` in force in (year, month). */
export function situationAt(entries: IrsSituation[], person: string, year: number, month: number) {
  return entries.filter((e) => e.person === person && e.year * 12 + e.month <= year * 12 + month)
    .sort((a, b) => a.year * 12 + a.month - (b.year * 12 + b.month)).at(-1) ?? null
}

type Row = IrsSituation & { key: number }
let seq = 0

/** Receitas tab: the household's IRS situation over time (tab "Situação IRS"), one row per change. */
export function IrsSituationCard({ ws, onDone }: { ws: string; onDone: (msg: string) => void }) {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: [ws, 'irs-situation'], queryFn: () => api.irsSituation(ws) })
  const [rows, setRows] = useState<Row[] | null>(null)
  const save = useMutation({
    mutationFn: (r: Row[]) => api.setIrsSituation(ws, r.map(({ key: _k, row: _r, table: _t, ...e }) => e)),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: [ws] }); setRows(null); onDone('Situação IRS gravada no separador “Situação IRS”') },
  })
  if (!q.data) return <section className="card span-12">{q.isLoading ? <div className="empty">A carregar…</div> : <ErrorText error={q.error} />}</section>
  const people = q.data.people
  const list: Row[] = rows ?? q.data.entries.map((e) => ({ ...e, key: ++seq }))
  const edit = (k: number, patch: Partial<IrsSituation>) => setRows(list.map((r) => (r.key === k ? { ...r, ...patch } : r)))
  const now = new Date()
  const add = () => setRows([...list, { key: ++seq, year: now.getFullYear(), month: now.getMonth() + 1, person: people[0] ?? '', situacao: 'nao_casado',
    dependentes: 0, dependentes_deficiencia: 0, deficiencia: false, conjuge_deficiencia: false, note: '' }])
  const sorted = [...list].sort((a, b) => a.person.localeCompare(b.person) || a.year * 12 + a.month - (b.year * 12 + b.month))
  const dup = new Set(sorted.filter((r, i) => sorted.findIndex((x) => x.person === r.person && x.year === r.year && x.month === r.month) !== i).map((r) => r.key))
  return (
    <section className="card span-12">
      <div className="card-head">
        <div>
          <h2>Situação familiar (IRS)</h2>
          <p className="hint">Uma linha por alteração: vale desde esse mês até à alteração seguinte da mesma pessoa. O IRS de cada mês (vencimento, verificação) usa a situação em vigor nesse mês. Fica no separador “Situação IRS” da folha, com a tabela de retenção calculada por fórmula.</p>
        </div>
        <div className="inline">
          {rows && <button onClick={() => setRows(null)} disabled={save.isPending}>Descartar</button>}
          <button onClick={add}>+ Alteração</button>
          <button className="primary" disabled={!rows || dup.size > 0 || save.isPending} onClick={() => save.mutate(sorted)}>{save.isPending ? 'A gravar…' : 'Gravar'}</button>
        </div>
      </div>
      <ErrorText error={save.error || (dup.size ? new Error('Há duas alterações da mesma pessoa no mesmo mês') : null)} />
      <div className="table-wrap">
        <table className="situation">
          <thead><tr><th>Desde</th><th>Pessoa</th><th>Situação</th><th>Dependentes</th><th>c/ deficiência</th><th>Titular c/ def.</th><th>Cônjuge c/ def.</th><th>Tabela</th><th>Nota</th><th aria-label="Ações" /></tr></thead>
          <tbody>
            {sorted.map((r) => (
              <tr key={r.key} className={dup.has(r.key) ? 'dirty' : ''}>
                <td className="nowrap">
                  <select value={r.month} onChange={(e) => edit(r.key, { month: Number(e.target.value) })} aria-label="Mês">
                    {MONTH_SHORT.map((l, i) => <option key={l} value={i + 1}>{l}</option>)}
                  </select>{' '}
                  <input type="number" value={r.year} min={2000} max={2100} style={{ width: 80 }} onChange={(e) => edit(r.key, { year: Number(e.target.value) })} aria-label="Ano" />
                </td>
                <td><select value={r.person} onChange={(e) => edit(r.key, { person: e.target.value })} aria-label="Pessoa">{people.map((p) => <option key={p}>{p}</option>)}</select></td>
                <td>
                  <select value={r.situacao} onChange={(e) => edit(r.key, { situacao: e.target.value as Situacao })} aria-label="Situação">
                    {(Object.keys(SITUACAO_LABEL) as Situacao[]).map((k) => <option key={k} value={k}>{SITUACAO_LABEL[k]}</option>)}
                  </select>
                </td>
                <td><input type="number" min={0} value={r.dependentes} style={{ width: 64 }} onChange={(e) => edit(r.key, { dependentes: Math.max(0, Number(e.target.value)) })} aria-label="Dependentes" /></td>
                <td><input type="number" min={0} max={r.dependentes} value={r.dependentes_deficiencia} style={{ width: 64 }} disabled={!r.dependentes} onChange={(e) => edit(r.key, { dependentes_deficiencia: Math.max(0, Number(e.target.value)) })} aria-label="Dependentes com deficiência" /></td>
                <td><input type="checkbox" checked={r.deficiencia} onChange={(e) => edit(r.key, { deficiencia: e.target.checked })} aria-label="Titular com deficiência" /></td>
                <td><input type="checkbox" checked={r.conjuge_deficiencia} disabled={r.situacao !== 'casado_unico_titular'} onChange={(e) => edit(r.key, { conjuge_deficiencia: e.target.checked })} aria-label="Cônjuge com deficiência" /></td>
                <td className="muted">{rows ? '…' : r.table}</td>
                <td><input value={r.note ?? ''} onChange={(e) => edit(r.key, { note: e.target.value })} aria-label="Nota" style={{ width: 180, textAlign: 'left' }} /></td>
                <td><button className="link danger" onClick={() => setRows(list.filter((x) => x.key !== r.key))}>Remover</button></td>
              </tr>
            ))}
            {!sorted.length && <tr><td colSpan={10} className="empty">Sem situação registada — o IRS usa as opções do formulário do vencimento.</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  )
}

const signed = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${fmt.eur(Math.abs(v))}`

/** Months whose withholding in the sheet differs from the one the tables give for the situation in
 *  force. The difference is either recorded as an adjustment (the sheet has the payslip's amount)
 *  or removed by using the tables' amount. */
export function IrsCheckCard({ ws, onDone }: { ws: string; onDone: (msg: string) => void }) {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: [ws, 'irs-check'], queryFn: () => api.irsCheck(ws) })
  const [show, setShow] = useState<'pendentes' | 'acertos'>('pendentes')
  const fix = useMutation({
    mutationFn: ({ items, mode, acerto }: { items: IrsCheckMonth[]; mode: 'acerto' | 'tabela'; acerto?: number }) =>
      api.irsRecalc(ws, items.map((m) => ({ year: m.year, month: m.month, person_index: m.person_index, person: m.person, acerto })), mode),
    onSuccess: async (r, v) => {
      await qc.invalidateQueries({ queryKey: [ws] })
      onDone(v.mode === 'acerto'
        ? `Acerto registado em ${r.recalculated_months.length} mês(es): a retenção e o líquido ficaram iguais`
        : `${r.recalculated_months.length} mês(es) com a retenção da tabela; o líquido acompanha`)
    },
  })
  if (!q.data) return <section className="card span-12">{q.isLoading ? <div className="empty">A carregar…</div> : <ErrorText error={q.error} />}</section>
  const ms = q.data.months
  const count = (st: IrsCheckMonth['status']) => ms.filter((m) => m.status === st).length
  const pending = ms.filter((m) => m.status === 'diferente' || m.status === 'arredondamento')
  const rounding = ms.filter((m) => m.status === 'arredondamento')
  const shown = show === 'acertos' ? ms.filter((m) => m.status === 'acerto') : pending
  const from = q.data.first_official
  return (
    <section className="card span-12">
      <div className="card-head">
        <div>
          <h2>Verificação do IRS</h2>
          <p className="hint">
            Compara a retenção de cada mês na folha com a das tabelas em vigor nesse mês (Definições → Tabelas de IRS) para a situação
            dessa altura. Há tabelas desde {MONTH_SHORT[Number(from.slice(5, 7)) - 1]} {from.slice(0, 4)}.
            Quando o recibo não bate com a tabela, <b>regista o acerto</b>: a retenção fica escrita como “tabela + acerto”
            (ex.: <code>=-(816+SUM(-1+N("Acerto IRS")))</code>) e o valor e o líquido não mudam.
            <b> Usar a tabela</b> troca a retenção pela da tabela e o líquido acompanha.
          </p>
        </div>
        <button className="primary" disabled={!rounding.length || fix.isPending} onClick={() => fix.mutate({ items: rounding, mode: 'acerto' })}
          title="Para os meses com diferença até 1 €">
          {fix.isPending ? 'A gravar…' : `Registar ${rounding.length} acerto(s) de arredondamento`}
        </button>
      </div>
      <p className="goal-verdict">
        <span className="badge ok">✓ {count('ok')} iguais à tabela</span>
        {count('acerto') > 0 && <button className={`badge badge-btn ok${show === 'acertos' ? ' on' : ''}`} onClick={() => setShow(show === 'acertos' ? 'pendentes' : 'acertos')}>± {count('acerto')} com acerto {show === 'acertos' ? '— esconder' : '— ver'}</button>}
        {rounding.length > 0 && <span className="badge pending">{rounding.length} com diferença ≤ 1 €</span>}
        {count('diferente') > 0 && <span className="badge bad">⚠ {count('diferente')} diferentes</span>}
        {count('sem_tabela') > 0 && <span className="muted">{count('sem_tabela')} sem tabela (cria uma em Definições → Tabelas de IRS)</span>}
        {count('sem_situacao') > 0 && <span className="badge pending">{count('sem_situacao')} sem situação registada</span>}
      </p>
      <ErrorText error={fix.error} />
      {shown.length > 0 ? (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Mês</th><th>Pessoa</th><th>Situação</th><th>Tabela</th><th>Folha</th><th>Acerto</th><th>Por explicar</th><th aria-label="Ações" /></tr></thead>
            <tbody>
              {shown.map((m) => (
                <tr key={`${m.year}-${m.month}-${m.person}`}>
                  <td>{MONTH_SHORT[m.month - 1]} {m.year}</td>
                  <td>{m.person}</td>
                  <td className="muted">{m.situation ? situationShort(m.situation) : '—'}</td>
                  <td title={m.expected ? `Período ${m.expected.period} · taxa ${fmt.pct2(m.expected.taxa)}` : undefined}>{fmt.eur(m.expected?.retencao)}</td>
                  <td>{fmt.eur(m.sheet.retencao)}</td>
                  <td>{m.acerto ? <span className="badge" title={m.acerto_note ?? undefined}>{signed(m.acerto)}</span> : <span className="muted">—</span>}</td>
                  <td>{m.diff ? <span className={`badge ${m.status === 'diferente' ? 'bad' : 'pending'}`}>{signed(m.diff)}</span> : <span className="muted">—</span>}</td>
                  <td className="nowrap">
                    {m.diff ? <button className="link" disabled={fix.isPending} onClick={() => fix.mutate({ items: [m], mode: 'acerto' })}
                      title={`A retenção fica ${fmt.eur(m.expected?.retencao)} ${signed(m.suggested_acerto ?? 0)} = ${fmt.eur(m.sheet.retencao)}`}>Registar acerto</button> : null}{' '}
                    {m.acerto
                      ? <button className="link danger" disabled={fix.isPending} onClick={() => fix.mutate({ items: [m], mode: 'tabela', acerto: 0 })}
                        title="A retenção passa a ser só a da tabela; o líquido acompanha">Remover acerto</button>
                      : <button className="link" disabled={fix.isPending} onClick={() => fix.mutate({ items: [m], mode: 'tabela' })}
                        title="A retenção passa a ser a da tabela; o líquido acompanha">Usar a tabela</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <div className="empty">Nada por explicar: todos os meses com tabela batem certo (ou têm o acerto registado).</div>}
    </section>
  )
}
