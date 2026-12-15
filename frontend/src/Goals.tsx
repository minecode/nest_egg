import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { api, fmt, MONTH_SHORT, type Goal, type GoalMetric, type TimelineRow } from './api'
import { GoalPlanChart, goalField, goalPlan, type GoalPlan } from './charts'
import { ErrorText, Field, Segmented } from './ui'

const months = (n: number) => `${n} ${n === 1 ? 'mês' : 'meses'}`
const ymLabel = (y: number, m: number) => `${MONTH_SHORT[m - 1]} ${y}`

/** The badge follows the verdict (pace of the last 12 months), so the two never disagree. */
export function goalBadge(g: Goal, p: GoalPlan) {
  if (p.current != null && p.current >= g.value) return { label: 'Atingido', icon: '✓', cls: 'ok' }
  if (p.monthsLeft <= 0) return { label: 'Prazo passou', icon: '✕', cls: 'bad' }
  const v = verdict(g, p)
  return v.tone === 'ok' ? { label: 'No caminho', icon: '↗', cls: 'ok' }
    : v.tone === 'pending' ? { label: 'Atrasado', icon: '!', cls: 'pending' } : { label: 'Fora do caminho', icon: '✕', cls: 'bad' }
}

export function goalDateLabel(g: Pick<Goal, 'target_date' | 'precision'>) {
  const d = new Date(g.target_date)
  if (g.precision === 'ano') return String(d.getFullYear())
  if (g.precision === 'mes') return `${MONTH_SHORT[d.getMonth()]} ${d.getFullYear()}`
  return d.toLocaleDateString('pt-PT')
}

/** The verdict in one line, and its tone: are we getting there in time? */
function verdict(g: Goal, p: GoalPlan): { tone: 'ok' | 'pending' | 'bad'; text: string } {
  if (p.current != null && p.current >= g.value) return { tone: 'ok', text: 'Objetivo atingido.' }
  if (p.monthsLeft <= 0) return { tone: 'bad', text: 'O prazo já passou.' }
  if (p.pace == null || p.pace <= 0) return { tone: 'bad', text: `Nos últimos 12 meses o valor não subiu: a este ritmo não chegas lá.` }
  if (p.paceEta && p.paceEtaDiff != null) {
    const when = ymLabel(p.paceEta.y, p.paceEta.m)
    if (p.paceEtaDiff <= 0) return { tone: 'ok', text: `Ao ritmo atual chegas lá em ${when}${p.paceEtaDiff < 0 ? `, ${months(-p.paceEtaDiff)} antes do prazo` : ', no prazo'}.` }
    return { tone: 'pending', text: `Ao ritmo atual só chegas lá em ${when}, ${months(p.paceEtaDiff)} depois do prazo. Faltam ${fmt.eur((p.needed ?? 0) - p.pace)}/mês.` }
  }
  return { tone: 'pending', text: 'Ao ritmo atual não chegas lá.' }
}

