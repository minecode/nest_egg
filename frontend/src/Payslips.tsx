import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import type { AlertTarget } from './incomplete'
import { api, fmt, MONTH_SHORT, type IncomeDetail, type Payslip } from './api'
import { DashCard, DashGrid, PagedList } from './DashGrid'
import {
  futureReceived, futureReceivedText, personToComplete, slipName, slipPanelTitle, slipsTitle, slipState, unnamedExtras,
} from './incomeData'
import { Button } from './primitives/Button'
import { Badge } from './primitives/Feedback'
import { Icon } from './primitives/Icon'
import { Segmented } from './primitives/Segmented'
import { SidePanel } from './primitives/SidePanel'
import { qk } from './queryKeys'
import { ExtrasEditor } from './SalaryExtras'
import { ErrorText } from './ui'

/**
 * Receitas › Vencimentos (#223; painel.md §3.4, §4.5), on the no-scroll 12 × 6 grid: one person at a time, a table by
 * month with the net salary and the state (an icon and its words). Net salary only (ADR-0009, #225). A month opens its
 * side panel: the net with the other payslip values, the state to change, and «Editar vencimento». Writes go through
 * the same calls as before (one action = one commit).
 */
export function Payslips({ d, ws, todayIso, onDone, onEdit, focus }: {
  d: IncomeDetail; ws: string; todayIso: string; onDone: (msg: string) => void; onEdit: (month: number, person: number) => void
  focus?: AlertTarget | null
}) {
  const qc = useQueryClient()
  const [person, setPerson] = useState(() => (focus === 'extras_sem_nota' ? personToComplete(d.payslips, d.people) : 0))
  const [open, setOpen] = useState<number | null>(null)
  const p = d.people[person] ?? d.people[0]
  const slips = d.payslips.filter((s) => s.person === p)
  const future = futureReceived(d.payslips, d.year, todayIso)
  const fix = useMutation({
    mutationFn: () => api.markFuturePending(ws),
    onSuccess: async (r) => {
      await qc.invalidateQueries({ queryKey: qk.ws(ws) })
      onDone(r.changed === 1 ? 'Um vencimento futuro marcado como por receber' : `${r.changed} vencimentos futuros marcados como por receber`)
    },
  })
  const net = slips.reduce((a, s) => a + (s.liquido ?? 0), 0)
  const slip = open == null ? null : slips.find((s) => s.month === open) ?? null

  return (
    <>
      <DashGrid className="dash--rec-venc">
        <DashCard className="dash-rec__slips" title={slipsTitle(d.year)} open={open != null}
          actions={<>
            <span className="dash-rec__net">Líquido de {p}: <b>{fmt.eur(net)}</b></span>
            {d.people.length > 1 && (
              <Segmented value={String(person)} onChange={(v) => { setPerson(Number(v)); setOpen(null) }} label="Pessoa" className="dash-rec__who"
                options={d.people.map((name, i) => [String(i), name] as [string, string])} />
            )}
          </>}>
          {future > 0 && (
            <div className="dash-rec__notice">
              <p className="dash-line"><Icon name="info" size={16} />{futureReceivedText(future)}</p>
              <Button size="sm" variant="secondary" disabled={fix.isPending} onClick={() => fix.mutate()}>
                {fix.isPending ? 'A marcar…' : 'Marcar como por receber'}
              </Button>
              <ErrorText error={fix.error} />
            </div>
          )}
          <div className="dash-desp__list">
            <div className="dash-desp__cols dash-rec__cols" aria-hidden>
              <span>Mês</span><span>Líquido</span><span>Estado</span>
            </div>
            <PagedList items={slips} keyOf={(s) => String(s.month)} label={`Vencimentos de ${p} em ${d.year}`} resetKey={`${p}|${d.year}`}
              className="dash-desp__rows" phoneRows="all"
              render={(s) => (
                <button type="button" className="dash-desp__row dash-rec__cols"
                  aria-label={slipName(s)} aria-expanded={open === s.month}
                  onClick={() => setOpen((cur) => (cur === s.month ? null : s.month))}>
                  <span className="dash-desp__name">
                    {MONTH_SHORT[s.month - 1]}
                    {unnamedExtras(s) > 0 && <Icon name="edit" size={16} className="dash-desp__unnamed" />}
                  </span>
                  <span className="dash-desp__num dash-rec__netcell">{fmt.eur(s.liquido)}</span>
                  <span className="dash-rec__state"><SlipBadge s={s} /></span>
                </button>
              )} />
          </div>
        </DashCard>
      </DashGrid>

      {slip && (
        <SlipPanel key={`${p}|${slip.month}`} ws={ws} d={d} s={slip} personIndex={d.people.indexOf(p)}
          onDone={onDone} onClose={() => setOpen(null)}
          onEdit={() => { const month = slip.month; setOpen(null); onEdit(month, d.people.indexOf(p)) }} />
      )}
    </>
  )
}

