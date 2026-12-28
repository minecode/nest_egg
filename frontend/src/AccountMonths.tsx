import { Fragment, useState } from 'react'
import { isFuture, yearMonth, type EntryFilter } from './entriesData'
import { fmt, MONTH_SHORT, SERIES, type Account, type AccountPoint, type Accounts, type Bucket } from './api'
import { useColor } from './colorsContext'
import { monthName } from './expensesData'
import { MONTHS_LONG } from './overviewData'
import { IconButton } from './primitives/IconButton'
import { PHONE, useMedia } from './useMedia'

const BUCKET_HINT: Record<Bucket, string> = {
  Investimento: 'Contas para o total de Investimento',
  'Poupança': 'Contas para o total de Poupança',
  'Outras contas': 'Contas para o total de Outras contas',
}
const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1)
const FLOWS = [['entradas', 'Entradas'], ['saidas', 'Saídas'], ['rendimento', 'Rendimento']] as const

type Props = { acc: Accounts; year: number; list: Account[]; onPick: (f: EntryFilter) => void }

/**
 * Contas › Mês a mês (#334): the totals of each account in the 12 months of the year, only to read. Choosing a month
 * or an account shows its movements in the list. On a phone, one month at a time (telemovel.md §7.5, decision D6).
 */
export function AccountMonths({ acc, year, onPick }: { acc: Accounts; year: number; onPick: (f: EntryFilter) => void }) {
  const phone = useMedia(PHONE)
  const [showInactive, setShowInactive] = useState(false)
  const list = acc.accounts.filter((a) => showInactive || a.active)
  const props: Props = { acc, year, list, onPick }
  return (
    <section className="card span-12">
      <div className="card-head">
        <div>
          <h2>Mês a mês em {year}</h2>
          <p className="hint">Quanto entrou, quanto saiu e quanto rendeu cada conta{phone ? '.' : ', em euros. Escolhe um mês ou uma conta para veres os movimentos.'}</p>
        </div>
        {acc.accounts.some((a) => !a.active) && (
          <label className="check-inline"><input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} /> Mostrar inativas</label>
        )}
      </div>
      {phone ? <OneMonth {...props} /> : <WholeYear {...props} />}
    </section>
  )
}

const byBucket = (acc: Accounts, list: Account[]) => acc.buckets.map((b) => ({ bucket: b, accounts: list.filter((a) => a.bucket === b) })).filter((g) => g.accounts.length)
const pointAt = (acc: Accounts, account: string, year: number, month: number): AccountPoint | undefined =>
  acc.balances[account]?.find((p) => p.year === year && p.month === month)

function WholeYear({ acc, year, list, onPick }: Props) {
  const color = useColor()
  const cls = (m: number) => (isFuture(acc.today, year, m) ? 'future' : undefined)
  const main = acc.main.filter((p) => p.year === year)
  return (
    <div className="table-wrap">
      <table className="acc-grid">
        <thead>
          <tr>
            <th scope="col">Conta</th><th scope="col"><span className="sr-only">Valor</span></th>
            {MONTHS.map((m) => (
              <th key={m} scope="col" className={cls(m)}>
                <button type="button" className="link" aria-label={`${MONTHS_LONG[m - 1]}: ver os movimentos`} onClick={() => onPick({ month: m, account: null })}>{MONTH_SHORT[m - 1]}</button>
              </th>
            ))}
            <th scope="col">Total</th>
          </tr>
        </thead>
        <tbody>
          <tr className="bucket"><td colSpan={15}>Conta principal</td></tr>
          <tr>
            <td>Disponível</td><td className="sub">saldo</td>
            {MONTHS.map((m) => <td key={m} className={cls(m)}>{fmt.num(main.find((x) => x.month === m)?.saldo)}</td>)}
            <td />
          </tr>
          {byBucket(acc, list).map((g) => (
            <Fragment key={g.bucket}>
              <tr className="bucket"><td colSpan={15}>{g.bucket} <small>{BUCKET_HINT[g.bucket]}</small></td></tr>
              {g.accounts.map((a) => {
                const points = MONTHS.map((m) => pointAt(acc, a.name, year, m))
                const flows = FLOWS.filter(([f]) => f !== 'saidas' || points.some((p) => p?.saidas))
                return (
                  <Fragment key={a.name}>
                    {flows.map(([f, label], i) => (
                      <tr key={f}>
                        {i === 0 && (
                          <td rowSpan={flows.length + 1} className="acc-grid__name">
                            <i className="swatch" style={{ background: color('accounts', a.name, SERIES[acc.accounts.indexOf(a) % SERIES.length]) }} />
                            <button type="button" className="link" aria-label={`${a.name}: ver os movimentos`} onClick={() => onPick({ month: null, account: a.name })}>{a.name}</button>
                            <div className="hint">{a.type}{a.active ? '' : ' · inativa'}</div>
                          </td>
                        )}
                        <td className="sub">{label.toLowerCase()}</td>
                        {points.map((p, m) => <td key={m} className={cls(m + 1)}>{p?.[f] ? fmt.num(p[f]) : <span className="muted" aria-label="nada">–</span>}</td>)}
                        <td>{fmt.num(points.reduce((s, p) => s + (p?.[f] ?? 0), 0))}</td>
                      </tr>
                    ))}
                    <tr>
                      <td className="sub">saldo</td>
                      {points.map((p, m) => <td key={m} className={cls(m + 1)}>{fmt.num(p?.saldo)}</td>)}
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

/** One month (phones): the Disponível, then each account with what moved in it and its saldo. */
function OneMonth({ acc, year, list, onPick }: Props) {
  const color = useColor()
  const [thisYear, thisMonth] = yearMonth(acc.today)
  const [month, setMonth] = useState(year === thisYear ? thisMonth : 12)
  const main = acc.main.find((p) => p.year === year && p.month === month)
  return (
    <div className="acc-month">
      <div className="dash-desp__step" role="group" aria-label="Mês dos totais">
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
              const p = pointAt(acc, a.name, year, month)
              return (
                <li key={a.name} className="phone-list__row">
                  <div className="phone-list__line">
                    <span className="phone-list__name"><i className="swatch" style={{ background: color('accounts', a.name, SERIES[acc.accounts.indexOf(a) % SERIES.length]) }} />{a.name}</span>
                    <span className="phone-list__value"><span className="muted">Saldo </span><b>{fmt.eur(p?.saldo)}</b></span>
                  </div>
                  <div className="phone-list__line phone-list__line--sub"><span>{a.type}{a.active ? '' : ' · inativa'}</span></div>
                  {FLOWS.filter(([f]) => p?.[f]).map(([f, label]) => <p key={f} className="acc-month__flow"><span>{label}</span><span>{fmt.eurSigned(p![f])}</span></p>)}
                </li>
              )
            })}
          </ul>
        </section>
      ))}
      <button type="button" onClick={() => onPick({ month, account: null })}>Ver movimentos de {MONTHS_LONG[month - 1]}</button>
    </div>
  )
}