export function GoalsPanel({ ws, goals, rows, today }: { ws: string; goals: Goal[]; rows: TimelineRow[]; today: string }) {
  const qc = useQueryClient()
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<number | null>(null)
  const [open, setOpen] = useState<number | null>(goals[0]?.row ?? null)
  const del = useMutation({
    mutationFn: (row: number) => api.deleteGoal(ws, row),
    onSuccess: () => qc.invalidateQueries({ queryKey: [ws] }),
  })
  const selected = goals.find((g) => g.row === open) ?? goals[0]
  const plans = new Map(goals.map((g) => [g.row, goalPlan(g, rows, today)]))
  return (
    <>
      <section className="card span-12">
        <div className="card-head">
          <div>
            <h2>Objetivos</h2>
            <p className="hint">Guardados no separador “Objetivos” do ficheiro. O ritmo é quanto o valor subiu em média nos últimos 12 meses.</p>
          </div>
          <button onClick={() => { setAdding((a) => !a); setEditing(null) }}>{adding ? 'Fechar' : '+ Novo objetivo'}</button>
        </div>
        {adding && <GoalForm ws={ws} onDone={() => setAdding(false)} />}
        {goals.length === 0 && !adding && <div className="empty">Ainda não há objetivos. Ex.: “Entrada da casa — 60 000 € de poupança em 2028”.</div>}
        <div className="goals">
          {goals.map((g) => {
            const p = plans.get(g.row)!
            const st = goalBadge(g, p)
            const v = verdict(g, p)
            if (editing === g.row) return (
              <div className="goal editing" key={g.row}>
                <GoalForm ws={ws} goal={g} onDone={() => setEditing(null)} />
              </div>
            )
            return (
              <div className={`goal${selected?.row === g.row ? ' selected' : ''}`} key={g.row} role="button" tabIndex={0}
                onClick={() => setOpen(g.row)} onKeyDown={(e) => e.key === 'Enter' && setOpen(g.row)}>
                <div className="goal-top">
                  <b>{g.name}</b>
                  <span className={`badge ${st.cls}`}>{st.icon} {st.label}</span>
                </div>
                <div className="goal-amount">
                  <span className="now">{fmt.eur(p.current)}</span>
                  <span className="muted"> de {fmt.eur(g.value)}</span>
                </div>
                <div className="bar-track goal-bar" title={`${fmt.pct(g.progress)} do objetivo`}>
                  <div className="bar-fill" style={{ width: `${Math.min(1, g.progress ?? 0) * 100}%`, background: 'var(--series-1)' }} />
                </div>
                <div className="hint">{g.metric_label} · até {goalDateLabel(g)}{g.note ? ` · ${g.note}` : ''}</div>
                <p className={`goal-verdict ${v.tone}`}>{v.text}</p>
                <div className="goal-actions" onClick={(e) => e.stopPropagation()}>
                  <button className="link" onClick={() => { setEditing(g.row); setAdding(false) }}>Editar</button>
                  <button className="link danger" onClick={() => confirm(`Apagar o objetivo “${g.name}”?`) && del.mutate(g.row)}>Apagar</button>
                </div>
              </div>
            )
          })}
        </div>
        <ErrorText error={del.error} />
      </section>
      {selected && <GoalDetail g={selected} p={plans.get(selected.row)!} rows={rows} today={today} />}
    </>
  )
}

/** One goal opened: the numbers that matter and the path to it from where things are today. */
function GoalDetail({ g, p, rows, today }: { g: Goal; p: GoalPlan; rows: TimelineRow[]; today: string }) {
  const v = verdict(g, p)
  const sheetEta = p.sheetEta ? ymLabel(p.sheetEta.y, p.sheetEta.m) : null
  return (
    <section className="card span-12 goal-detail">
      <div className="card-head">
        <div>
          <h2>{g.name}</h2>
          <p className="hint">{fmt.eur(g.value)} de {g.metric_label.toLowerCase()} até {goalDateLabel(g)}.</p>
        </div>
        {(() => { const b = goalBadge(g, p); return <span className={`badge ${b.cls}`}>{b.icon} {b.label}</span> })()}
      </div>
      <div className="goal-figures">
        <div><span className="k">Hoje</span><b>{fmt.eur(p.current)}</b><small>{fmt.pct(g.progress)} do objetivo</small></div>
        <div><span className="k">Falta</span><b>{fmt.eur(p.missing)}</b><small>{p.monthsLeft > 0 ? `em ${months(p.monthsLeft)}` : 'prazo passou'}</small></div>
        <div><span className="k">Precisas de juntar</span><b>{p.needed != null ? `${fmt.eur(p.needed)}/mês` : '—'}</b><small>daqui até ao prazo</small></div>
        <div><span className="k">Estás a juntar</span><b className={p.pace != null && p.needed != null ? (p.pace >= p.needed ? 'up' : 'down') : ''}>{p.pace != null ? `${fmt.eur(p.pace)}/mês` : '—'}</b><small>média dos últimos 12 meses</small></div>
        <div><span className="k">Chegas lá</span><b>{p.paceEta ? ymLabel(p.paceEta.y, p.paceEta.m) : '—'}</b><small>{sheetEta ? `pela projeção: ${sheetEta}` : 'a projeção não chega lá'}</small></div>
      </div>
      <p className={`goal-verdict big ${v.tone}`}>{v.text}</p>
      <GoalPlanChart g={g} rows={rows} today={today} field={goalField(g.metric)} />
    </section>
  )
}

