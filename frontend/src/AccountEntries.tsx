import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState, type RefObject } from 'react'
import { Ends } from './AccountEnds'
import {
  accountEnd, effectOf, endKey, endName, endOf, entryKey, entryMonths, isFuture, MAIN_END, monthsText, OUTSIDE, shownOf, yearMonth,
  type EntryFilter,
} from './entriesData'
import { api, fmt, MONTH_SHORT, type AccountEntry, type Accounts, type EntryType, type MoveEnd, type OtherIncomeItem } from './api'
import { monthName } from './expensesData'
import { MONTHS_LONG } from './overviewData'
import { Button } from './primitives/Button'
import { useConfirm } from './primitives/confirmContext'
import { Dialog } from './primitives/Dialog'
import { ErrorText, Field, Input, Select } from './primitives/Field'
import { NumberField } from './primitives/NumberField'
import { Segmented } from './primitives/Segmented'
import { qk } from './queryKeys'
import { EngineError } from './transport/errors'
import { PHONE, useMedia } from './useMedia'

const WORDS: Record<EntryType, { one: string; add: string; edit: string; remove: string; ask: string; removed: string }> = {
  movimento: { one: 'Movimento', add: 'Novo movimento', edit: 'Editar movimento', remove: 'Apagar movimento', ask: 'Apagar este movimento?', removed: 'Movimento apagado' },
  rendimento: { one: 'Rendimento', add: 'Novo rendimento', edit: 'Editar rendimento', remove: 'Apagar rendimento', ask: 'Apagar este rendimento?', removed: 'Rendimento apagado' },
}
const isConflict = (e: unknown) => e instanceof EngineError && e.code === 'conflict'
const entryAmount = (e: AccountEntry) => (e.type === 'rendimento' ? fmt.eurSigned(e.amount) : fmt.eur(e.amount))
/** «Conta principal → Poupança»; an income names only its account. */
const entryName = (e: AccountEntry) => (e.source ? `${endName(e.source)} para ${endName(e.target)}` : `rendimento de ${endName(e.target)}`)

type Editing = { type: EntryType; entry?: AccountEntry }

/**
 * Contas › Movimentos (#334): every movement between accounts and every income of the year, one by one, by month. A
 * table; on a phone a list. Adding, editing and deleting are one save each, with its Desfazer.
 */
