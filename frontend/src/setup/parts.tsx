/** Small pieces the setup's steps share: a list input with its error, the undo line (§5.5) and a row's menu (§5.2). */
import { useEffect, useId, useRef, useState, type InputHTMLAttributes, type KeyboardEvent, type Ref } from 'react'
import { Button } from '../primitives/Button'
import { Icon } from '../primitives/Icon'
import { fieldId } from './ctl'
import type { FieldKey } from './validate'

/** A text input of a list (a person, a category, a group, an account): named by aria-label, its error under it,
 *  linked with aria-describedby (§6). Never maxLength (it would cut a paste silently, §5.1). */
export function ListInput({ fieldKey, error, className, ref, ...rest }: InputHTMLAttributes<HTMLInputElement> & {
  fieldKey: FieldKey; error: string | null; ref?: Ref<HTMLInputElement>
}) {
  const errId = `${fieldId(fieldKey)}-error`
  return (
    <span className="setup-input">
      <input ref={ref} {...rest} id={fieldId(fieldKey)} type="text" autoComplete="off" spellCheck={false}
        className={['ui-input', className].filter(Boolean).join(' ')}
        aria-invalid={error ? true : undefined} aria-describedby={[rest['aria-describedby'], error && errId].filter(Boolean).join(' ') || undefined} />
      {error && <span className="ui-field__error" id={errId}><Icon name="error" size={16} />{error}</span>}
    </span>
  )
}

/** The «Desfazer» of the undo line (one at a time on screen). Whoever removes something moves the focus here
 *  (§7), once: `ctl.focusLater(UNDO_ID)`. The line never takes the focus by itself: it changes place when the
 *  list grows, and would take it from the field the person is writing in (a space would then undo). */
export const UNDO_ID = 'setup-undo'

/** «Categoria «Supermercado» removida. [Desfazer]»: in the place of what was removed, with no time limit (not a
 *  toast, WCAG 2.2.1). `blocked`: why it cannot come back now (the list is full), said next to the button. */
export function UndoLine({ text, onUndo, blocked = null }: { text: string; onUndo: () => void; blocked?: string | null }) {
  return (
    <div className="setup-undo">
      <Icon name="undo" size={18} />
      <span className="setup-undo__text">{text}</span>
      <Button id={UNDO_ID} variant="ghost" size="sm" aria-disabled={blocked ? true : undefined}
        aria-describedby={blocked ? `${UNDO_ID}-why` : undefined} onClick={() => { if (!blocked) onUndo() }}>Desfazer</Button>
      {blocked && <span className="setup-muted" id={`${UNDO_ID}-why`}>{blocked}</span>}
    </div>
  )
}

export type MenuItem = {
  label: string
  /** shown at the right of the item («Alt+↑», «Delete») */
  keys?: string
  /** why it cannot be used now: the item stays, aria-disabled, with this as its description (§5.2) */
  disabled?: string | null
  onSelect?: () => void
  /** a submenu (opens with →, closes with ← or Esc) */
  items?: MenuItem[]
  /** Delete with the menu open runs this item */
  isDelete?: boolean
}

const itemsOf = (el: HTMLElement | null) => [...(el?.querySelectorAll<HTMLElement>(':scope > li > [role=menuitem]') ?? [])]

/** «Mais ações» of a row: a menu button and a menu (WAI-ARIA APG menu button): Enter, Space or ↓ open it on
 *  the first item that can be used; ↑ ↓ Home End move; → opens a submenu, ← and Esc close it; Esc or a click
 *  outside closes the menu and gives the focus back to the button. */
