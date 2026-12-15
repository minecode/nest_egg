import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Fragment, useState } from 'react'
import type { AlertTarget } from './AlertsBanner'
import { api, fmt, MONTH_SHORT, SERIES, type IncomeDetail } from './api'
import { qk } from './queryKeys'
import { useColor } from './colorsContext'
import { situationShort } from './irsSituationText'
import { IrsAdjustEditor } from './IrsAdjust'
import { ExtrasEditor } from './SalaryExtras'
import { ErrorText } from './ui'

const SLIP_STATUS = {
  recebido: { cls: 'ok', label: '✓ recebido' },
  por_receber: { cls: 'pending', label: '◷ por receber' },
} as const

/** Receitas › Vencimentos: one payslip table per person, as in the sheet. With `gross` false (net
 *  salary mode) only the net side is shown: no IRS, Social Security or gross base. */
export function Payslips({ d, ws, todayIso, gross = true, onDone, onEdit, focus }: {
  d: IncomeDetail; ws: string; todayIso: string; gross?: boolean; onDone: (msg: string) => void; onEdit: (month: number, person: number) => void
  focus?: AlertTarget | null
}) {
  const qc = useQueryClient()
  const color = useColor()
  const toggle = useMutation({
    mutationFn: (b: { month: number; person_index: number; recebido: boolean }) => api.setReceived(ws, { year: d.year, ...b }),
    onSuccess: async (_, b) => {
      await qc.invalidateQueries({ queryKey: qk.ws(ws) })
      onDone(`${d.people[b.person_index]} · ${MONTH_SHORT[b.month - 1]} ${d.year}: marcado como ${b.recebido ? 'recebido (y)' : 'por receber (n)'}`)
    },
  })
  const [extrasOf, setExtrasOf] = useState<{ month: number; person: number } | null>(null)
  const [irsOf, setIrsOf] = useState<{ month: number; person: number } | null>(null)
  const check = useQuery({ queryKey: qk.irsCheck(ws), queryFn: () => api.irsCheck(ws), enabled: gross })
  const tables = useQuery({ queryKey: qk.irsTables(ws), queryFn: () => api.irsTables(ws), enabled: gross })
  const cols = gross ? 12 : 5
  const checkOf = (month: number, person: string) => check.data?.months.find((m) => m.year === d.year && m.month === month && m.person === person)
  const today = new Date(todayIso)
  const futureReceived = d.payslips.filter((s) => s.status === 'recebido' && s.liquido &&
    (d.year > today.getFullYear() || (d.year === today.getFullYear() && s.month > today.getMonth() + 1))).length
  const fix = useMutation({
    mutationFn: () => api.markFuturePending(ws),
    onSuccess: async (r) => { await qc.invalidateQueries({ queryKey: qk.ws(ws) }); onDone(`${r.changed} vencimento(s) futuros marcados como por receber (n) — as projeções não mudam`) },
  })
  return (
    <div className="grid">
      <p className="span-12 page-note">
        Recibo de vencimento mês a mês, tal como está no separador “{d.tab}”. O <b>estado</b> alterna entre recebido (y) e por receber (n):
        os meses futuros contam sempre para a projeção. <b>Extras</b> são valores somados ao líquido (subsídios, prémios, acertos).
        <b> Editar</b> altera esse mês ou desse mês em diante.
      </p>
      {futureReceived > 0 && (
        <div className="span-12 notice" style={{ display: 'flex', gap: 12, alignItems: 'center', justifyContent: 'space-between', margin: 0 }}>
          <span>{futureReceived} vencimento(s) de meses futuros estão marcados como recebidos (“y” na folha). Marca-os como por receber: continuam a contar para a projeção e passas a recebido quando o dinheiro entrar.</span>
          <button className="primary" onClick={() => fix.mutate()} disabled={fix.isPending}>{fix.isPending ? 'A marcar…' : 'Marcar como por receber'}</button>
        </div>
      )}
      {d.people.map((p, i) => {
        const slips = d.payslips.filter((s) => s.person === p)
        return (
          <section className="card span-12" key={p} ref={(el) => { if (el && i === 0 && focus === 'extras_sem_nota') el.scrollIntoView({ behavior: 'smooth' }) }}>
            <div className="card-head">
              <h3 className="person-title"><i className="swatch" style={{ background: color('people', p, SERIES[i]) }} />{p}</h3>
              <span className="muted small">Líquido {d.year}: <b>{fmt.eur(slips.reduce((a, s) => a + (s.liquido ?? 0), 0))}</b></span>
            </div>
            <div className="table-wrap">
              <table className="slips">
                <thead>
                  {gross
                    ? <tr><th>Mês</th><th>Situação IRS</th><th>Base</th><th>Taxa IRS</th><th title="Carrega no valor para registar um acerto (recibo ≠ tabela)">Retenção</th><th>Taxa SS</th><th>SS</th><th>Extras</th><th>Líquido</th><th>Duod.</th><th>Estado</th><th aria-label="Ações" /></tr>
                    : <tr><th>Mês</th><th>Extras</th><th>Líquido</th><th>Estado</th><th aria-label="Ações" /></tr>}
                </thead>
                <tbody>
                  {slips.map((s) => {
                    const st = SLIP_STATUS[s.status]
                    const next = s.recebido === false
                    const busy = toggle.isPending && toggle.variables?.month === s.month && toggle.variables.person_index === i
                    const open = extrasOf?.month === s.month && extrasOf.person === i
                    const irsOpen = irsOf?.month === s.month && irsOf.person === i
                    const cm = checkOf(s.month, p)
                    const unexplained = cm && cm.diff && (cm.status === 'arredondamento' || cm.status === 'diferente') ? cm.diff : 0
                    return (
                      <Fragment key={s.month}>
                      <tr>
                        <td>{MONTH_SHORT[s.month - 1]}</td>
                        {gross && <>{(() => {
                          const c = checkOf(s.month, p)
                          const prev = checkOf(s.month - 1, p)
                          const changed = c?.situation && (!prev?.situation || situationShort(prev.situation) !== situationShort(c.situation))
                          const period = c?.expected?.period
                          const pinfo = period ? tables.data?.[period] : undefined
                          const newPeriod = !!period && period !== prev?.expected?.period
                          return (
                            <td className={changed || newPeriod ? '' : 'muted'} title={c?.status === 'diferente' ? `Retenção certa para esta situação: ${fmt.eur(c.expected?.retencao)} (na folha ${fmt.eur(c.sheet.retencao)})` : undefined}>
                              {c?.situation ? <span title={`Tabela ${c.situation.table}`}>{situationShort({ ...c.situation, table: undefined })}</span> : '—'}
                              {c?.status === 'diferente' && <span className="badge pending" style={{ marginLeft: 6 }}>⚠ IRS</span>}
                              {newPeriod && pinfo && (
                                <div className="hint" title={pinfo.source}>
                                  Tabelas: {pinfo.name}{pinfo.factor != null ? ` · × ${String(pinfo.factor).replace('.', ',')}` : ''}
                                </div>
                              )}
                            </td>
                          )
                        })()}
                        <td>{fmt.eur(s.base)}</td>
                        <td className="muted">{fmt.pct(s.taxa_irs)}</td>
                        <td>
                          <button className={`link irs-cell${s.irs_acerto ? ' has-adjust' : ''}`} disabled={s.retencao_irs == null}
                            title={s.irs_acerto != null && s.irs_tabela != null
                              ? `Tabela ${fmt.eur(s.irs_tabela)} ${s.irs_acerto > 0 ? '+' : '−'} acerto ${fmt.eur(Math.abs(s.irs_acerto))}${s.irs_acerto_note ? ` (${s.irs_acerto_note})` : ''}`
                              : unexplained ? `A tabela dá ${fmt.eur(cm!.expected?.retencao)}: ${fmt.eur(Math.abs(unexplained))} por explicar — clica para registar o acerto` : 'Acerto de IRS (recibo ≠ tabela)'}
                            onClick={() => { setExtrasOf(null); setIrsOf(irsOpen ? null : { month: s.month, person: i }) }}>
                            {fmt.eur(s.retencao_irs)}
                          </button>
                          {s.irs_acerto ? <span className="adj-badge">{s.irs_acerto > 0 ? '+' : '−'}{fmt.eur(Math.abs(s.irs_acerto))}</span>
                            : unexplained ? <span className="adj-badge warn">Δ {unexplained > 0 ? '+' : '−'}{fmt.eur(Math.abs(unexplained))}</span> : null}
                        </td>
                        <td className="muted">{fmt.pct(s.taxa_ss)}</td>
                        <td className="muted">{fmt.eur(s.contribuicao_ss)}</td>
                        </>}
                        <td>
                          <button className={`link extras-cell${focus === 'extras_sem_nota' && s.extra_items.some((x) => !x.note) ? ' unnamed' : ''}`} disabled={s.liquido == null}
                            title={s.extra_items.length ? s.extra_items.map((x) => `${fmt.eur(x.amount)}${x.note ? ` — ${x.note}` : ''}`).join('\n') : 'Adicionar subsídio, prémio ou acerto'}
                            onClick={() => { setIrsOf(null); setExtrasOf(open ? null : { month: s.month, person: i }) }}>
                            {s.extra_total ? fmt.eur(s.extra_total) : '+'}
                          </button>
                        </td>
                        <td>{fmt.eur(s.liquido)}</td>
                        {gross && <td>{s.duodecimos == null ? '—' : s.duodecimos ? 'sim' : 'não'}</td>}
                        <td>
                          <button className={`badge badge-btn ${st.cls}`} disabled={busy}
                            title={`Na folha: ${s.recebido === false ? 'n' : 'y'} — clica para marcar como ${next ? 'recebido (y)' : 'por receber (n)'}`}
                            onClick={() => toggle.mutate({ month: s.month, person_index: i, recebido: next })}>
                            {busy ? '…' : st.label}
                          </button>
                        </td>
                        <td><button className="link" onClick={() => onEdit(s.month, i)}>Editar</button></td>
                      </tr>
                      {gross && irsOpen && cm && (
                        <tr className="extras-tr"><td colSpan={cols}>
                          <IrsAdjustEditor ws={ws} c={cm} onClose={() => setIrsOf(null)} onDone={onDone} />
                        </td></tr>
                      )}
                      {open && (
                        <tr className="extras-tr"><td colSpan={cols}>
                          <ExtrasEditor ws={ws} year={d.year} month={s.month} personIndex={i} person={p} items={s.extra_items}
                            onClose={() => setExtrasOf(null)} onDone={onDone} />
                        </td></tr>
                      )}
                      </Fragment>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )
      })}
      {toggle.error && <div className="span-12"><ErrorText error={toggle.error} /></div>}
      {gross && d.irs_table.length > 0 && (
        <section className="card span-6">
          <h3>Tabela de retenção no separador</h3>
          <p className="hint">Lida do fundo do separador “{d.tab}”.</p>
          <table>
            <thead><tr><th>A partir de</th><th>Taxa</th><th>Parcela a abater</th></tr></thead>
            <tbody>
              {d.irs_table.map((b) => (
                <tr key={b.limite}><td>{fmt.eur(b.limite)}</td><td>{fmt.pct(b.taxa)}</td><td>{fmt.eur(b.parcela_abater)}</td></tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  )
}
