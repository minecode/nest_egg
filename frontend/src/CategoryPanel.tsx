import { fmt, MONTH_SHORT, type Analytics } from './api'
import { SidePanel } from './primitives/SidePanel'
import { categoryChanges, changesScope } from './yearData'

/** A category: each month of the year against the same month of the year before, and the totals of the months both
 *  have closed (the comparison of «O que mudou»). */
export function CategoryPanel({ a, year, catKey, name, todayIso, onClose }: { a: Analytics; year: number; catKey: string; name: string; todayIso: string; onClose: () => void }) {
  const ch = categoryChanges(a, year, todayIso)
  const val = (y: number, m: number) => {
    const x = a.months.find((r) => r.year === y && r.month === m)
    return x ? x.by_category[catKey] ?? 0 : null
  }
  const months = Array.from({ length: 12 }, (_, i) => i + 1).filter((m) => val(year, m) != null)
  const sum = (y: number) => ch.months.reduce((s, m) => s + (val(y, m) ?? 0), 0)
  const now = sum(year), before = sum(year - 1)
  return (
    <SidePanel title={name} description={ch.months.length ? changesScope(ch.months, year) : `Mês a mês em ${year}.`} onClose={onClose}>
      <table className="dash-table">
        <caption className="sr-only">{`${name}: ${year} face a ${year - 1}, mês a mês`}</caption>
        <thead>
          <tr><th scope="col">Mês</th><th scope="col" className="num">{year}</th><th scope="col" className="num">{year - 1}</th><th scope="col" className="num">Diferença</th></tr>
        </thead>
        <tbody>
          {months.map((m) => {
            const v = val(year, m)!, b = val(year - 1, m)
            return (
              <tr key={m}>
                <th scope="row">{MONTH_SHORT[m - 1]}</th>
                <td className="num">{fmt.eur(v)}</td>
                <td className="num">{b == null ? '—' : fmt.eur(b)}</td>
                <td className="num">{b == null ? '—' : fmt.eurSigned(v - b)}</td>
              </tr>
            )
          })}
        </tbody>
        {ch.months.length > 0 && (
          <tfoot>
            <tr>
              <th scope="row">{ch.months.length === 12 ? 'Ano' : `${MONTH_SHORT[ch.months[0] - 1]} a ${MONTH_SHORT[ch.months.at(-1)! - 1]}`}</th>
              <td className="num">{fmt.eur(now)}</td><td className="num">{fmt.eur(before)}</td><td className="num">{fmt.eurSigned(now - before)}</td>
            </tr>
          </tfoot>
        )}
      </table>
    </SidePanel>
  )
}