export function RowMenu({ label, items, menuLabel }: { label: string; items: MenuItem[]; menuLabel: string }) {
  const [open, setOpen] = useState(false)
  const [sub, setSub] = useState<number | null>(null)
  const wrap = useRef<HTMLDivElement>(null)
  const btn = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const subList = useRef<HTMLUListElement>(null)
  const id = useId()

  const close = (focusButton: boolean) => {
    setOpen(false)
    setSub(null)
    if (focusButton) btn.current?.focus()
  }
  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => { if (!wrap.current?.contains(e.target as Node)) close(false) }
    document.addEventListener('pointerdown', onDown)
    return () => document.removeEventListener('pointerdown', onDown)
  }, [open])
  useEffect(() => {
    if (!open) return
    const all = itemsOf(list.current)
    ;(all.find((el) => el.getAttribute('aria-disabled') !== 'true') ?? all[0])?.focus()
  }, [open])
  useEffect(() => {
    if (sub == null) return
    const all = itemsOf(subList.current)
    ;(all.find((el) => el.getAttribute('aria-disabled') !== 'true') ?? all[0])?.focus()
  }, [sub])

  const run = (it: MenuItem) => {
    if (it.disabled) return
    close(false)
    it.onSelect?.()
  }
  const onKey = (level: 'main' | 'sub') => (e: KeyboardEvent<HTMLUListElement>) => {
    const all = itemsOf(level === 'main' ? list.current : subList.current)
    const i = all.indexOf(document.activeElement as HTMLElement)
    const go = (n: number) => { e.preventDefault(); all[(n + all.length) % all.length]?.focus() }
    switch (e.key) {
      case 'ArrowDown': return go(i + 1)
      case 'ArrowUp': return go(i - 1)
      case 'Home': return go(0)
      case 'End': return go(all.length - 1)
      case 'Escape':
        e.preventDefault()
        e.stopPropagation()
        if (level === 'sub') { const parent = sub; setSub(null); if (parent != null) itemsOf(list.current)[parent]?.focus() } else close(true)
        return
      case 'ArrowLeft':
        if (level === 'sub') { e.preventDefault(); const parent = sub; setSub(null); if (parent != null) itemsOf(list.current)[parent]?.focus() }
        return
      case 'Tab': close(false); return
      case 'Delete': {
        const del = items.find((it) => it.isDelete)
        if (del && !del.disabled) { e.preventDefault(); run(del) }
        return
      }
    }
  }

  const renderItems = (its: MenuItem[], level: 'main' | 'sub') => its.map((it, i) => {
    const reasonId = `${id}-${level}-${i}-why`
    const hasSub = !!it.items
    return (
      <li key={it.label} role="none">
        <button type="button" role="menuitem" tabIndex={-1} className="setup-menu__item"
          aria-disabled={it.disabled ? true : undefined} aria-describedby={it.disabled ? reasonId : undefined}
          aria-haspopup={hasSub ? 'menu' : undefined} aria-expanded={hasSub ? sub === i : undefined}
          onClick={() => { if (hasSub) { if (!it.disabled) setSub(sub === i ? null : i) } else run(it) }}
          onKeyDown={(e) => { if (hasSub && e.key === 'ArrowRight' && !it.disabled) { e.preventDefault(); setSub(i) } }}>
          <span>{it.label}</span>
          {it.keys && <span className="setup-menu__keys" aria-hidden>{it.keys}</span>}
          {hasSub && <Icon name="chevronRight" size={16} />}
          {it.disabled && <span className="sr-only" id={reasonId}>{it.disabled}</span>}
        </button>
        {hasSub && sub === i && (
          <ul ref={subList} role="menu" aria-label={it.label} className="setup-menu setup-menu--sub" onKeyDown={onKey('sub')}>
            {renderItems(it.items!, 'sub')}
          </ul>
        )}
      </li>
    )
  })

  return (
    <div className="setup-menu-wrap" ref={wrap}>
      <button ref={btn} type="button" className="ui-icon-button ui-icon-button--ghost" aria-label={label}
        aria-haspopup="menu" aria-expanded={open} aria-controls={open ? `${id}-menu` : undefined}
        onClick={() => (open ? close(true) : setOpen(true))}
        onKeyDown={(e) => { if (e.key === 'ArrowDown' && !open) { e.preventDefault(); setOpen(true) } }}>
        <Icon name="more" size={20} />
      </button>
      {open && (
        <ul ref={list} id={`${id}-menu`} role="menu" aria-label={menuLabel} className="setup-menu" onKeyDown={onKey('main')}>
          {renderItems(items, 'main')}
        </ul>
      )}
    </div>
  )
}
