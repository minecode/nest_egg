import { cloneElement, isValidElement, useEffect, useId, useRef, type KeyboardEvent as ReactKeyboardEvent, type ReactElement, type ReactNode } from 'react'

export function Modal({ title, onClose, children, width = 560 }: {
  title: string; onClose: () => void; children: ReactNode; width?: number
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title} style={{ maxWidth: width }}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="icon" onClick={onClose} aria-label="Fechar">✕</button>
        </div>
        {children}
      </div>
    </div>
  )
}

/** A labelled control. The hint is not part of the control's name: it is linked with aria-describedby.
 *  Around a <Segmented> (a radio group) the label names the group instead of wrapping it (QA-D3). */
export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  const id = useId()
  const hintId = hint ? `${id}-hint` : undefined
  const only = isValidElement(children) ? (children as ReactElement<Record<string, unknown>>) : null
  if (only?.type === Segmented) {
    return (
      <div className="field">
        <span className="field-label" id={`${id}-label`}>{label}</span>
        {cloneElement(only, { labelledBy: `${id}-label`, describedBy: hintId })}
        {hint && <span className="field-hint" id={hintId}>{hint}</span>}
      </div>
    )
  }
  return (
    <div className="field">
      <label className="field-main">
        <span className="field-label">{label}</span>
        {only && hintId ? cloneElement(only, { 'aria-describedby': hintId }) : children}
      </label>
      {hint && <span className="field-hint" id={hintId}>{hint}</span>}
    </div>
  )
}

/** A radio group drawn as buttons: one tab stop (the checked option), arrows/Home/End move and select. */
export function Segmented<T extends string>({ value, options, onChange, label, labelledBy, describedBy }: {
  value: T; options: [T, string][]; onChange: (v: T) => void; label?: string; labelledBy?: string; describedBy?: string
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
    <div className="seg" role="radiogroup" ref={group} onKeyDown={onKeyDown}
      aria-label={labelledBy ? undefined : label} aria-labelledby={labelledBy} aria-describedby={describedBy}>
      {options.map(([v, l], i) => (
        <button type="button" key={v} role="radio" aria-checked={value === v} tabIndex={i === current ? 0 : -1}
          className={value === v ? 'on' : ''} onClick={() => onChange(v)}>{l}</button>
      ))}
    </div>
  )
}

export function ErrorText({ error }: { error: unknown }) {
  if (!error) return null
  return <div className="form-error">⚠ {error instanceof Error ? error.message : String(error)}</div>
}
