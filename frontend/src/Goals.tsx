import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { api, fmt, MONTH_SHORT, type Goal, type GoalMetric, type GoalShown, type TimelineRow } from './api'
import { qk } from './queryKeys'
import { GoalPlanChart } from './charts'
import { goalField, goalPlan, type GoalPlan } from './goalPlan'
import { GOAL_STATE_BADGE, goalDateLabel, goalState, months, verdict, ymLabel } from './goalText'
import { Button } from './primitives/Button'
import { Badge } from './primitives/Feedback'
import { useConfirm } from './primitives/confirmContext'
import { EngineError } from './transport/errors'
import { ErrorText, Field, Segmented } from './ui'

const isConflict = (e: unknown) => e instanceof EngineError && e.code === 'conflict'
/** mensagens.md §3, `conflict`: the engine's own words, for a goal that left the list by itself. */
const CHANGED = 'Isto mudou entretanto. Mostramos agora a versão mais recente. Tenta outra vez.'
const shownOf = (g: Goal): GoalShown => ({ name: g.name, value: g.value, when: g.date, metric: g.metric, note: g.note })

export function GoalsPanel({ ws, goals, rows, today, startAdding = false }: {
  ws: string; goals: Goal[]; rows: TimelineRow[]; today: string
  /** arrived through «Adicionar objetivo» (#planear/objetivos/novo, #201): the form open, the focus in it */
  startAdding?: boolean
}) {
  const qc = useQueryClient()
  const ask = useConfirm()
  const [adding, setAdding] = useState(startAdding)
  const [editing, setEditing] = useState<number | null>(null)
  const [open, setOpen] = useState<number | null>(goals[0]?.row ?? null)
  // why the last thing asked for was not done: above the list, which can be long, so the focus goes there
  const [problem, setProblem] = useState<unknown>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { if (problem) heading.current?.focus() }, [problem])
  const refresh = () => qc.invalidateQueries({ queryKey: qk.ws(ws) })
  // a goal that changed in the meantime: the list is read again
  const refused = (e: unknown) => { setProblem(e); if (isConflict(e)) void refresh() }
  const del = useMutation({
    mutationFn: (g: Goal) => api.deleteGoal(ws, g.row, shownOf(g)),
    onSuccess: refresh,
    onError: refused,
  })
  const close = (row: number) => setEditing((now) => (now === row ? null : now))
  // the goal left the list under its open form (Desfazer in the top bar): say so, and forget its row, which may
  // hold another goal later
  if (editing != null && !goals.some((g) => g.row === editing)) {
    setEditing(null)
    setProblem(new Error(CHANGED))
  }
  const selected = goals.find((g) => g.row === open) ?? goals[0]
  const plans = new Map(goals.map((g) => [g.row, goalPlan(g, rows, today)]))
  return (
    <>
      <section className="card span-12">
        <div className="card-head">
          <div>
            <h2 ref={heading} tabIndex={-1}>Objetivos</h2>
            <p className="hint">Guardados no separador “Objetivos” do ficheiro. O ritmo é quanto o valor subiu em média nos últimos 12 meses.</p>
          </div>
          {adding
            ? <Button size="sm" onClick={() => { setAdding(false); setEditing(null) }}>Fechar</Button>
            : <Button size="sm" variant="primary" icon="plus" onClick={() => { setProblem(null); setAdding(true); setEditing(null) }}>Adicionar objetivo</Button>}
        </div>
        {problem ? <div role="alert"><ErrorText error={problem} /></div> : null}
        {adding && <GoalForm ws={ws} onDone={() => { setProblem(null); setAdding(false) }} autoFocus={startAdding} />}
        {goals.length === 0 && !adding && <div className="empty">Ainda não há objetivos. Por exemplo, «Entrada da casa: 60 000 € de poupança em 2028».</div>}
        <div className="goals">
          {goals.map((g) => {
            const p = plans.get(g.row)!
            const st = goalState(g, p)
            const v = verdict(g, p)
            if (editing === g.row) return (
              <div className="goal editing" key={g.row}>
                <GoalForm ws={ws} goal={g} onDone={() => { setProblem(null); close(g.row) }}
                  onConflict={(e) => { close(g.row); refused(e) }} />
              </div>
            )
            return (
              <div className={`goal${selected?.row === g.row ? ' selected' : ''}`} key={g.row} role="button" tabIndex={0}
                onClick={() => setOpen(g.row)} onKeyDown={(e) => e.key === 'Enter' && setOpen(g.row)}>
                <div className="goal-top">
                  <b>{g.name}</b>
                  <Badge {...GOAL_STATE_BADGE[st]}>{st}</Badge>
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
                  <button className="link" onClick={() => { setProblem(null); setEditing(g.row); setAdding(false) }}>Editar</button>
                  <button className="link danger" disabled={del.isPending} onClick={async () => {
                    setProblem(null)
                    if (await ask({ title: `Apagar o objetivo «${g.name}»?`, confirmLabel: 'Apagar objetivo', tone: 'danger' })) del.mutate(g)
                  }}>Apagar</button>
                </div>
              </div>
            )
          })}
        </div>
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
        {(() => { const st = goalState(g, p); return <Badge {...GOAL_STATE_BADGE[st]}>{st}</Badge> })()}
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

function GoalForm({ ws, goal: current, onDone, onConflict, autoFocus = false }: {
  ws: string; goal?: Goal; onDone: () => void; onConflict?: (e: unknown) => void; autoFocus?: boolean
}) {
  const qc = useQueryClient()
  // the goal the form was opened with: if the list is read again meanwhile, its row may hold another one, and what
  // is typed here is a change to this one
  const [goal] = useState(current)
  // arriving through «Adicionar objetivo» (#201): the focus on the first field once the form is mounted (not a
  // dialog, so not data-autofocus; the page's own heading focus does not run for this navigation)
  const first = useRef<HTMLInputElement>(null)
  useEffect(() => { if (autoFocus) first.current?.focus() }, [autoFocus])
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
      return goal ? api.updateGoal(ws, goal.row, { ...body, expected: shownOf(goal) }) : api.addGoal(ws, body)
    },
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: qk.ws(ws) }); onDone() },
    onError: (e) => { if (isConflict(e)) onConflict?.(e) },
  })
  return (
    <form className="form goal-form" onSubmit={(e) => { e.preventDefault(); mut.mutate() }} onClick={(e) => e.stopPropagation()}>
      <div className="row-3">
        <Field label="Nome"><input ref={first} value={name} onChange={(e) => setName(e.target.value)} required placeholder="ex.: Entrada da casa" /></Field>
        <Field label="Valor objetivo (€)"><input inputMode="decimal" autoComplete="off" value={value} onChange={(e) => setValue(e.target.value)} required /></Field>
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
