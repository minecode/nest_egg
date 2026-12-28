import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { api, fmt, type SalaryExtra } from './api'
import { qk } from './queryKeys'
import { fromRows, toRows, type ExtraRow } from './salaryExtraRows'
import { AmountInput } from './primitives/AmountInput'
import { ErrorText } from './ui'

const SUGGESTIONS = ['Subsídio de refeição', 'Subsídio de férias', 'Subsídio de Natal', 'Prémio', 'Horas extra', 'Acerto']

/** List editor for the extra amounts of a payslip (subsídios, prémios, acertos). */
export function ExtrasList({ rows, onChange }: { rows: ExtraRow[]; onChange: (rows: ExtraRow[]) => void }) {
  const set = (i: number, patch: Partial<ExtraRow>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  return (
    <div className="extras-list">
      {rows.map((r, i) => (
        <div className="extras-row" key={i}>
          <AmountInput value={r.amount} placeholder="0,00" aria-label="Valor (€)" signName={r.note.trim() || undefined} onTextChange={(amount) => set(i, { amount })} />
          <input list="extra-suggestions" value={r.note} placeholder="Descrição (ex.: Subsídio de refeição)" aria-label="Descrição" onChange={(e) => set(i, { note: e.target.value })} />
          <button type="button" className="link" onClick={() => onChange(rows.filter((_, j) => j !== i))} aria-label="Remover">Remover</button>
        </div>
      ))}
      <datalist id="extra-suggestions">{SUGGESTIONS.map((s) => <option key={s} value={s} />)}</datalist>
      <button type="button" className="link" onClick={() => onChange([...rows, { amount: '', note: '' }])}>+ Adicionar valor extra</button>
    </div>
  )
}

/** Inline editor shown under a payslip row: saves straight into the net-salary formula. */
export function ExtrasEditor({ ws, year, month, personIndex, person, items, onClose, onDone }: {
  ws: string; year: number; month: number; personIndex: number; person: string; items: SalaryExtra[]
  onClose: () => void; onDone: (msg: string) => void
}) {
  const qc = useQueryClient()
  const [rows, setRows] = useState<ExtraRow[]>(items.length ? toRows(items) : [{ amount: '', note: '' }])
  const total = fromRows(rows).reduce((a, r) => a + r.amount, 0)
  const m = useMutation({
    mutationFn: () => api.setSalaryExtras(ws, { year, month, person_index: personIndex, extras: fromRows(rows) }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: qk.ws(ws) })
      onDone(`${person}: outros valores do recibo gravados (${fmt.eur(total)})`)
      onClose()
    },
  })
  return (
    <div className="extras-editor">
      <p className="hint">Valores líquidos somados ao vencimento: subsídios, prémios, acertos. Para um desconto, usa um valor negativo.</p>
      <ExtrasList rows={rows} onChange={setRows} />
      <ErrorText error={m.error} />
      <div className="form-actions">
        <span className="muted">Total: <b>{fmt.eur(total)}</b></span>
        <button type="button" onClick={onClose}>Cancelar</button>
        <button type="button" className="primary" disabled={m.isPending} onClick={() => m.mutate()}>{m.isPending ? 'A gravar…' : 'Gravar'}</button>
      </div>
    </div>
  )
}
