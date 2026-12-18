import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react'
import { api, fmt, type Accounts, type EmergencyFund, type EmergencyFundState, type FundSource } from './api'
import { fundBasis, fundProgress, fundSourceKey, fundWhere, monthsDecimal, NO_FORECAST, type ExpenseBasis, type SourceRunway } from './autonomy'
import { DashCard, Meter } from './DashGrid'
import { Button } from './primitives/Button'
import { useConfirm } from './primitives/confirmContext'
import { Dialog } from './primitives/Dialog'
import { ErrorText, Field, Select } from './primitives/Field'
import { Icon } from './primitives/Icon'
import { NumberField } from './primitives/NumberField'
import { Segmented } from './primitives/Segmented'
import { qk } from './queryKeys'
import { FUND, MONTHS_RANGE, MAX_MONTHS, missingText, monthsTarget } from './fundText'

type Props = {
  ws: string
  /** /emergency-fund; undefined while it loads */
  state: EmergencyFundState | undefined
  sources: SourceRunway[]
  basis: ExpenseBasis | null
  acc: Accounts | undefined
  notify?: (message: string) => void
}

/**
 * Planear › Autonomia › «Fundo de emergência» (#182, fundo-emergencia.md §2): one card in the place of the chart,
 * three fixed lines (the value and the target with its state in words, the bar, what is missing · the months it
 * pays · where it is), the same in every state. The numbers come from autonomy.ts `fundProgress`, over the same rows
 * as «Quanto dura cada origem».
 */
export function FundCard({ ws, state, sources, basis, acc, notify, wait }: Props & {
  /** what shows while the data loads or failed (the card stays the same element) */
  wait?: ReactNode
}) {
  const [dialog, setDialog] = useState<null | 'edit' | 'source'>(null)
  // after a save or a removal, the focus goes to the button that now opens the dialog (§3)
  const [focusAfter, setFocusAfter] = useState<null | 'edit' | 'define'>(null)
  const editRef = useRef<HTMLButtonElement>(null)
  const defineRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!focusAfter) return
    const el = (focusAfter === 'edit' ? editRef : defineRef).current
    if (el) { el.focus(); setFocusAfter(null) }
  }, [focusAfter, state])
  const p = fundProgress(state, sources, basis)
  const fund = state?.fund ?? null

  return (
    <DashCard className="dash-autonomia__fund" title={FUND.title}
      actions={fund && <Button ref={editRef} variant="ghost" size="sm" icon="edit" onClick={() => setDialog('edit')}>{FUND.edit}</Button>}>
      {wait || !state ? wait
        : !p || !fund ? (
          <div className="fund__empty">
            <span className="fund__empty-icon" aria-hidden><Icon name="umbrella" size={24} /></span>
            <div className="fund__empty-text">
              <p><b>{FUND.empty}</b> <span className="dash-muted dash-y1">{FUND.emptyMore}</span></p>
              <Button ref={defineRef} variant="primary" size="sm" icon="plus" onClick={() => setDialog('edit')}>{FUND.define}</Button>
            </div>
          </div>
        )
          : p.state === 'missing' ? <>
            <p className="fund__line fund__line--warn"><Icon name="warning" size={16} /><b>{missingText(p.name)}</b></p>
            <div className="fund__meter fund__meter--empty" aria-hidden />
            <div className="fund__line fund__line--action">
              <span className="fund__clip">{FUND.pickAnother}</span>
              <Button size="sm" onClick={() => setDialog('source')}>{FUND.pickSource}</Button>
            </div>
          </>
            : p.state === 'no-basis' ? <>
              <p className="fund__top">
                <span className="dash-num dash-num--kpi">{fmt.eur(p.have)}</span>
                <span className="fund__of">{fundWhere(fund.source)} · meta de {monthsTarget(p.months)}</span>
              </p>
              <div className="fund__meter fund__meter--empty" aria-hidden />
              <p className="fund__line"><Icon name="info" size={16} /><span className="fund__clip"><b>{NO_FORECAST}.</b> {FUND.noBasis}</span></p>
            </>
              : <>
                <p className="fund__top">
                  <span className="dash-num dash-num--kpi">{fmt.eur(p.have)}</span>
                  <span className="fund__of">de {fmt.eur(p.target)}{fund.target.kind === 'months' && <> · {monthsTarget(fund.target.value)}</>}</span>
                  <span className="fund__pct">{p.reached ? <><Icon name="check" size={16} />{FUND.reached}</> : `${p.pct}\u00a0% da meta`}</span>
                </p>
                <div className="fund__meter" role="img" aria-label={`${fmt.eur(p.have)} de uma meta de ${fmt.eur(p.target)}, ${p.pct}\u00a0%`}>
                  <Meter value={p.progress} max={1} />
                </div>
                <p className="fund__line">
                  {!p.reached && <><span>Faltam <b>{fmt.eur(p.shortfall)}</b></span><span className="fund__sep" aria-hidden>·</span></>}
                  {p.covers != null && <><span>dá para <b>{monthsDecimal(p.covers)}</b></span><span className="fund__sep" aria-hidden>·</span></>}
                  <span className="dash-muted fund__clip">{fundWhere(fund.source)}</span>
                </p>
              </>}
      {dialog && (
        <FundDialog ws={ws} state={state} sources={sources} basis={basis} acc={acc} focusSource={dialog === 'source'}
          onClose={() => setDialog(null)}
          onDone={(what) => {
            notify?.(what === 'saved' ? FUND.saved : FUND.removed)
            setDialog(null)
            setFocusAfter(what === 'saved' ? 'edit' : 'define')
          }} />
      )}
    </DashCard>
  )
}