export function AccountEntries({ acc, ws, year, filter, onFilter, heading, onDone }: {
  acc: Accounts; ws: string; year: number; filter: EntryFilter; onFilter: (f: EntryFilter) => void
  heading: RefObject<HTMLHeadingElement | null>; onDone: (msg: string) => void
}) {
  const qc = useQueryClient()
  const ask = useConfirm()
  const phone = useMedia(PHONE)
  const [editing, setEditing] = useState<Editing | null>(null)
  // it changed in the meantime: the list is read again and says why nothing was saved
  const [stale, setStale] = useState<unknown>(null)
  const refresh = () => qc.invalidateQueries({ queryKey: qk.ws(ws) })
  const del = useMutation({
    mutationFn: (e: AccountEntry) => api.deleteMovement(ws, e.row, shownOf(e)),
    onSuccess: async (_r, e) => { await refresh(); onDone(WORDS[e.type].removed); heading.current?.focus({ preventScroll: true }) },
    onError: (e) => { if (isConflict(e)) void refresh() },
  })
  // why nothing was saved is above the list, which can be long: go there to say it
  const problem = del.error ?? stale
  useEffect(() => { if (problem) heading.current?.focus() }, [problem, heading])
  // after a save the focus goes back to the button that opened the dialog, but the list read again may not have it
  // (the entry moved), and that can come after the dialog closed
  const saved = useRef(false)
  useEffect(() => {
    if (editing || !saved.current || document.activeElement !== document.body) return
    saved.current = false
    heading.current?.focus({ preventScroll: true })
  }, [editing, acc.entries, heading])
  const months = entryMonths(acc.entries, year, filter, acc.today)
  const count = months.reduce((n, m) => n + m.items.length, 0)
  const open = (next: Editing) => { setStale(null); del.reset(); setEditing(next) }
  const buttons = (e: AccountEntry) => <>
    {e.editable && <button className="link" aria-label={`Editar: ${entryName(e)}, ${entryAmount(e)}`} onClick={() => open({ type: e.type, entry: e })}>Editar</button>}
    <button className="link danger" aria-label={`Apagar: ${entryName(e)}, ${entryAmount(e)}`} disabled={del.isPending} onClick={async () => {
      setStale(null)
      const body = e.source?.kind === 'account' && e.target.kind === 'account' ? 'O saldo das duas contas é acertado.' : undefined
      if (await ask({ title: WORDS[e.type].ask, body, confirmLabel: WORDS[e.type].remove, tone: 'danger' })) del.mutate(e)
    }}>Apagar</button>
  </>
  const noteOf = (e: AccountEntry) => [e.note, e.income && `Já registado como receita: ${e.income}`, !e.editable && 'Escrito à mão no ficheiro: a app só o consegue apagar'].filter(Boolean).join(' · ')
  const title = (m: { month: number; future: boolean }) => <>{monthName(m.month, year)}{m.future && <span className="badge">por vir</span>}</>
  const where = filter.month == null ? `em ${year}` : `em ${MONTHS_LONG[filter.month - 1]} de ${year}`

  return (
    <section className="card span-12">
      <div className="card-head">
        <div>
          <h2 ref={heading} tabIndex={-1}>Movimentos de {year}</h2>
          <p className="hint">Um movimento passa dinheiro de uma conta para outra. Um rendimento são juros, dividendos ou valorização: não vem de outra conta.</p>
        </div>
        <div className="inline">
          <Button size="sm" onClick={() => open({ type: 'rendimento' })} disabled={!acc.accounts.length}>+ Rendimento</Button>
          <Button size="sm" variant="primary" onClick={() => open({ type: 'movimento' })} disabled={!acc.accounts.length}>+ Movimento</Button>
        </div>
      </div>
      <div className="entry-tools">
        <Field label="Mês">
          <Select value={filter.month ?? ''} onChange={(e) => onFilter({ ...filter, month: Number(e.target.value) || null })}>
            <option value="">Ano inteiro</option>
            {MONTHS_LONG.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
          </Select>
        </Field>
        <Field label="Conta">
          <Select value={filter.account ?? ''} onChange={(e) => onFilter({ ...filter, account: e.target.value || null })}>
            <option value="">Todas</option>
            {acc.accounts.map((a) => <option key={a.name} value={a.name}>{a.name}</option>)}
          </Select>
        </Field>
        <p className="hint" role="status">{count === 1 ? '1 registo' : `${count} registos`}</p>
      </div>
      {problem ? <div role="alert"><ErrorText error={problem} /></div> : null}
      {!count ? (
        <div className="empty">{acc.accounts.length ? `Sem movimentos ${where}${filter.account ? ` em «${filter.account}»` : ''}.` : 'Ainda não tens outras contas. Cria a primeira nas Definições.'}</div>
      ) : phone ? months.map((m) => (
        <section key={m.month} className="entry-month" aria-label={monthName(m.month, year)}>
          <h3>{title(m)}</h3>
          <ul className="phone-list">
            {m.items.map((e) => (
              <li key={entryKey(e)} className="phone-list__row">
                <div className="phone-list__line">
                  <span className="phone-list__name">{e.source ? <Ends source={e.source} target={e.target} /> : endName(e.target)}</span>
                  <b className="phone-list__value">{entryAmount(e)}</b>
                </div>
                {(!e.source || noteOf(e)) && <div className="phone-list__line phone-list__line--sub"><span>{[!e.source && 'Rendimento', noteOf(e)].filter(Boolean).join(' · ')}</span></div>}
                <div className="phone-list__actions">{buttons(e)}</div>
              </li>
            ))}
          </ul>
        </section>
      )) : (
        <div className="table-wrap">
          <table className="entry-table">
            <thead><tr><th scope="col">De</th><th scope="col">Para</th><th scope="col" className="num">Valor</th><th scope="col">Nota</th><th scope="col"><span className="sr-only">Ações</span></th></tr></thead>
            {months.map((m) => (
              <tbody key={m.month}>
                <tr className="entry-table__month"><th scope="rowgroup" colSpan={5}>{title(m)}</th></tr>
                {m.items.map((e) => (
                  <tr key={entryKey(e)}>
                    <td>{e.source ? endName(e.source) : <span className="badge">Rendimento</span>}</td>
                    <td>{endName(e.target)}</td>
                    <td className="num">{entryAmount(e)}</td>
                    <td className="muted">{noteOf(e)}</td>
                    <td><div className="entry-table__actions">{buttons(e)}</div></td>
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
      )}
      {editing && (
        <EntryDialog acc={acc} ws={ws} year={year} filter={filter} {...editing} onClose={() => setEditing(null)} onDone={(msg) => { saved.current = true; onDone(msg) }}
          onConflict={(e) => { setStale(e); setEditing(null); void refresh() }} />
      )}
    </section>
  )
}

/** A new movement or income, or an existing one with every field to change. */
function EntryDialog({ acc, ws, year, filter, type, entry, onClose, onDone, onConflict }: {
  acc: Accounts; ws: string; year: number; filter: EntryFilter; type: EntryType; entry?: AccountEntry
  onClose: () => void; onDone: (msg: string) => void; onConflict: (e: unknown) => void
}) {
  const qc = useQueryClient()
  const formId = useId()
  const words = WORDS[type]
  const income = type === 'rendimento'
  const [thisYear, thisMonth] = yearMonth(acc.today)
  const active = acc.accounts.filter((a) => a.active)
  const preset = filter.account ?? (active.length === 1 ? active[0].name : null)
  const [source, setSource] = useState<MoveEnd | null>(entry ? entry.source : MAIN_END)
  const [target, setTarget] = useState<MoveEnd | null>(entry?.target ?? (preset ? accountEnd(preset) : null))
  const [month, setMonth] = useState(entry?.month ?? filter.month ?? (year === thisYear ? thisMonth : year > thisYear ? 1 : 12))
  const [amount, setAmount] = useState<number | null>(entry ? Math.abs(entry.amount) : null)
  const [invalid, setInvalid] = useState(false)
  const [loss, setLoss] = useState(income && (entry?.amount ?? 0) < 0)
  const [note, setNote] = useState(entry?.note ?? '')
  const [inIncome, setInIncome] = useState(!!entry?.income)
  const [link, setLink] = useState(entry?.income ?? '')
  const [until, setUntil] = useState<number | null>(null)

  const back = !income && source?.kind === 'account' && target?.kind === 'main'
  const linked = back && inIncome
  const canRepeat = !entry && month < 12 && !linked
  const last = canRepeat && until != null ? Math.max(until, month + 1) : null
  const known = (e: MoveEnd | null) => !!e && (e.kind !== 'account' || acc.accounts.some((a) => a.name === e.name))
  const gone = [source, target].find((e) => e && !known(e))
  const ready = !!amount && !invalid && known(target) && (income || (known(source) && endKey(source) !== endKey(target))) && (!linked || !!link)

  const save = useMutation({
    mutationFn: () => {
      const body = {
        type, year, month, amount: income && loss ? -amount! : amount!, source: income ? null : source, target: target!,
        note: note.trim() || null, income: linked ? link : null,
      }
      return entry ? api.updateMovement(ws, entry.row, { ...body, expected: shownOf(entry) }) : api.addMovement(ws, { ...body, until_month: last })
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: qk.ws(ws) })
      const what = income ? `Rendimento de ${fmt.eurSigned(loss ? -amount! : amount!)}` : `Movimento de ${fmt.eur(amount)}`
      onDone(`${what} ${entry ? 'alterado' : last ? 'adicionado em cada mês,' : 'adicionado'} ${monthsText(month, last ?? month, year)}`)
      onClose()
    },
    onError: (e) => { if (isConflict(e)) onConflict(e) },
  })
  const close = () => { if (!save.isPending) onClose() }
  const chooseSource = (next: MoveEnd | null) => {
    setSource(next)
    // the other end stays when it still makes sense: money never goes between the main account and outside (that is an
    // expense or an income), nor to where it was
    if (endKey(next) === endKey(target) || (next?.kind !== 'account' && target?.kind !== 'account')) setTarget(null)
  }

  const from = source?.kind === 'main' ? acc.main : source?.kind === 'account' ? acc.balances[source.name ?? ''] : undefined
  const saldo = income || entry ? null : from?.find((p) => p.year === year && p.month === month)?.saldo ?? null
  const effect = income ? null : effectOf(source, target, linked)
  const accountOptions = (current: MoveEnd | null, not?: MoveEnd | null) => {
    const list = acc.accounts.filter((a) => (a.active || a.name === current?.name) && a.name !== not?.name)
    return <>
      {list.map((a) => <option key={a.name} value={endKey(accountEnd(a.name))}>{a.name}</option>)}
      {current?.kind === 'account' && !known(current) && <option value={endKey(current)}>{current.name} (conta apagada)</option>}
    </>
  }

  return (
    <Dialog onClose={close} title={entry ? words.edit : words.add} size="md"
      footer={<>
        <Button onClick={close} aria-disabled={save.isPending || undefined}>Cancelar</Button>
        <Button variant="primary" type="submit" form={formId} loading={save.isPending} disabled={!ready}>{entry ? 'Guardar' : 'Adicionar'}</Button>
      </>}>
      <form id={formId} className="form entry-form" onSubmit={(e) => { e.preventDefault(); if (ready && !save.isPending) save.mutate() }}>
        {income ? (
          <Field label="Conta">
            <Select value={endKey(target)} onChange={(e) => setTarget(endOf(e.target.value))}>
              <option value="">Escolhe a conta…</option>
              {accountOptions(target)}
            </Select>
          </Field>
        ) : <>
          <div className="row-2">
            <Field label="De">
              <Select value={endKey(source)} onChange={(e) => chooseSource(endOf(e.target.value))}>
                <option value={endKey(MAIN_END)}>{endName(MAIN_END)}</option>
                {accountOptions(source)}
                <option value={endKey(OUTSIDE)}>{endName(OUTSIDE)}</option>
              </Select>
            </Field>
            <Field label="Para">
              <Select value={endKey(target)} onChange={(e) => setTarget(endOf(e.target.value))}>
                <option value="">Escolhe a conta…</option>
                {source?.kind === 'account' && <option value={endKey(MAIN_END)}>{endName(MAIN_END)}</option>}
                {accountOptions(target, source)}
                {source?.kind === 'account' && <option value={endKey(OUTSIDE)}>{endName(OUTSIDE)}</option>}
              </Select>
            </Field>
          </div>
          {effect && <p className="hint">{effect}</p>}
        </>}
        <div className="row-2">
          <Field label={`Mês (${year})`}>
            <Select value={month} onChange={(e) => setMonth(Number(e.target.value))}>
              {MONTHS_LONG.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
            </Select>
          </Field>
          <Field label="Valor em euros">
            <NumberField value={amount} onValueChange={(v, s) => { setAmount(v); setInvalid(s.invalid) }} allowNegative={false} suffix="€" width="full" data-autofocus />
          </Field>
        </div>
        {income && (
          <Field label="A conta">
            <Segmented value={loss ? 'perdeu' : 'ganhou'} onChange={(v) => setLoss(v === 'perdeu')} options={[['ganhou', 'Ganhou valor'], ['perdeu', 'Perdeu valor']]} />
          </Field>
        )}
        {back && <>
          <label className="check-inline"><input type="checkbox" checked={inIncome} onChange={(e) => setInIncome(e.target.checked)} /> Já o registei como receita</label>
          {inIncome && <IncomePick ws={ws} year={year} month={month} value={link} onChange={(text, value) => { setLink(text); if (value && !amount) setAmount(value) }} />}
        </>}
        {gone && <p className="notice">A conta «{gone.name}» já não existe. Para guardares, escolhe outra. Também podes apagar este movimento.</p>}
        <Field label="Nota (opcional)" hint={entry?.fixed_note ? 'Esta nota identifica as passagens automáticas antigas, por isso não se muda.' : undefined}>
          <Input value={note} readOnly={entry?.fixed_note} onChange={(e) => setNote(e.target.value)} placeholder={income ? 'ex.: juros' : 'ex.: poupança do mês'} />
        </Field>
        {canRepeat && (
          <div className="entry-repeat">
            <label className="check-inline"><input type="checkbox" checked={until != null} onChange={(e) => setUntil(e.target.checked ? 12 : null)} /> Repetir nos meses seguintes</label>
            {last != null && (
              <Field label="Até" hint={`Fica um registo em cada mês, ${monthsText(month, last, year)}.`}>
                <Select value={last} onChange={(e) => setUntil(Number(e.target.value))}>
                  {MONTHS_LONG.map((m, i) => i + 1 > month && <option key={m} value={i + 1}>{m}</option>)}
                </Select>
              </Field>
            )}
          </div>
        )}
        {amount != null && saldo != null && amount > saldo + 0.005 && !isFuture(acc.today, year, month) && (
          <p className="notice">O valor é maior do que o saldo {source?.kind === 'main' ? 'da conta principal' : 'da conta'} em {MONTH_SHORT[month - 1]} {year} ({fmt.eur(saldo)}).</p>
        )}
        <ErrorText error={isConflict(save.error) ? null : save.error} />
      </form>
    </Dialog>
  )
}

/** The income already recorded that this money is, the closest ones to the month first. */
function IncomePick({ ws, year, month, value, onChange }: { ws: string; year: number; month: number; value: string; onChange: (link: string, amount?: number) => void }) {
  const hist = useQuery({ queryKey: qk.incomeHistory(ws), queryFn: () => api.incomeHistory(ws) })
  const items = (hist.data?.items ?? []).filter((i) => i.year === year && !i.is_future && i.amount > 0)
    .sort((a, b) => Math.abs(a.month - month) - Math.abs(b.month - month) || b.amount - a.amount)
  const text = (i: OtherIncomeItem) => `${MONTH_SHORT[i.month - 1]} · ${[i.category, i.description ?? i.note].filter(Boolean).join(' · ') || 'sem descrição'} · ${fmt.eur(i.amount)}`
  const linkOf = (i: OtherIncomeItem) => `Receitas ${String(year).slice(2)} · ${text(i)}`
  return (
    <Field label={`Receita de ${year}`} hint="As mais próximas do mês aparecem primeiro.">
      <Select value={value} onChange={(e) => onChange(e.target.value, items.find((i) => linkOf(i) === e.target.value)?.amount)}>
        <option value="">{hist.isLoading ? 'A carregar…' : items.length ? 'Escolhe a receita…' : `Sem outras receitas em ${year}`}</option>
        {value && !items.some((i) => linkOf(i) === value) && <option value={value}>{value}</option>}
        {items.map((i) => <option key={`${i.month}|${i.index}`} value={linkOf(i)}>{text(i)}</option>)}
      </Select>
    </Field>
  )
}
