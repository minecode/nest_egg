import { monthBounds } from './itemDates'

/** The optional date of an expense or «Outras receitas» item (#189): a native date input limited to the
 *  chosen month. Empty means no date; it starts empty when adding (owner decision 4, ADR-0006). */
export function ItemDateInput({ year, month, value, onChange, label }: {
  year: number; month: number; value: string; onChange: (iso: string) => void
  /** accessible name when the input has no <Field> label around it */
  label?: string
}) {
  const { min, max } = monthBounds(year, month)
  return <input type="date" min={min} max={max} value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} />
}
