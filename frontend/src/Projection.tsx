import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { api, MONTH_SHORT, type Projection, type Timeline } from './api'
import { qk } from './queryKeys'
import { ErrorText, Field } from './ui'

const HORIZONS = [2035, 2040, 2045, 2050, 2060, 2070]

function useSaveProjection(ws: string, onDone?: () => void) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (p: Projection) => api.setProjection(ws, p),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: qk.ws(ws) }); onDone?.() },
  })
}

/** Quick "project until" select, next to the net-worth chart. */
export function ProjectionPicker({ ws, t, onSettings }: { ws: string; t: Timeline; onSettings?: () => void }) {
  const save = useSaveProjection(ws)
  const end = t.sheet_end?.year
  const until = t.projection.until && end && t.projection.until > end ? t.projection.until : null
  const options = [...new Set([...HORIZONS.filter((y) => !end || y > end), ...(until ? [until] : [])])].sort((a, b) => a - b)
  return (
    <div className="inline projection-pick">
      <label className="check-inline">Projetar até
        <select value={until ?? ''} disabled={save.isPending} aria-label="Projetar até"
          onChange={(e) => save.mutate({ ...t.projection, until: e.target.value ? Number(e.target.value) : null })}>
          {/* no sheet jargon: the end of the file's own projection, as a month («dez 2027», after «Projetar até») */}
          <option value="">{t.sheet_end ? `${MONTH_SHORT[t.sheet_end.month - 1]} ${t.sheet_end.year}` : 'sem projeção da app'}</option>
          {options.map((y) => <option key={y} value={y}>{y}</option>)}
        </select>
      </label>
      {onSettings && <button className="link" onClick={onSettings}>pressupostos</button>}
      <ErrorText error={save.error} />
    </div>
  )
}

const pct = (x: number) => String(Math.round(x * 1000) / 10).replace('.', ',')
const num = (s: string) => Number(s.replace(/\s|%/g, '').replace(',', '.'))

/** Definições › Projeção: horizon and the yearly assumptions after the end of the sheet. */
export function ProjectionSettings({ ws, onDone }: { ws: string; onDone: (msg: string) => void }) {
  const q = useQuery({ queryKey: qk.timeline(ws), queryFn: () => api.timeline(ws) })
  const [form, setForm] = useState<Record<string, string> | null>(null)
  const save = useSaveProjection(ws, () => { setForm(null); onDone('Projeção atualizada') })
  const t = q.data
  if (!t) return <section className="card span-12">{q.isLoading ? <div className="empty">A carregar…</div> : <ErrorText error={q.error} />}</section>
  const p = t.projection
  const end = t.sheet_end
  const f = form ?? {
    until: p.until ? String(p.until) : '', income_growth: pct(p.income_growth), expense_growth: pct(p.expense_growth),
    return_savings: pct(p.return_savings), return_investments: pct(p.return_investments),
  }
  const set = (k: string, v: string) => setForm({ ...f, [k]: v })
  const rates = ['income_growth', 'expense_growth', 'return_savings', 'return_investments'] as const
  const until = f.until.trim() ? num(f.until) : null
  const valid = (until == null || (Number.isInteger(until) && until >= 2000 && until <= 2100))
    && rates.every((k) => Number.isFinite(num(f[k])) && Math.abs(num(f[k])) <= 50)
  const extra = t.rows.filter((r) => r.extrapolated)
  const last = t.rows.at(-1)
  return (
    <section className="card span-12">
      <h2>Projeção</h2>
      <p className="hint">
        O Sumário projeta até {end ? `${MONTH_SHORT[end.month - 1]} ${end.year}` : 'à sua última linha'}. Daí em diante a app continua a projeção sozinha,
        sem escrever nada no ficheiro: os últimos 12 meses da folha repetem-se (receita e despesa de cada mês, reforços das contas)
        e a regra automática da poupança continua a funcionar. Os pressupostos abaixo aplicam-se só aos anos depois da folha.
      </p>
      <form className="form projection-form" onSubmit={(e) => {
        e.preventDefault()
        save.mutate({ until, ...Object.fromEntries(rates.map((k) => [k, num(f[k]) / 100])) } as Projection)
      }}>
        <div className="row-5">
          <Field label="Projetar até (ano)">
            <input type="number" min={2000} max={2100} value={f.until} placeholder={end ? `fim da folha (${end.year})` : ''} onChange={(e) => set('until', e.target.value)} />
          </Field>
          <Field label="Receita: subida por ano (%)"><input inputMode="decimal" autoComplete="off" value={f.income_growth} onChange={(e) => set('income_growth', e.target.value)} /></Field>
          <Field label="Despesa: subida por ano (%)"><input inputMode="decimal" autoComplete="off" value={f.expense_growth} onChange={(e) => set('expense_growth', e.target.value)} /></Field>
          <Field label="Rendimento da poupança (%/ano)"><input inputMode="decimal" autoComplete="off" value={f.return_savings} onChange={(e) => set('return_savings', e.target.value)} /></Field>
          <Field label="Rendimento do investimento (%/ano)"><input inputMode="decimal" autoComplete="off" value={f.return_investments} onChange={(e) => set('return_investments', e.target.value)} /></Field>
        </div>
        <ErrorText error={save.error} />
        <div className="form-actions">
          {form && <button type="button" onClick={() => setForm(null)}>Descartar</button>}
          <button type="submit" className="primary" disabled={!form || !valid || save.isPending}>{save.isPending ? 'A gravar…' : 'Guardar'}</button>
        </div>
      </form>
      <p className="hint" style={{ marginTop: 8 }}>
        {extra.length && last
          ? <>A app projeta mais {extra.length} meses, até {MONTH_SHORT[last.month - 1]} {last.year}. Os rendimentos somam-se ao que a folha já projeta (deixa 0 se a folha já conta com juros). A subida da receita e da despesa conta-se a partir do último ano da folha.</>
          : 'Sem projeção além da folha: escolhe um ano depois do fim do Sumário.'}
        {' '}Fica guardado no workspace, não no ficheiro.
      </p>
    </section>
  )
}
