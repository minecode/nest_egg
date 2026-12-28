import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Fragment, useMemo, useRef, useState } from 'react'
import {
  changesText, flipSign, isChanged, moveCells, moveChanges, moveKey, moveText, parseMove, setMove, type MoveCell, type MoveEdits,
  type MoveField, type MoveItem,
} from './accountEdits'
import { api, fmt, MONTH_SHORT, SERIES, type Account, type Accounts, type Bucket } from './api'
import { useColor } from './colorsContext'
import { monthName } from './expensesData'
import { MONTHS_LONG } from './overviewData'
import { IconButton } from './primitives/IconButton'
import { qk } from './queryKeys'
import { ErrorText } from './ui'
import { PHONE, useMedia } from './useMedia'

const BUCKET_HINT: Record<Bucket, string> = {
  Investimento: 'Contas para o total de Investimento',
  'Poupança': 'Contas para o total de Poupança',
  'Outras contas': 'Contas para o total de Outras contas',
}
const FIELD_LABEL: Record<MoveField, string> = { reforco: 'Reforço', rendimento: 'Rendimento' }
const NOT_NUMBERS = 'Há valores que não são números. Corrige os campos assinalados.'
const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1)

type Moves = {
  acc: Accounts; year: number; list: Account[]; cells: Record<string, MoveCell>; edits: MoveEdits
  onEdit: (month: number, account: string, field: MoveField, text: string) => void
}

/**
 * Contas › Movimentos: what went into each account and what it earned, month by month, typed here and saved together
 * (one «Guardar» = one commit). A grid of the year's 12 months; on a phone, one month at a time (telemovel.md §7.5,
 * decision D6). What is typed stays until it is saved or discarded, also when the month or the year changes, and
 * is saved in the year and the month where it was typed (accountEdits.ts).
 */
export function AccountMoves({ acc, ws, year, onDone }: { acc: Accounts; ws: string; year: number; onDone: (msg: string) => void }) {
  const qc = useQueryClient()
  const phone = useMedia(PHONE)
  const heading = useRef<HTMLHeadingElement>(null)
  const [edits, setEdits] = useState<MoveEdits>({})
  const [showInactive, setShowInactive] = useState(false)
  const cells = useMemo(() => moveCells(acc), [acc])
  const { items, count, invalid, years } = moveChanges(edits, cells)
  // the buttons of the phone's bar go away with the changes: the focus moves to the section's title, without scrolling
  const clear = () => { setEdits({}); if (phone) heading.current?.focus({ preventScroll: true }) }
  const save = useMutation({
    mutationFn: (v: { items: MoveItem[]; count: number }) => api.setMovements(ws, v.items),
    onSuccess: async (_r, v) => {
      await qc.invalidateQueries({ queryKey: qk.ws(ws) })
      clear()
      onDone(v.count === 1 ? '1 alteração guardada' : `${v.count} alterações guardadas`)
    },
  })
  const submit = () => save.mutate({ items, count })
  const list = acc.accounts.filter((a) => showInactive || a.active)
  const moves: Moves = {
    acc, year, list, cells, edits,
    onEdit: (month, account, field, text) => setEdits((cur) => setMove(cur, { year, month, account }, field, text)),
  }
  const pending = changesText(count, years, year)
  const actions = <>
    <button type="button" onClick={clear} disabled={!count || save.isPending}>Descartar</button>
    <button type="button" className="primary" onClick={submit} disabled={!count || invalid || save.isPending}>{save.isPending ? 'A guardar…' : 'Guardar'}</button>
  </>
  const error = <ErrorText error={save.error || (invalid ? new Error(NOT_NUMBERS) : null)} />

  return (
    <>
      <section className="card span-12">
        <div className="card-head">
          <div>
            <h2 ref={heading} tabIndex={-1}>Movimentos de {year}</h2>
            <p className="hint">
              Reforço: dinheiro que passaste da conta principal para esta conta. Rendimento: juros, dividendos ou valorização (negativo se perdeu valor).
              Os tipos e as contas configuram-se nas Definições.
            </p>
          </div>
          <div className="inline">
            <label className="check-inline"><input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} /> Mostrar inativas</label>
            {!phone && actions}
          </div>
        </div>
        {/* always in the page, so a screen reader hears the number change */}
        <p className={phone ? 'sr-only' : 'hint acc-pending'} role="status">{pending}</p>
        {!phone && error}
        {phone ? <MonthMoves {...moves} /> : <YearMoves {...moves} />}
        <p className="hint acc-note">O saldo de cada conta é o saldo inicial mais os reforços e os rendimentos, menos as liquidações, até esse mês.</p>
      </section>
      {/* on a phone, pinned above the bottom navigation along the whole page while there is something to save */}
      {phone && count > 0 && (
        <div className="phone-save" role="group" aria-label="Alterações por guardar">
          {error}
          <p aria-hidden>{pending}</p>
          <div className="phone-save__actions">{actions}</div>
        </div>
      )}
    </>
  )
}

