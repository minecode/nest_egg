import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { api, fmt, MONTH_SHORT, type IrsBracket, type IrsCheckMonth, type IrsPeriod } from './api'
import { qk } from './queryKeys'
import { useConfirm } from './primitives/confirmContext'
import { ErrorText, Field } from './ui'

type Form = { id?: string; name: string; from: string; to: string; factor: string; exceptLast: boolean; copy: string }
type Brackets = { id: string; table: string; tables: IrsPeriod['tables'] }

/** 'YYYY-MM-DD' → 'YYYY-MM' (month inputs) and back: a window starts on the 1st and ends on the last day. */
const toMonth = (d: string | null | undefined) => (d ? d.slice(0, 7) : '')
const fromMonth = (m: string) => `${m}-01`
const toMonthEnd = (m: string) => {
  const [y, mo] = m.split('-').map(Number)
  return `${m}-${String(new Date(y, mo, 0).getDate()).padStart(2, '0')}`
}
const monthLabel = (d: string) => `${MONTH_SHORT[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`
const num = (s: string) => {
  const n = Number(s.replace(/\s|€|%/g, '').replace(',', '.'))
  return s.trim() && Number.isFinite(n) ? n : null
}

/** Definições › Tabelas de IRS: every period (official and the user's), editable, with the months it
 *  applies to; "Aplicar aos vencimentos" writes it into the payslips of that window. */
