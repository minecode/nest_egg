import { fmt, MONTH_SHORT } from './api'
import { INCOMPLETE_LABEL, type AlertTarget, type Incomplete, type IncompleteEntry } from './incomplete'
import { SidePanel } from './primitives/SidePanel'

function Group({ title, entries, year, onGo }: { title: string; entries: IncompleteEntry[]; year: number; onGo: (t: AlertTarget, instant: boolean, month: number) => void }) {
  if (!entries.length) return null
  return (
    <section className="incomplete-group">
      <h3>{title} <span className="incomplete-n">{entries.length}</span></h3>
      <ul className="incomplete-list">
        {entries.map((e) => (
          <li key={e.key}>
            {/* one name with commas, so the parts are not read glued together */}
            <button type="button" className="incomplete-row" onClick={(ev) => onGo(e.target, ev.detail === 0, e.month)}
              aria-label={`${MONTH_SHORT[e.month - 1]} ${year}, ${e.label}, ${e.missing}, ${fmt.eur(e.amount)}`}>
              <span className="incomplete-month">{MONTH_SHORT[e.month - 1]} {year}</span>
              <span className="incomplete-what">
                <span className="incomplete-label">{e.label}</span>
                <span className="incomplete-missing">{e.missing}</span>
              </span>
              <span className="incomplete-amount">{fmt.eur(e.amount)}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** «Por completar» in the side panel (painel.md §3.7, decision 32): the year's expenses and incomes with
 *  no description or category, months up to today; each row leads to where it is completed. */
export function IncompletePanel({ id, data, onClose, onGo, returnFocus }: {
  id: string; data: Incomplete; onClose: () => void
  /** `instant`: activated from the keyboard (no page transition) */
  onGo: (t: AlertTarget, instant: boolean, month: number) => void
  returnFocus: () => HTMLElement | null
}) {
  const empty = !data.expenses.length && !data.incomes.length
  return (
      <SidePanel id={id} title={INCOMPLETE_LABEL} onClose={onClose} returnFocus={returnFocus}
        description="Despesas e receitas sem descrição ou sem categoria, até hoje.">
        {empty
          ? (
            <div className="incomplete-empty" role="status">
              <p className="incomplete-empty-title">Está tudo completo.</p>
              <p>Todas as despesas e receitas de {data.year} têm descrição e categoria.</p>
            </div>
          )
          : <>
            <Group title="Despesas" entries={data.expenses} year={data.year} onGo={onGo} />
            <Group title="Receitas" entries={data.incomes} year={data.year} onGo={onGo} />
          </>}
      </SidePanel>
  )
}
