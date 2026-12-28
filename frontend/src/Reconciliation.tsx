import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { api, fmt, MONTH_SHORT } from './api'
import { qk } from './queryKeys'
import { ErrorText } from './ui'
import { PHONE, useMedia } from './useMedia'

function parse(text: string): number | null {
  const t = text.trim().replace(/\s|€/g, '')
  if (!t) return null
  const n = Number(t.replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'))
  return Number.isFinite(n) ? n : NaN
}

/** End-of-month bank balance: one value per month, just to see whether the sheet's
 *  "Disponível" matches what the bank shows. Stored in the "Saldos reais" tab. */
export function Reconciliation({ ws, year, onDone }: { ws: string; year: number; onDone: (msg: string) => void }) {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: qk.reconciliation(ws), queryFn: () => api.reconciliation(ws) })
  const [drafts, setDrafts] = useState<Record<number, string>>({})
  const save = useMutation({
    mutationFn: (items: Parameters<typeof api.setRealBalances>[1]) => api.setRealBalances(ws, items),
    onSuccess: async (_, items) => {
      await qc.invalidateQueries({ queryKey: qk.ws(ws) })
      setDrafts({})
      onDone(`Saldo do banco gravado para ${items.length} mês(es)`)
    },
  })
  if (q.isLoading) return <section className="card span-12"><div className="empty">A carregar…</div></section>
  if (!q.data) return <section className="card span-12"><ErrorText error={q.error} /></section>
  const d = q.data
  const rows = d.rows[d.main].filter((r) => r.year === year && !r.is_future)
  const dirty = Object.entries(drafts)
  const invalid = dirty.some(([, v]) => Number.isNaN(parse(v)))
  const submit = () => save.mutate(dirty.map(([m, v]) => ({ year, month: Number(m), account: d.main, real: parse(v) })))

  return (
    <section className="card span-12">
      <div className="card-head">
        <div>
          <h2>Saldo no banco no fim do mês — {year}</h2>
          <p className="hint">Escreve o saldo que o banco mostra no último dia de cada mês para veres se bate com o “Disponível” da folha. Também dá para o gravar ao importar um extrato.</p>
        </div>
        <div className="inline">
          {dirty.length > 0 && <button onClick={() => setDrafts({})} disabled={save.isPending}>Descartar</button>}
          <button className="primary" onClick={submit} disabled={!dirty.length || invalid || save.isPending}>
            {save.isPending ? 'A gravar…' : `Gravar${dirty.length ? ` (${dirty.length})` : ''}`}
          </button>
        </div>
      </div>
      <ErrorText error={save.error || (invalid ? new Error('Há valores inválidos') : null)} />
      {rows.length ? (
        <div className="table-wrap">
          <table className="acc-grid recon">
            <thead><tr><th>Mês</th><th>Disponível na folha</th><th>Saldo no banco</th><th>Bate certo?</th></tr></thead>
            <tbody>
              {rows.map((r) => {
                const text = drafts[r.month] ?? (r.real != null ? String(r.real).replace('.', ',') : '')
                const real = drafts[r.month] !== undefined ? parse(drafts[r.month]) : r.real
                const diff = real != null && !Number.isNaN(real) && r.sheet != null ? Math.round((real - r.sheet) * 100) / 100 : null
                return (
                  <tr key={r.month}>
                    <td>{MONTH_SHORT[r.month - 1]}</td>
                    <td>{fmt.eur(r.sheet)}</td>
                    <td className={drafts[r.month] !== undefined ? 'dirty' : ''}>
                      <input inputMode="decimal" autoComplete="off" value={text} placeholder="—" style={{ width: 120 }}
                        aria-label={`Saldo no banco ${MONTH_SHORT[r.month - 1]}`} onChange={(e) => setDrafts((x) => ({ ...x, [r.month]: e.target.value }))} />
                    </td>
                    <td>{diff == null ? <span className="muted">—</span> : Math.abs(diff) < 0.005
                      ? <span className="badge ok">✓ bate certo</span>
                      : <span className="badge pending">{diff > 0 ? 'banco +' : 'banco −'}{fmt.eur(Math.abs(diff))}</span>}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ) : <p className="hint">Ainda não há meses fechados em {year}.</p>}
    </section>
  )
}

/** In the statement import: save each month's closing balance as the main account's real balance. */
/** `account`: the one the statement is of; null or absent, the main account. Its balance is never another one's. */
export function StatementMonthEnd({ ws, account, monthEnd, onDone }: {
  ws: string; account?: string | null; monthEnd: { year: number; month: number; date: string; balance: number }[]; onDone: (msg: string) => void
}) {
  const qc = useQueryClient()
  const rec = useQuery({ queryKey: qk.reconciliation(ws), queryFn: () => api.reconciliation(ws) })
  const save = useMutation({
    mutationFn: () => api.setRealBalances(ws, monthEnd.map((m) => ({ year: m.year, month: m.month, account: account ?? 'Conta principal', real: m.balance, note: `extrato (${m.date})` }))),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: qk.ws(ws) }); onDone(`Saldo final de ${monthEnd.length} ${monthEnd.length === 1 ? 'mês' : 'meses'} guardado como saldo real ${account ? `de «${account}»` : 'da conta principal'}`) },
  })
  const phone = useMedia(PHONE)
  if (!monthEnd.length) return null
  const sheet = (y: number, m: number) => rec.data?.rows[account ?? rec.data.main]?.find((r) => r.year === y && r.month === m)?.sheet
  const rows = monthEnd.map((m) => {
    const s = sheet(m.year, m.month)
    const diff = s != null ? Math.round((m.balance - s) * 100) / 100 : null
    return {
      key: `${m.year}-${m.month}`, month: `${MONTH_SHORT[m.month - 1]} ${m.year}`, last: new Date(m.date).toLocaleDateString('pt-PT'),
      balance: fmt.eur(m.balance), sheet: fmt.eur(s),
      diff: diff == null ? '—' : Math.abs(diff) < 0.005 ? <span className="badge ok">✓</span> : <span className="badge pending">{diff > 0 ? '+' : ''}{fmt.eur(diff)}</span>,
    }
  })
  return (
    <section className="card span-12">
      <div className="card-head">
        <div>
          <h2>Saldo final por mês segundo o extrato</h2>
          <p className="hint">Último saldo de cada mês no PDF, comparado com o de «{account ?? 'Conta principal'}» na app. Podes gravá-lo como saldo do banco no fim do mês. Num mês incompleto no extrato, não é o saldo de fim de mês.</p>
        </div>
        <button className="primary" onClick={() => save.mutate()} disabled={save.isPending}>{save.isPending ? 'A gravar…' : 'Gravar como saldo do banco'}</button>
      </div>
      {phone ? (
        <ul className="phone-list data-blocks">
          {rows.map((r) => (
            <li key={r.key} className="phone-list__row">
              <span className="phone-list__name">{r.month}</span>
              <dl>
                <div><dt>Último movimento</dt><dd>{r.last}</dd></div>
                <div><dt>Saldo no extrato</dt><dd>{r.balance}</dd></div>
                <div><dt>Saldo na app</dt><dd>{r.sheet}</dd></div>
                <div><dt>Diferença</dt><dd>{r.diff}</dd></div>
              </dl>
            </li>
          ))}
        </ul>
      ) : (
        <table>
          <thead><tr><th>Mês</th><th>Último movimento</th><th>Saldo no extrato</th><th>Saldo na app</th><th>Diferença</th></tr></thead>
          <tbody>
            {rows.map((r) => <tr key={r.key}><td>{r.month}</td><td>{r.last}</td><td>{r.balance}</td><td>{r.sheet}</td><td>{r.diff}</td></tr>)}
          </tbody>
        </table>
      )}
      <ErrorText error={save.error} />
    </section>
  )
}
