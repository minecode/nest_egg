import { useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'

export type TabItem = { id: string; label: string; content: ReactNode }

/**
 * Tabs that switch content inside a page (APG tabs, automatic activation): one tab stop, arrows /
 * Home / End move and select, each panel is labelled by its tab. Not for moving between pages: the
 * sub-navigation is a <nav> with aria-current (fundacao-frontend.md §4.1).
 */
export function Tabs({ label, items, value, onChange }: {
  label: string
  items: TabItem[]
  /** Controlled selection; uncontrolled (first tab) when left out. */
  value?: string
  onChange?: (id: string) => void
}) {
  const [own, setOwn] = useState(items[0]?.id)
  const selected = value ?? own
  const base = useId()
  const list = useRef<HTMLDivElement>(null)
  const index = Math.max(0, items.findIndex((t) => t.id === selected))
  const select = (id: string) => { setOwn(id); onChange?.(id) }

  const onKeyDown = (e: ReactKeyboardEvent) => {
    const n = items.length
    const next = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: n - 1 }[e.key]
    if (next === undefined) return
    e.preventDefault()
    const i = (next + n) % n
    select(items[i].id)
    list.current?.querySelectorAll<HTMLButtonElement>('[role=tab]')[i]?.focus()
  }

  return (
    <div className="ui-tabs">
      <div className="ui-tabs__list" role="tablist" aria-label={label} ref={list} onKeyDown={onKeyDown}>
        {items.map((t, i) => (
          <button key={t.id} type="button" role="tab" id={`${base}-tab-${t.id}`} aria-controls={`${base}-panel-${t.id}`}
            aria-selected={i === index} tabIndex={i === index ? 0 : -1} className="ui-tabs__tab" onClick={() => select(t.id)}>
            {t.label}
          </button>
        ))}
      </div>
      {items.map((t, i) => (
        <div key={t.id} role="tabpanel" id={`${base}-panel-${t.id}`} aria-labelledby={`${base}-tab-${t.id}`}
          className="ui-tabs__panel" hidden={i !== index} tabIndex={0}>
          {t.content}
        </div>
      ))}
    </div>
  )
}