export function IrsTablesSettings({ ws, onDone }: { ws: string; onDone: (msg: string) => void }) {
  const qc = useQueryClient()
  const ask = useConfirm()
  const q = useQuery({ queryKey: qk.irsTables(ws), queryFn: () => api.irsTables(ws) })
  const check = useQuery({ queryKey: qk.irsCheck(ws), queryFn: () => api.irsCheck(ws) })
  const [form, setForm] = useState<Form | null>(null)
  const [brackets, setBrackets] = useState<Brackets | null>(null)
  const [applying, setApplying] = useState<string | null>(null)
  const m = useMutation({
    mutationFn: async ({ run }: { run: () => Promise<unknown>; msg: string }) => run(),
    onSuccess: async (_r, v) => { await qc.invalidateQueries({ queryKey: qk.ws(ws) }); setForm(null); setBrackets(null); setApplying(null); onDone(v.msg) },
  })
  const periods = Object.values(q.data ?? {}).sort((a, b) => b.effective_from.localeCompare(a.effective_from))
  const months = check.data?.months ?? []
  const usedBy = (id: string) => months.filter((c) => c.expected?.period === id)

  const submit = () => {
    const f = form!
    const factor = f.factor.trim() ? num(f.factor) : null
    const body = { name: f.name.trim(), effective_from: fromMonth(f.from), effective_to: f.to ? toMonthEnd(f.to) : null, factor, factor_except_last: !!factor && f.exceptLast }
    const p = f.id ? q.data![f.id] : null
    m.mutate({
      run: () => (f.id ? api.updateIrsPeriod(ws, f.id, { ...body, tables: p!.tables }) : api.addIrsPeriod(ws, { ...body, copy_from: f.copy })),
      msg: f.id ? `Tabela “${body.name}” atualizada (${monthLabel(body.effective_from)}${body.effective_to ? ` – ${monthLabel(body.effective_to)}` : ' em diante'})`
        : `Tabela “${body.name}” criada: aplica-se desde ${monthLabel(body.effective_from)}. Usa “Aplicar aos vencimentos” para a escrever na folha.`,
    })
  }
  const edit = (p: IrsPeriod) => { setBrackets(null); setForm({ id: p.id, name: p.name, from: toMonth(p.effective_from), to: toMonth(p.effective_to), factor: p.factor != null ? String(p.factor).replace('.', ',') : '', exceptLast: !!p.factor_except_last, copy: '' }) }
  const open = (p: IrsPeriod) => { setForm(null); setBrackets({ id: p.id, table: Object.keys(p.tables)[0], tables: structuredClone(p.tables) }) }

  return (
    <>
      <section className="card span-12">
        <div className="card-head">
          <div>
            <h2>Tabelas de retenção de IRS</h2>
            <p className="hint">
              Cada tabela aplica-se aos vencimentos de um intervalo de meses (o mês conta se a tabela estiver em vigor no dia 1; se houver duas, ganha
              a que começa mais tarde). As oficiais vêm dos despachos. Ao editar uma oficial fica uma cópia tua no lugar dela, e «Voltar à oficial» volta atrás.
              Depois de mudar uma tabela, <b>Aplicar aos vencimentos</b> escreve-a nos meses desse intervalo. Ficam guardadas no workspace, não no ficheiro;
              na folha fica o resultado (“tabela + acerto”).
            </p>
          </div>
          <button className="primary" onClick={() => { setBrackets(null); setForm({ name: '', from: new Date().toISOString().slice(0, 7), to: '', factor: '', exceptLast: false, copy: periods[0]?.id ?? '' }) }}>+ Nova tabela</button>
        </div>

        {form && (
          <form className="form period-form" onSubmit={(e) => { e.preventDefault(); submit() }}>
            <h3>{form.id ? `Editar “${form.name}”` : 'Nova tabela'}</h3>
            <div className="row-3">
              <Field label="Nome"><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="ex.: 2024 (Despacho …)" required /></Field>
              <Field label="Aplica-se desde"><input type="month" value={form.from} onChange={(e) => setForm({ ...form, from: e.target.value })} required /></Field>
              <Field label="Até (opcional)" hint="Vazio: até haver outra mais recente."><input type="month" value={form.to} min={form.from} onChange={(e) => setForm({ ...form, to: e.target.value })} /></Field>
            </div>
            <div className="row-2">
              {!form.id && (
                <Field label="Começar a partir de" hint="Os escalões são copiados; edita-os depois em “Escalões”.">
                  <select value={form.copy} onChange={(e) => setForm({ ...form, copy: e.target.value })}>
                    {periods.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </Field>
              )}
              <Field label="Fator sobre a retenção (opcional)" hint="ex.: 0,5 = metade da retenção calculada; vazio = escalões tal como estão.">
                <input inputMode="decimal" value={form.factor} onChange={(e) => setForm({ ...form, factor: e.target.value })} placeholder="1" />
                {form.factor.trim() && (
                  <label className="check-inline">
                    <input type="checkbox" checked={form.exceptLast} onChange={(e) => setForm({ ...form, exceptLast: e.target.checked })} />
                    Exceto no último escalão (como em novembro de 2026)
                  </label>
                )}
              </Field>
            </div>
            <div className="form-actions">
              <button type="button" onClick={() => setForm(null)}>Cancelar</button>
              <button type="submit" className="primary" disabled={!form.name.trim() || !form.from || (!!form.to && form.to < form.from) || m.isPending}>Guardar</button>
            </div>
          </form>
        )}

        <div className="table-wrap">
          <table className="periods">
            <thead><tr><th>Tabela</th><th>Aplica-se a</th><th>Fator</th><th>Vencimentos</th><th aria-label="Ações" /></tr></thead>
            <tbody>
              {periods.map((p) => {
                const used = usedBy(p.id)
                const off = used.filter((c) => c.status === 'arredondamento' || c.status === 'diferente').length
                return (
                  <tr key={p.id} className={applying === p.id || brackets?.id === p.id || form?.id === p.id ? 'selected' : ''}>
                    <td>
                      <b>{p.name}</b>{' '}
                      {p.overrides ? <span className="badge pending">oficial editada</span> : p.custom ? <span className="badge ok">tua</span> : <span className="badge">oficial</span>}
                      <div className="hint" title={p.source}>{p.source.split(' — ')[0]}</div>
                    </td>
                    <td className="nowrap">{monthLabel(p.effective_from)} → {p.effective_to ? monthLabel(p.effective_to) : 'em diante'}</td>
                    <td className="nowrap">{p.factor == null ? '—' : <>× {String(p.factor).replace('.', ',')}{p.factor_except_last && <div className="hint">exceto último escalão</div>}</>}</td>
                    <td className="nowrap">{used.length ? <>{used.length} mês(es){off ? <span className="badge pending" style={{ marginLeft: 6 }}>{off} por explicar</span> : null}</> : <span className="muted">—</span>}</td>
                    <td className="nowrap actions-cell">
                      <button className="link" onClick={() => edit(p)}>Editar</button>
                      <button className="link" onClick={() => open(p)}>Escalões</button>
                      <button className="link" disabled={!used.length} onClick={() => { setForm(null); setBrackets(null); setApplying(p.id) }}>Aplicar aos vencimentos</button>
                      {p.overrides
                        ? <button className="link danger" onClick={async () => {
                          if (await ask({ title: 'Voltar à tabela oficial?', body: `As tuas alterações à tabela «${p.name}» perdem-se.`, confirmLabel: 'Voltar à oficial', tone: 'danger' })) {
                            m.mutate({ run: () => api.deleteIrsPeriod(ws, p.id), msg: `Tabela «${p.name}» voltou à oficial` })
                          }
                        }}>Voltar à oficial</button>
                        : p.custom ? <button className="link danger" onClick={async () => {
                          if (await ask({ title: `Apagar a tabela «${p.name}»?`, confirmLabel: 'Apagar tabela', tone: 'danger' })) {
                            m.mutate({ run: () => api.deleteIrsPeriod(ws, p.id), msg: `Tabela «${p.name}» apagada` })
                          }
                        }}>Apagar</button> : null}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <ErrorText error={m.error || q.error} />
      </section>

      {applying && q.data?.[applying] && (
        <ApplyPanel ws={ws} p={q.data[applying]} months={usedBy(applying)}
          onClose={() => setApplying(null)} onDone={(msg) => { setApplying(null); onDone(msg) }} />
      )}
      {brackets && q.data?.[brackets.id] && (
        <BracketsEditor p={q.data[brackets.id]} b={brackets} setB={setBrackets} pending={m.isPending}
          onSave={(tables) => {
            const p = q.data![brackets.id]
            m.mutate({
              run: () => api.updateIrsPeriod(ws, p.id, { name: p.name, effective_from: p.effective_from, effective_to: p.effective_to, factor: p.factor, factor_except_last: p.factor_except_last, tables }),
              msg: `Escalões de “${p.name}” gravados${p.custom ? '' : ' (fica uma cópia tua da oficial)'} — usa “Aplicar aos vencimentos” para os escrever na folha`,
            })
          }} />
      )}
    </>
  )
}

function ApplyPanel({ ws, p, months, onClose, onDone }: {
  ws: string; p: IrsPeriod; months: IrsCheckMonth[]; onClose: () => void; onDone: (msg: string) => void
}) {
  const [today] = useState(() => new Date())  // when the panel opened
  const qc = useQueryClient()
  const [mode, setMode] = useState<'acerto' | 'tabela'>('acerto')
  const [futureTable, setFutureTable] = useState(true)
  const isFuture = (c: IrsCheckMonth) => c.year * 12 + c.month > today.getFullYear() * 12 + today.getMonth() + 1
  const item = (c: IrsCheckMonth) => ({ year: c.year, month: c.month, person_index: c.person_index, person: c.person })
  const past = months.filter((c) => !(futureTable && isFuture(c)))
  const future = months.filter((c) => futureTable && isFuture(c))
  const changes = (c: IrsCheckMonth, m: 'acerto' | 'tabela') => m === 'tabela' && !!c.diff
  const netChanges = [...past.filter((c) => changes(c, mode)), ...future.filter((c) => changes(c, 'tabela'))]
  const run = useMutation({
    mutationFn: async () => {
      if (past.length) await api.irsRecalc(ws, past.map(item), mode)
      if (future.length) await api.irsRecalc(ws, future.map(item), 'tabela')
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: qk.ws(ws) })
      onDone(`“${p.name}” aplicada a ${months.length} vencimento(s)${netChanges.length ? ` · ${netChanges.length} com retenção e líquido diferentes` : ' · valores da folha iguais'}`)
    },
  })
  const people = [...new Set(months.map((c) => c.person))]
  const first = months[0], last = months.at(-1)
  return (
    <section className="card span-12 apply-panel">
      <div className="card-head">
        <div>
          <h3>Aplicar “{p.name}” aos vencimentos</h3>
          <p className="hint">
            {months.length} vencimento(s) de {people.join(' e ')}{first && last ? `, ${MONTH_SHORT[first.month - 1]} ${first.year} – ${MONTH_SHORT[last.month - 1]} ${last.year}` : ''}.
            A taxa passa a ser a da tabela e a retenção fica escrita como “tabela + acerto”.
          </p>
        </div>
        <button className="icon" onClick={onClose} aria-label="Fechar">✕</button>
      </div>
      <div className="choice-list">
        <label className={mode === 'acerto' ? 'on' : ''}>
          <input type="radio" name="apply-mode" checked={mode === 'acerto'} onChange={() => setMode('acerto')} />
          <span><b>Manter os valores da folha</b> (recomendado para meses com recibo): a diferença para a tabela fica como acerto; retenção e líquido não mudam.</span>
        </label>
        <label className={mode === 'tabela' ? 'on' : ''}>
          <input type="radio" name="apply-mode" checked={mode === 'tabela'} onChange={() => setMode('tabela')} />
          <span><b>Usar a tabela</b>: a retenção passa a ser a da tabela (mais o acerto já registado) e o líquido acompanha.</span>
        </label>
        <label className="check-inline">
          <input type="checkbox" checked={futureTable} onChange={(e) => setFutureTable(e.target.checked)} />
          Meses futuros (projeção) usam sempre a tabela
        </label>
      </div>
      <p className={`hint${netChanges.length ? ' warn' : ''}`}>
        {netChanges.length
          ? `${netChanges.length} mês(es) mudam de retenção e de líquido: ${netChanges.slice(0, 6).map((c) => `${c.person.split(' ')[0]} ${MONTH_SHORT[c.month - 1]} ${c.year} (${c.diff! > 0 ? '+' : '−'}${fmt.eur(Math.abs(c.diff!))})`).join(', ')}${netChanges.length > 6 ? '…' : ''}.`
          : 'Nenhum valor da folha muda.'}
      </p>
      <ErrorText error={run.error} />
      <div className="form-actions">
        <button onClick={onClose}>Cancelar</button>
        <button className="primary" onClick={() => run.mutate()} disabled={run.isPending}>{run.isPending ? 'A aplicar…' : `Aplicar a ${months.length} vencimento(s)`}</button>
      </div>
    </section>
  )
}

function BracketsEditor({ p, b, setB, onSave, pending }: {
  p: IrsPeriod; b: Brackets; setB: (b: Brackets | null) => void; onSave: (t: IrsPeriod['tables']) => void; pending: boolean
}) {
  const rows = b.tables[b.table].brackets
  const setRows = (next: IrsBracket[]) => setB({ ...b, tables: { ...b.tables, [b.table]: { ...b.tables[b.table], brackets: next } } })
  const setRow = (i: number, patch: Partial<IrsBracket>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  const addRow = (i: number) => {
    const r = rows[i]
    const prev = i > 0 ? rows[i - 1].ate ?? 0 : 0
    const ate = r.ate == null ? Math.round(prev + 1000) : Math.round(((prev + r.ate) / 2) * 100) / 100
    setRows([...rows.slice(0, i), { ate, taxa: r.taxa, parcela: typeof r.parcela === 'number' ? r.parcela : 0, parcela_dependente: r.parcela_dependente ?? 0 }, ...rows.slice(i)])
  }
  return (
    <section className="card span-12">
      <div className="card-head">
        <div>
          <h3>Escalões — {p.name}</h3>
          <p className="hint">
            Remuneração mensal até · taxa marginal · parcela a abater (valor fixo, ou fórmula taxa × coef × (const − R) nos primeiros escalões) · por dependente.
            {!p.custom && ' Ao gravar fica uma cópia tua desta tabela oficial.'}
          </p>
        </div>
        <select value={b.table} onChange={(e) => setB({ ...b, table: e.target.value })} aria-label="Tabela">
          {Object.entries(b.tables).map(([id, t]) => <option key={id} value={id}>{id} — {t.name}</option>)}
        </select>
      </div>
      <div className="table-wrap">
        <table className="brackets" key={b.table}>
          <thead><tr><th>Até (€)</th><th>Taxa (%)</th><th>Parcela a abater (€)</th><th>Por dependente (€)</th><th aria-label="Ações" /></tr></thead>
          <tbody>
            {rows.map((r, i) => {
              const formula = typeof r.parcela === 'object' && r.parcela !== null ? r.parcela as { taxa: number; coef: number; const: number } : null
              return (
                <tr key={`${b.table}-${i}-${rows.length}`}>
                  <td>{r.ate == null ? <span className="muted">sem limite</span> : <input inputMode="decimal" defaultValue={String(r.ate).replace('.', ',')} aria-label="Até" onChange={(e) => { const v = num(e.target.value); if (v != null) setRow(i, { ate: v }) }} />}</td>
                  <td><input inputMode="decimal" defaultValue={String(Math.round(r.taxa * 10000) / 100).replace('.', ',')} aria-label="Taxa"
                    onChange={(e) => {
                      const v = num(e.target.value)
                      if (v == null) return
                      const t = v / 100
                      setRow(i, formula ? { taxa: t, parcela: { ...formula, taxa: t } } : { taxa: t })
                    }} /></td>
                  <td>{formula
                    ? <span className="hint">{fmt.pct2(formula.taxa)} × {formula.coef} × ({formula.const} − R)</span>
                    : <input inputMode="decimal" defaultValue={String(r.parcela ?? 0).replace('.', ',')} aria-label="Parcela" onChange={(e) => { const v = num(e.target.value); if (v != null) setRow(i, { parcela: v }) }} />}</td>
                  <td><input inputMode="decimal" defaultValue={String(r.parcela_dependente ?? 0).replace('.', ',')} aria-label="Por dependente" onChange={(e) => { const v = num(e.target.value); if (v != null) setRow(i, { parcela_dependente: v }) }} /></td>
                  <td className="nowrap">
                    <button className="link" onClick={() => addRow(i)} title="Inserir um escalão antes deste">+ escalão</button>{' '}
                    {r.ate != null && rows.length > 1 && <button className="link danger" onClick={() => setRows(rows.filter((_, j) => j !== i))}>Remover</button>}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <div className="form-actions">
        <button onClick={() => setB(null)}>Fechar</button>
        <button className="primary" onClick={() => onSave(b.tables)} disabled={pending}>Gravar escalões</button>
      </div>
    </section>
  )
}
