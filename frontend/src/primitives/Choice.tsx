import { PHONE, useMedia } from '../useMedia'
import { Segmented, type SegmentedOption } from './Segmented'

/**
 * One of several options that do not fit in a row on a phone (telemovel.md §7.9): a Segmented, and below 768 px a
 * native <select> with the same name and options. For more than 3 options, or 3 long ones; up to 3 short ones stay
 * a Segmented on every width.
 */
export function Choice<T extends string>({ value, options, onChange, label, labelledBy, describedBy, className }: {
  value: T
  options: readonly SegmentedOption<T>[]
  onChange: (v: T) => void
  /** its accessible name, when it is not inside a <Field> */
  label?: string
  labelledBy?: string
  describedBy?: string
  className?: string
}) {
  const phone = useMedia(PHONE)
  if (!phone) {
    return <Segmented value={value} options={options} onChange={onChange} label={label} labelledBy={labelledBy} describedBy={describedBy} className={className} />
  }
  return (
    <select className={`ui-select ui-choice${className ? ` ${className}` : ''}`} value={value}
      aria-label={labelledBy ? undefined : label} aria-labelledby={labelledBy} aria-describedby={describedBy}
      onChange={(e) => onChange(e.target.value as T)}>
      {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  )
}