const SOURCE_LABEL = { available: 'Disponível', savings: 'Todas as poupanças', investments: 'Todos os investimentos' } as const

/** The option value of a source: 'available', 'savings', 'investments' or 'account|{name}'. */
const toSource = (v: string): FundSource | null =>
  v === 'available' || v === 'savings' || v === 'investments' ? { kind: v } : v.startsWith('account|') ? { kind: 'account', name: v.slice(8) } : null

/**
 * «Definir / Editar fundo de emergência» (§3): a dialog of a fixed height (nothing moves when the kind of target
 * changes). Saving or removing is one write (one commit, one Desfazer); removing asks first (useConfirm).
 */
export function FundDialog({ ws, state, sources, basis, acc, focusSource = false, onClose, onDone }: Omit<Props, 'notify'> & {
  /** open with the focus on «Onde está o fundo» (the account is gone) */
  focusSource?: boolean
  onClose: () => void
  onDone: (what: 'saved' | 'removed') => void
}) {
  const qc = useQueryClient()
  const ask = useConfirm()
  const formId = useId()
  const fund = state?.fund ?? null
  const missing = state?.missing && fund?.source.kind === 'account' ? fund.source.name : null
  const [kind, setKind] = useState<'months' | 'amount'>(fund?.target.kind ?? 'months')
  const [months, setMonths] = useState<number | null>(fund?.target.kind === 'months' ? fund.target.value : 6)
  const [amount, setAmount] = useState<number | null>(fund?.target.kind === 'amount' ? fund.target.value : null)
  const [source, setSource] = useState<string>(fund && !missing ? fundSourceKey(fund.source) : fund ? '' : 'savings')

  const valueOf = (key: string) => sources.find((r) => r.key === key)?.value ?? 0
  const money = (v: number) => (v < 0 ? fmt.eurSigned(v) : fmt.eur(v))
  const accountsOf = (bucket: 'Poupança' | 'Investimento') => (acc?.enabled ? acc.accounts : [])
    .filter((a) => a.bucket === bucket && (a.active || sources.some((r) => r.key === `account|${a.name}`) || source === `account|${a.name}`))

  const b = fundBasis(basis) // the forecast only (ADR-0006, owner decision 13)
  const monthsOk = months != null && Number.isInteger(months) && months >= 1 && months <= MAX_MONTHS
  const amountOk = amount != null && amount > 0
  const valueOk = kind === 'months' ? monthsOk : amountOk
  const target = toSource(source)

  const save = useMutation({
    mutationFn: (body: EmergencyFund) => api.setEmergencyFund(ws, body),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: qk.ws(ws) }); onDone('saved') },
  })
  const remove = useMutation({
    mutationFn: () => api.removeEmergencyFund(ws),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: qk.ws(ws) }); onDone('removed') },
  })
  const submit = () => {
    if (!valueOk || !target || save.isPending) return
    save.mutate({ target: { kind, value: (kind === 'months' ? months : amount)! }, source: target })
  }
  const busy = save.isPending || remove.isPending

  // the focus when it opens: the checked option of «Meta», or «Onde está o fundo» when its account is gone
  const segFocus = useRef<HTMLElement | null>(null)
  const sourceRef = useRef<HTMLSelectElement>(null)
  const initialFocus: RefObject<HTMLElement | null> = focusSource || missing ? sourceRef : segFocus

  const valueHint = kind === 'months'
    ? (b == null ? FUND.dialogNoBasis : monthsOk
      ? <>{months} × {fmt.eur(b)} (despesa prevista) = <b>{fmt.eur(months! * b)}</b>. A meta acompanha a despesa prevista.</>
      : null)
    : (b != null && amountOk ? `Dá para ${monthsDecimal(amount! / b)} ao ritmo de ${fmt.eur(b)} por mês (despesa prevista).` : null)

  return (
    <Dialog onClose={onClose} title={fund ? FUND.dialogEdit : FUND.define} description={FUND.dialogDesc} size="md" className="fund-dialog"
      initialFocus={initialFocus}
      footer={<>
        {fund && <Button className="fund-dialog__remove" disabled={busy} onClick={async () => {
          const ok = await ask({
            title: 'Remover o fundo de emergência?',
            body: 'O dinheiro fica onde está. Só deixas de acompanhar a meta. Podes desfazer logo a seguir.',
            confirmLabel: 'Remover fundo', tone: 'danger',
          })
          if (ok) remove.mutate()
        }}>Remover fundo</Button>}
        <span className="fund-dialog__spacer" />
        <Button onClick={onClose}>Cancelar</Button>
        <Button variant="primary" type="submit" form={formId} loading={save.isPending} disabled={busy || !valueOk || !target}>Guardar fundo</Button>
      </>}>
      <form id={formId} className="fund-dialog__form" onSubmit={(e) => { e.preventDefault(); submit() }}>
        <div className="fund-dialog__seg" ref={(el) => { segFocus.current = el?.querySelector<HTMLElement>('[aria-checked="true"]') ?? null }}>
          <Field label="Meta">
            <Segmented value={kind} onChange={setKind} options={[['months', 'Meses de despesa'], ['amount', 'Valor']]} />
          </Field>
        </div>
        <div className="fund-dialog__value">
          {kind === 'months'
            ? <Field label="Meses de despesa" hint={valueHint ?? undefined} error={months != null && !monthsOk ? MONTHS_RANGE : undefined}>
              <NumberField value={months} onValueChange={(v) => setMonths(v)} decimals={0} allowNegative={false} suffix="meses" />
            </Field>
            : <Field label="Valor da meta" hint={valueHint ?? undefined}>
              <NumberField value={amount} onValueChange={(v) => setAmount(v)} decimals={2} allowNegative={false} suffix="€" />
            </Field>}
        </div>
        <Field label="Onde está o fundo"
          hint={!missing || source ? (target ? `Hoje: ${money(valueOf(source))}` : undefined) : undefined}
          error={missing && !source ? `${missingText(missing)} Escolhe outra.` : undefined}>
          <Select ref={sourceRef} value={source} onChange={(e) => setSource(e.target.value)} className={missing && !source ? 'fund-dialog__missing' : undefined}>
            {!source && <option value="" disabled>Escolhe uma conta</option>}
            <optgroup label="Conta principal">
              <option value="available">{SOURCE_LABEL.available} · {money(valueOf('available'))}</option>
            </optgroup>
            <optgroup label="Todas as contas de um tipo">
              <option value="savings">{SOURCE_LABEL.savings} · {money(valueOf('savings'))}</option>
              <option value="investments">{SOURCE_LABEL.investments} · {money(valueOf('investments'))}</option>
            </optgroup>
            {(['Poupança', 'Investimento'] as const).map((bucket) => {
              const list = accountsOf(bucket)
              return list.length > 0 && (
                <optgroup key={bucket} label={bucket === 'Poupança' ? 'Poupanças' : 'Investimentos'}>
                  {list.map((a) => <option key={a.name} value={`account|${a.name}`}>{a.name} · {money(valueOf(`account|${a.name}`))}</option>)}
                </optgroup>
              )
            })}
          </Select>
        </Field>
        <ErrorText error={save.error ?? remove.error} />
      </form>
    </Dialog>
  )
}
