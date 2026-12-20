import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { api, fmt, MONTH_SHORT, type IrsCheckMonth } from './api'
import { qk } from './queryKeys'
import { ErrorText } from './ui'

const num = (s: string) => {
  const n = Number(s.replace(/\s|€/g, '').replace('−', '-').replace(',', '.'))
  return s.trim() && Number.isFinite(n) ? n : null
}
const signed = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${fmt.eur(Math.abs(v))}`

/** One month's IRS adjustment: withheld = tables + acerto. With the payslip's amount already in the
 *  sheet the adjustment only explains the difference; any other value changes the withholding and,
 *  through the net formula, the net. */
export function IrsAdjustEditor({ ws, c, onClose, onDone }: { ws: string; c: IrsCheckMonth; onClose: () => void; onDone: (msg: string) => void }) {
  const qc = useQueryClient()
  const start = c.acerto ?? c.suggested_acerto ?? 0
  const [value, setValue] = useState(String(start).replace('.', ','))
  const [note, setNote] = useState(c.acerto_note ?? '')
  const label = `${c.person} · ${MONTH_SHORT[c.month - 1]} ${c.year}`
  const save = useMutation({
    mutationFn: (acerto: number) => api.irsRecalc(ws, [{ year: c.year, month: c.month, person_index: c.person_index, person: c.person, acerto, note: note.trim() || undefined }]),
    onSuccess: async (_r, acerto) => {
      await qc.invalidateQueries({ queryKey: qk.ws(ws) })
      onDone(acerto ? `${label}: diferença para a tabela de ${signed(acerto)} registada` : `${label}: diferença para a tabela removida`)
      onClose()
    },
  })
  if (!c.expected) {
    return (
      <div className="irs-adjust">
        <p className="hint">
          {c.status === 'sem_situacao' ? 'Sem situação de IRS registada neste mês (Receitas › IRS).' : 'Não há tabela de IRS para este mês: cria uma em Definições › Tabelas de IRS.'}
          {' '}A diferença compara o recibo com a tabela, por isso precisa dela.
        </p>
        <div className="form-actions"><button onClick={onClose}>Fechar</button></div>
      </div>
    )
  }
  const tabela = c.expected.retencao
  const acerto = num(value)
  const sheet = c.sheet.retencao ?? 0
  const result = acerto == null ? null : Math.round((tabela + acerto) * 100) / 100
  const netDelta = result == null ? 0 : Math.round((sheet - result) * 100) / 100  // less withheld → more net
  return (
    <div className="irs-adjust">
      <div className="irs-adjust-math">
        <div><span>Tabela</span><b>{fmt.eur(tabela)}</b><small>período {c.expected.period} · tabela {c.expected.table} · {fmt.pct2(c.expected.taxa)}</small></div>
        <i>+</i>
        <div>
          <span>Diferença</span>
          <input inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} aria-label="Diferença (€)" autoFocus />
          <small>negativo: o recibo desconta menos</small>
        </div>
        <i>=</i>
        <div><span>IRS descontado</span><b>{result == null ? '—' : fmt.eur(result)}</b><small>registado hoje: {fmt.eur(sheet)}</small></div>
      </div>
      <div className="irs-adjust-row">
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Nota (opcional), ex.: recibo de janeiro" aria-label="Nota da diferença" maxLength={120} />
        {c.suggested_acerto != null && acerto !== c.suggested_acerto && (
          <button type="button" className="link" onClick={() => setValue(String(c.suggested_acerto).replace('.', ','))}>
            Valor registado ({signed(c.suggested_acerto)})
          </button>
        )}
      </div>
      <p className={`hint${netDelta ? ' warn' : ''}`}>
        {acerto == null ? 'Indica a diferença em euros.'
          : netDelta === 0 ? 'O IRS descontado e o líquido ficam como estão; a diferença fica só explicada.'
            : `O IRS descontado muda ${signed(-netDelta)} e o líquido ${signed(netDelta)}.`}
      </p>
      <ErrorText error={save.error} />
      <div className="form-actions">
        {c.acerto ? <button type="button" className="danger" onClick={() => save.mutate(0)} disabled={save.isPending} style={{ marginRight: 'auto' }}>Remover diferença</button> : null}
        <button type="button" onClick={onClose}>Cancelar</button>
        <button type="button" className="primary" disabled={acerto == null || save.isPending} onClick={() => save.mutate(acerto!)}>{save.isPending ? 'A gravar…' : 'Gravar diferença'}</button>
      </div>
    </div>
  )
}