const isFuture = (acc: Accounts, year: number, month: number) => {
  const today = new Date(acc.today)
  return year > today.getFullYear() || (year === today.getFullYear() && month > today.getMonth() + 1)
}

const byBucket = (acc: Accounts, list: Account[]) => acc.buckets.map((b) => ({ bucket: b, accounts: list.filter((a) => a.bucket === b) })).filter((g) => g.accounts.length)

/** The year's grid: the accounts by type of total, each with its reforço, rendimento and saldo in 12 months. */
function YearMoves({ acc, year, list, cells, edits, onEdit }: Moves) {
  const color = useColor()
  const main = acc.main.filter((p) => p.year === year)
  const at = (m: number, a: string) => cells[moveKey(year, m, a)]
  const input = (a: string, m: number, field: MoveField) => {
    const key = moveKey(year, m, a)
    const changed = isChanged(edits, cells, key, field)
    return (
      <td key={m} className={`${changed ? 'dirty' : ''} ${isFuture(acc, year, m) ? 'future' : ''}`}>
        <input inputMode="decimal" autoComplete="off" aria-label={`${FIELD_LABEL[field]} em ${a}, ${MONTHS_LONG[m - 1]}`}
          aria-invalid={(changed && parseMove(moveText(edits, cells, key, field)) == null) || undefined}
          value={moveText(edits, cells, key, field)} placeholder="0" onChange={(ev) => onEdit(m, a, field, ev.target.value)} />
      </td>
    )
  }
  return (
    <div className="table-wrap">
      <table className="acc-grid">
        <thead>
          <tr><th>Conta</th><th />{MONTHS.map((m) => <th key={m} className={isFuture(acc, year, m) ? 'future' : ''}>{MONTH_SHORT[m - 1]}</th>)}<th>Total</th></tr>
        </thead>
        <tbody>
          <tr className="bucket"><td colSpan={15}>Conta principal</td></tr>
          <tr>
            <td>Disponível</td><td className="sub">saldo</td>
            {MONTHS.map((m) => { const p = main.find((x) => x.month === m); return <td key={m} className={p?.is_future ? 'future' : ''}>{fmt.eur(p?.saldo)}</td> })}
            <td />
          </tr>
          {byBucket(acc, list).map((g) => (
            <Fragment key={g.bucket}>
              <tr className="bucket"><td colSpan={15}>{g.bucket} <small>{BUCKET_HINT[g.bucket]}</small></td></tr>
              {g.accounts.map((a) => {
                const i = acc.accounts.indexOf(a)
                const tot = (f: 'reforco' | 'rendimento' | 'liquidacao') => MONTHS.reduce((s, m) => s + (at(m, a.name)?.[f] ?? 0), 0)
                const liq = MONTHS.some((m) => at(m, a.name)?.liquidacao)
                return (
                  <Fragment key={a.name}>
                    <tr>
                      <td rowSpan={liq ? 4 : 3} className="acc-grid__name">
                        <i className="swatch" style={{ background: color('accounts', a.name, SERIES[i % SERIES.length]) }} />{a.name}
                        <div className="hint">{a.type}{a.active ? '' : ' · inativa'}</div>
                      </td>
                      <td className="sub">reforço</td>{MONTHS.map((m) => input(a.name, m, 'reforco'))}<td>{fmt.eur(tot('reforco'))}</td>
                    </tr>
                    <tr><td className="sub">rendimento</td>{MONTHS.map((m) => input(a.name, m, 'rendimento'))}<td>{fmt.eur(tot('rendimento'))}</td></tr>
                    {liq && (
                      <tr className="liq-row">
                        <td className="sub" title="Liquidações e transferências: mudam-se em «Liquidar valor»">liquidação</td>
                        {MONTHS.map((m) => { const v = at(m, a.name)?.liquidacao ?? 0; return <td key={m} className={v < 0 ? 'neg' : ''}>{v ? fmt.eur(v) : ''}</td> })}
                        <td>{fmt.eur(tot('liquidacao'))}</td>
                      </tr>
                    )}
                    <tr>
                      <td className="sub">saldo</td>
                      {MONTHS.map((m) => <td key={m} className={isFuture(acc, year, m) ? 'future' : ''}>{fmt.eur(at(m, a.name)?.saldo)}</td>)}
                      <td />
                    </tr>
                  </Fragment>
                )
              })}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** One month (phones): the Disponível to read, then a block for each account with its two fields and its saldo. */
function MonthMoves({ acc, year, list, cells, edits, onEdit }: Moves) {
  const color = useColor()
  const today = new Date(acc.today)
  const [month, setMonth] = useState(year === today.getFullYear() ? today.getMonth() + 1 : 12)
  const main = acc.main.find((p) => p.year === year && p.month === month)
  return (
    <div className="acc-month">
      <div className="dash-desp__step" role="group" aria-label="Mês dos movimentos">
        <IconButton icon="chevronLeft" size="sm" label="Mês anterior" aria-disabled={month === 1 || undefined} onClick={() => setMonth((m) => Math.max(1, m - 1))} />
        <span className="dash-desp__step-name" aria-live="polite">{monthName(month, year)}</span>
        <IconButton icon="chevronRight" size="sm" label="Mês seguinte" aria-disabled={month === 12 || undefined} onClick={() => setMonth((m) => Math.min(12, m + 1))} />
      </div>
      <p className="acc-month__main"><span>Disponível <span className="muted">na conta principal</span></span><b>{fmt.eur(main?.saldo)}</b></p>
      {byBucket(acc, list).map((g) => (
        <section key={g.bucket} aria-label={g.bucket}>
          <h3>{g.bucket}</h3>
          <ul className="phone-list">
            {g.accounts.map((a) => {
              const cell = cells[moveKey(year, month, a.name)]
              return (
                <li key={a.name} className="phone-list__row">
                  <div className="phone-list__line">
                    <span className="phone-list__name"><i className="swatch" style={{ background: color('accounts', a.name, SERIES[acc.accounts.indexOf(a) % SERIES.length]) }} />{a.name}</span>
                    <span className="phone-list__value"><span className="muted">Saldo </span><b>{fmt.eur(cell?.saldo)}</b></span>
                  </div>
                  <div className="phone-list__line phone-list__line--sub"><span>{a.type}{a.active ? '' : ' · inativa'}</span></div>
                  {/* a new month or account mounts new fields, so nothing typed in one shows in the other */}
                  {(['reforco', 'rendimento'] as const).map((f) => (
                    <MoveInput key={`${year}|${month}|${f}`} field={f} account={a.name} month={month}
                      text={moveText(edits, cells, moveKey(year, month, a.name), f)}
                      changed={isChanged(edits, cells, moveKey(year, month, a.name), f)}
                      onChange={(text) => onEdit(month, a.name, f, text)} />
                  ))}
                  {!!cell?.liquidacao && <p className="acc-month__liq"><span>Liquidação</span><span>{fmt.eurSigned(cell.liquidacao)}</span></p>}
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </div>
  )
}

/** A field of the month: its label, the sign and the amount. The iPhone's decimal keyboard has no minus key, so the
 *  sign has its own button (a withdrawal, or a month of losses). */
function MoveInput({ field, account, month, text, changed, onChange }: {
  field: MoveField; account: string; month: number; text: string; changed: boolean; onChange: (text: string) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const name = `${FIELD_LABEL[field]} em ${account}, ${MONTHS_LONG[month - 1]}`
  const bad = parseMove(text) == null
  return (
    <div className={`acc-field${changed ? ' acc-field--changed' : ''}`}>
      <span aria-hidden>{FIELD_LABEL[field]}{changed && <span className="acc-field__mark"> alterado</span>}</span>
      <button type="button" className="acc-field__sign" aria-label={`Trocar o sinal: ${name}`} onClick={() => { onChange(flipSign(text)); input.current?.focus() }}>±</button>
      <input ref={input} inputMode="decimal" autoComplete="off" enterKeyHint="done" aria-label={name} aria-invalid={bad || undefined}
        value={text} placeholder="0" onChange={(e) => onChange(e.target.value)} />
    </div>
  )
}