function SlipBadge({ s }: { s: Payslip }) {
  return s.status === 'recebido'
    ? <Badge tone="positive" icon="check">{slipState(s)}</Badge>
    : <Badge tone="neutral" icon="clock">{slipState(s)}</Badge>
}

/** A month's payslip (P2): the net with the other payslip values, the state, and the other payslip values with their
 *  editor. */
function SlipPanel({ ws, d, s, personIndex, onDone, onClose, onEdit }: {
  ws: string; d: IncomeDetail; s: Payslip; personIndex: number
  onDone: (msg: string) => void; onClose: () => void; onEdit: () => void
}) {
  const qc = useQueryClient()
  const [editing, setEditing] = useState(false)
  const label = `${s.person} · ${MONTH_SHORT[s.month - 1]} ${d.year}`
  const next = s.status !== 'recebido'
  const toggle = useMutation({
    mutationFn: () => api.setReceived(ws, { year: d.year, month: s.month, person_index: personIndex, recebido: next }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: qk.ws(ws) })
      onDone(`${label}: marcado como ${next ? 'recebido' : 'por receber'}`)
    },
  })
  const line = (k: string, v: string, total = false) => (
    <tr key={k} className={total ? 'dash-table__total' : undefined}><th scope="row">{k}</th><td className="num">{v}</td></tr>
  )
  return (
    <SidePanel title={slipPanelTitle(s.person, s.month, d.year)} onClose={onClose} className="rec-panel"
      description={<><SlipBadge s={s} /></>}>
      <table className="dash-table">
        <caption className="sr-only">{`Recibo de ${label}`}</caption>
        <tbody>
          {line('Outros valores do recibo', s.extra_total ? fmt.eur(s.extra_total) : '—')}
          {line('Líquido', fmt.eur(s.liquido), true)}
        </tbody>
      </table>

      <div className="rec-panel__actions">
        <Button variant="secondary" icon={next ? 'check' : 'clock'} disabled={toggle.isPending || s.liquido == null} onClick={() => toggle.mutate()}>
          {toggle.isPending ? 'A marcar…' : next ? 'Marcar como recebido' : 'Marcar como por receber'}
        </Button>
        <Button variant="secondary" icon="edit" onClick={onEdit}>Editar vencimento</Button>
      </div>
      <ErrorText error={toggle.error} />

      <h3 className="dash-panel-h">Outros valores do recibo</h3>
      {editing ? (
        <ExtrasEditor ws={ws} year={d.year} month={s.month} personIndex={personIndex} person={s.person} items={s.extra_items}
          onClose={() => setEditing(false)} onDone={onDone} />
      ) : (
        <>
          {s.extra_items.length ? (
            <ul className="item-list">
              {s.extra_items.map((x, i) => (
                <li key={`${i}-${x.amount}-${x.note}`}>
                  <span className="amt">{fmt.eur(x.amount)}</span>
                  <span className="note">{x.note ?? <span className="no-note"><Icon name="edit" size={16} /> sem descrição</span>}</span>
                </li>
              ))}
            </ul>
          ) : <p className="dash-foot">Sem outros valores neste mês (subsídios, prémios, acertos).</p>}
          <Button size="sm" variant="secondary" icon={s.extra_items.length ? 'edit' : 'plus'} disabled={s.liquido == null} onClick={() => setEditing(true)}>
            {s.extra_items.length ? 'Editar outros valores' : 'Adicionar outro valor'}
          </Button>
        </>
      )}

    </SidePanel>
  )
}
