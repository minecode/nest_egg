import { useRef, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'

/** [value, label], [value, label, icon] or [value, label, icon, tooltip]. The tooltip (shown with
 *  `hideLabels`, as the button's title) can say more than the label: «Tema claro» for «Claro». */
export type SegmentedOption<T extends string> = readonly [T, string] | readonly [T, string, ReactNode] | readonly [T, string, ReactNode, string]

/**
 * A radio group drawn as a pill of buttons (APG radio group): one tab stop (the checked option),
 * arrows / Home / End move and select. With `hideLabels` the labels are visually hidden (icons only)
 * and shown as a tooltip (title).
 */
export function Segmented<T extends string>({ value, options, onChange, label, labelledBy, describedBy, hideLabels = false, className }: {
  value: T
  options: readonly SegmentedOption<T>[]
  onChange: (v: T) => void
  label?: string
  labelledBy?: string
  describedBy?: string
  hideLabels?: boolean
  className?: string
}) {
  const group = useRef<HTMLDivElement>(null)
  const current = Math.max(0, options.findIndex(([v]) => v === value))
  const onKeyDown = (e: ReactKeyboardEvent) => {
    const n = options.length
    const next = { ArrowRight: current + 1, ArrowDown: current + 1, ArrowLeft: current - 1, ArrowUp: current - 1, Home: 0, End: n - 1 }[e.key]
    if (next === undefined) return
    e.preventDefault()
    const i = (next + n) % n
    onChange(options[i][0])
    group.current?.querySelectorAll<HTMLButtonElement>('[role=radio]')[i]?.focus()
  }
  return (
    <div className={`seg ui-seg${className ? ` ${className}` : ''}`} role="radiogroup" ref={group} onKeyDown={onKeyDown}
      aria-label={labelledBy ? undefined : label} aria-labelledby={labelledBy} aria-describedby={describedBy}>
      {options.map(([v, l, icon, tip], i) => (
        <button type="button" key={v} role="radio" aria-checked={value === v} tabIndex={i === current ? 0 : -1}
          className={value === v ? 'on' : ''} onClick={() => onChange(v)} title={hideLabels ? tip ?? l : undefined}>
          {icon}
          {hideLabels ? <span className="sr-only">{l}</span> : <span>{l}</span>}
        </button>
      ))}
    </div>
  )
}