function splitWhen(g?: Goal): { precision: 'ano' | 'mes' | 'dia'; y: string; m: string; d: string } {
  if (!g) return { precision: 'mes', y: String(new Date().getFullYear() + 1), m: '12', d: '' }
  const [y, m] = g.target_date.split('-')
  return { precision: g.precision, y, m: String(Number(m)), d: g.precision === 'dia' ? g.target_date : '' }
}

function GoalForm({ ws, goal, onDone }: { ws: string; goal?: Goal; onDone: () => void }) {
  const qc = useQueryClient()
  const w = splitWhen(goal)
  const [name, setName] = useState(goal?.name ?? '')
  const [value, setValue] = useState(goal ? String(goal.value).replace('.', ',') : '')
  const [precision, setPrecision] = useState<'ano' | 'mes' | 'dia'>(w.precision)
  const [y, setY] = useState(w.y)
  const [m, setM] = useState(w.m)
  const [d, setD] = useState(w.d)
  const [metric, setMetric] = useState<GoalMetric>(goal?.metric ?? 'total')
  const [note, setNote] = useState(goal?.note ?? '')
  const when = precision === 'ano' ? y : precision === 'mes' ? `${y}-${m.padStart(2, '0')}` : d
  const mut = useMutation({
    mutationFn: () => {
      const body = { name, value: Number(value.replace(/\s/g, '').replace(',', '.')), when, metric, note: note || undefined }
      return goal ? api.updateGoal(ws, goal.row, body) : api.addGoal(ws, body)
    },
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: [ws] }); onDone() },
  })
  return (
    <form className="form goal-form" onSubmit={(e) => { e.preventDefault(); mut.mutate() }} onClick={(e) => e.stopPropagation()}>
      <div className="row-3">
        <Field label="Nome"><input value={name} onChange={(e) => setName(e.target.value)} required placeholder="ex.: Entrada da casa" /></Field>
        <Field label="Valor objetivo (€)"><input inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} required /></Field>
        <Field label="Medido em">
          <select value={metric} onChange={(e) => setMetric(e.target.value as GoalMetric)}>
            <option value="total">Património total</option>
            <option value="poupanca">Poupança</option>
            <option value="investimento">Investimento</option>
            <option value="disponivel">Disponível</option>
            <option value="outras_contas">Outras contas</option>
          </select>
        </Field>
      </div>
      <div className="row-3">
        <Field label="Prazo">
          <Segmented value={precision} onChange={setPrecision} options={[['ano', 'Ano'], ['mes', 'Ano e mês'], ['dia', 'Data']]} />
        </Field>
        {precision === 'dia' ? (
          <Field label="Data"><input type="date" value={d} onChange={(e) => setD(e.target.value)} required /></Field>
        ) : (
          <Field label="Ano"><input type="number" value={y} onChange={(e) => setY(e.target.value)} required /></Field>
        )}
        {precision === 'mes' && (
          <Field label="Mês">
            <select value={m} onChange={(e) => setM(e.target.value)}>
              {MONTH_SHORT.map((l, i) => <option key={l} value={String(i + 1)}>{l}</option>)}
            </select>
          </Field>
        )}
      </div>
      <Field label="Nota (opcional)"><input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      <ErrorText error={mut.error} />
      <div className="form-actions">
        {goal && <button type="button" onClick={onDone}>Cancelar</button>}
        <button type="submit" className="primary" disabled={mut.isPending || !name || !value || !when}>{goal ? 'Guardar alterações' : 'Guardar objetivo'}</button>
      </div>
    </form>
  )
}
