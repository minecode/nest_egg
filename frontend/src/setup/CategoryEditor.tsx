/** The category editor of step 3 (assistente.md §5): rename, add, remove (with an inline undo line), reorder
 *  and move categories between groups with the keyboard (Alt+arrows, the row's menu) or the mouse and touch
 *  (drag by the handle). Every move is announced (§7) and keeps the focus on the moved item. */
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { Button } from '../primitives/Button'
import { IconButton } from '../primitives/IconButton'
import { EmptyState } from '../primitives/Feedback'
import * as ed from './editor'
import { isSuggested, suggestedGroups, type Group } from './model'
import { fieldId, type SetupCtl } from './ctl'
import { ListInput, RowMenu, type MenuItem } from './parts'
import { UNDO_ID, UndoLine } from './UndoLine'
import { LIMITS, tidy } from './rules'
import { altKey, countText, removedText, restoredText } from './text'

type Undo =
  | ed.RemovedCategory
  | ed.RemovedGroup
  | { kind: 'reset'; previous: Group[] }

type Drag = { kind: 'category' | 'group'; id: string; startY: number; active: boolean; pointerId: number }
type Drop = { groupId: string; index: number } | { groupIndex: number }

const HIGHLIGHT_MS = 1800

export function CategoryEditor({ ctl }: { ctl: SetupCtl }) {
  const groups = ctl.answers.groups
  const [undo, setUndo] = useState<Undo | null>(null)
  const [moved, setMoved] = useState<string | null>(null)
  const [fresh] = useState(() => new Set<string>())  // categories added and still never named (Esc takes them out)
  const [drag, setDrag] = useState<Drag | null>(null)
  const [drop, setDrop] = useState<Drop | null>(null)
  const dragRef = useRef<Drag | null>(null)
  const dropRef = useRef<Drop | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const cats = ed.countCategories(groups)
  const catsFull = cats >= LIMITS.categories
  const groupsFull = groups.length >= LIMITS.groups
  const CAT_LIMIT = `Podes ter até ${LIMITS.categories} categorias.`
  const GROUP_LIMIT = `Podes ter até ${LIMITS.groups} grupos.`

  useEffect(() => {
    if (!moved) return
    const t = setTimeout(() => setMoved(null), HIGHLIGHT_MS)
    return () => clearTimeout(t)
  }, [moved])

  const setGroups = (next: Group[], key?: string) => ctl.update((a) => ({ ...a, groups: next }), key)

  // ------------------------------------------------------------ moves
  const applyMove = (r: ed.Moved, id: string, kind: 'category' | 'group', caret?: number | null) => {
    if (r.announce) ctl.announce(r.announce)
    if (!r.moved) return
    setGroups(r.groups)
    setMoved(id)
    ctl.focusLater(fieldId(`${kind === 'group' ? 'group' : 'cat'}:${id}`), caret)
  }

  // ------------------------------------------------------------ add / remove / undo
  const addCategory = (groupId: string, index?: number) => {
    if (catsFull) return
    const r = ed.addCategory(groups, groupId, index)
    fresh.add(r.id)
    setGroups(r.groups)
    ctl.focusLater(fieldId(`cat:${r.id}`))
  }
  const addGroup = () => {
    if (groupsFull || catsFull) return
    const r = ed.addGroup(groups)
    fresh.add(r.categoryId)
    setGroups(r.groups)
    ctl.focusLater(fieldId(`group:${r.id}`))
  }
  const removeCategory = (id: string) => {
    const r = ed.removeCategory(groups, id)
    if (!r) return
    setGroups(r.groups)
    setUndo(r.removed)
    ctl.announce(removedText('category', tidy(r.removed.item.name)))
    ctl.focusLater(UNDO_ID)
  }
  const removeGroup = (id: string) => {
    const r = ed.removeGroup(groups, id)
    if (!r) return
    setGroups(r.groups)
    setUndo(r.removed)
    ctl.announce(removedText('group', tidy(r.removed.item.name), r.removed.item.categories.length))
    ctl.focusLater(UNDO_ID)
  }
  // what was removed only comes back within the limits (the list may have grown since)
  const undoBlocked = !undo || undo.kind === 'reset' ? null
    : undo.kind === 'group'
      ? (groupsFull ? GROUP_LIMIT : cats + undo.item.categories.length > LIMITS.categories ? CAT_LIMIT : null)
      : catsFull ? CAT_LIMIT : null
  const doUndo = () => {
    if (!undo || undoBlocked) return
    if (undo.kind === 'reset') {
      setGroups(undo.previous)
      ctl.announce('A tua lista voltou.')
      ctl.focusLater('setup-editor-count')
    } else {
      setGroups(ed.restore(groups, undo))
      ctl.announce(restoredText(undo.kind, tidy(undo.item.name)))
      ctl.focusLater(fieldId(`${undo.kind === 'group' ? 'group' : 'cat'}:${undo.item.id}`))
    }
    setUndo(null)
  }
  const reset = () => {
    setUndo({ kind: 'reset', previous: groups })
    setGroups(suggestedGroups())
    ctl.announce('Lista sugerida reposta.')
    ctl.focusLater(UNDO_ID)
  }

  // ------------------------------------------------------------ keyboard (§5.3)
  const focusGroup = (gi: number) => { const g = groups[gi]; if (g) document.getElementById(fieldId(`group:${g.id}`))?.focus() }
  const caretOf = (e: KeyboardEvent<HTMLInputElement>) => e.currentTarget.selectionStart

  const onCategoryKey = (gi: number, ci: number) => (e: KeyboardEvent<HTMLInputElement>) => {
    const g = groups[gi], c = g.categories[ci]
    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault()
      applyMove(ed.moveCategory(groups, c.id, e.key === 'ArrowUp' ? -1 : 1), c.id, 'category', caretOf(e))
    } else if (e.altKey && (e.key === 'PageDown' || e.key === 'PageUp')) {
      e.preventDefault()
      // down: the next group's name; up: this category's own group name (the one before it on screen)
      focusGroup(e.key === 'PageDown' ? gi + 1 : gi)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (tidy(e.currentTarget.value)) addCategory(g.id, ci + 1)
    } else if (e.key === 'Escape' && fresh.has(c.id) && !e.currentTarget.value) {
      e.preventDefault()
      fresh.delete(c.id)
      const r = ed.removeCategory(groups, c.id)
      if (r) setGroups(r.groups)
      const prev = g.categories[ci - 1]
      ctl.focusLater(fieldId(prev ? `cat:${prev.id}` : `group:${g.id}`))
    }
  }
  const onGroupKey = (gi: number) => (e: KeyboardEvent<HTMLInputElement>) => {
    const g = groups[gi]
    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault()
      applyMove(ed.moveGroup(groups, g.id, e.key === 'ArrowUp' ? -1 : 1), g.id, 'group', caretOf(e))
    } else if (e.altKey && (e.key === 'PageDown' || e.key === 'PageUp')) {
      e.preventDefault()
      focusGroup(gi + (e.key === 'PageDown' ? 1 : -1))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      const first = g.categories[0]
      if (first) document.getElementById(fieldId(`cat:${first.id}`))?.focus()
    }
  }

  // ------------------------------------------------------------ drag by the handle (§5.4)
  const startDrag = (kind: Drag['kind'], id: string) => (e: ReactPointerEvent<HTMLSpanElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.currentTarget.setPointerCapture?.(e.pointerId)
    const d = { kind, id, startY: e.clientY, active: false, pointerId: e.pointerId }
    dragRef.current = d
    setDrag(d)
  }
  const targetAt = (d: Drag, y: number): Drop | null => {
    const el = root.current
    if (!el) return null
    const sections = [...el.querySelectorAll<HTMLElement>('[data-group]')]
    if (d.kind === 'group') {
      const others = sections.filter((s) => s.dataset.group !== d.id)
      return { groupIndex: others.filter((s) => { const r = s.getBoundingClientRect(); return r.top + r.height / 2 < y }).length }
    }
    // the group under the pointer (or the nearest one), then the place among its other categories
    let best = sections[0], dist = Infinity
    for (const s of sections) {
      const r = s.getBoundingClientRect()
      const dd = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0
      if (dd < dist) { dist = dd; best = s }
    }
    if (!best) return null
    const rows = [...best.querySelectorAll<HTMLElement>('[data-cat]')].filter((r) => r.dataset.cat !== d.id)
    return { groupId: best.dataset.group!, index: rows.filter((r) => { const b = r.getBoundingClientRect(); return b.top + b.height / 2 < y }).length }
  }
  const onDragMove = (e: ReactPointerEvent<HTMLSpanElement>) => {
    const d = dragRef.current
    if (!d || d.pointerId !== e.pointerId) return
    if (!d.active) {
      if (Math.abs(e.clientY - d.startY) < 4) return
      d.active = true
      setDrag({ ...d })
    }
    const t = targetAt(d, e.clientY)
    dropRef.current = t
    setDrop(t)
    // near the window's edges the page scrolls by itself
    const edge = 48
    if (e.clientY < edge) window.scrollBy(0, -(edge - e.clientY) / 2)
    else if (e.clientY > window.innerHeight - edge) window.scrollBy(0, (e.clientY - window.innerHeight + edge) / 2)
  }
  const endDrag = (commit: boolean) => {
    const d = dragRef.current, t = dropRef.current
    dragRef.current = null
    dropRef.current = null
    setDrag(null)
    setDrop(null)
    if (!commit || !d?.active || !t) return
    if (d.kind === 'group' && 'groupIndex' in t) applyMove(ed.moveGroupTo(groups, d.id, t.groupIndex), d.id, 'group')
    else if (d.kind === 'category' && 'groupId' in t) applyMove(ed.moveToGroup(groups, d.id, t.groupId, t.index), d.id, 'category')
  }
  useEffect(() => {
    if (!drag) return
    const onKey = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); endDrag(false) } }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  const handleProps = (kind: Drag['kind'], id: string) => ({
    className: 'setup-handle', 'aria-hidden': true as const,
    onPointerDown: startDrag(kind, id), onPointerMove: onDragMove,
    onPointerUp: () => endDrag(true), onPointerCancel: () => endDrag(false),
  })
  const dropLine = <div className="setup-drop" aria-hidden />

  // ------------------------------------------------------------ menus (§5.2)
  const alt = altKey()
  const categoryMenu = (g: Group, gi: number, ci: number): MenuItem[] => {
    const c = g.categories[ci]
    const others = groups.filter((x) => x.id !== g.id)
    const first = gi === 0 && ci === 0, last = gi === groups.length - 1 && ci === g.categories.length - 1
    return [
      { label: 'Mover para cima', keys: `${alt}+↑`, disabled: first ? 'Já é a primeira' : null, onSelect: () => applyMove(ed.moveCategory(groups, c.id, -1), c.id, 'category') },
      { label: 'Mover para baixo', keys: `${alt}+↓`, disabled: last ? 'Já é a última' : null, onSelect: () => applyMove(ed.moveCategory(groups, c.id, 1), c.id, 'category') },
      {
        label: 'Mover para outro grupo', disabled: others.length ? null : 'Não há outros grupos',
        items: others.map((o) => ({ label: tidy(o.name) || 'Grupo sem nome', onSelect: () => applyMove(ed.moveToGroup(groups, c.id, o.id), c.id, 'category') })),
      },
      { label: 'Remover categoria', keys: 'Delete', isDelete: true, onSelect: () => removeCategory(c.id) },
    ]
  }
  const groupMenu = (g: Group, gi: number): MenuItem[] => [
    { label: 'Mover grupo para cima', keys: `${alt}+↑`, disabled: gi === 0 ? 'Já é o primeiro' : null, onSelect: () => applyMove(ed.moveGroup(groups, g.id, -1), g.id, 'group') },
    { label: 'Mover grupo para baixo', keys: `${alt}+↓`, disabled: gi === groups.length - 1 ? 'Já é o último' : null, onSelect: () => applyMove(ed.moveGroup(groups, g.id, 1), g.id, 'group') },
    { label: 'Adicionar categoria', disabled: catsFull ? CAT_LIMIT : null, onSelect: () => addCategory(g.id) },
    {
      label: g.categories.length ? `Remover grupo, com ${g.categories.length === 1 ? '1 categoria' : `${g.categories.length} categorias`}` : 'Remover grupo',
      keys: 'Delete', isDelete: true, onSelect: () => removeGroup(g.id),
    },
  ]

  // ------------------------------------------------------------ render
  const undoText = (u: Undo) => u.kind === 'reset' ? 'Lista sugerida reposta.'
    : u.kind === 'group' ? removedText('group', tidy(u.item.name), u.item.categories.length) : removedText('category', tidy(u.item.name))
  const groupUndoAt = (i: number) => undo?.kind === 'group' && Math.min(undo.index, groups.length) === i
    ? <UndoLine key={`undo-${undo.item.id}`} text={undoText(undo)} onUndo={doUndo} blocked={undoBlocked} /> : null

  return (
    <div className="setup-editor" ref={root} data-dragging={drag?.active || undefined}>
      <p className="setup-count" id="setup-editor-count" tabIndex={-1} aria-live="polite">{countText(groups.length, cats)}</p>
      {undo?.kind === 'reset' && <UndoLine text={undoText(undo)} onUndo={doUndo} blocked={undoBlocked} />}
      {ctl.error('groups') && <p className="ui-field__error" id={fieldId('groups')} tabIndex={-1}>{ctl.error('groups')}</p>}
      {!groups.length ? (
        <EmptyState title="Ainda não tens categorias" action={
          <span className="setup-actions-inline">
            <Button variant="secondary" icon="plus" onClick={addGroup}>Adicionar grupo</Button>
            <Button variant="link" onClick={reset}>Repor a lista sugerida</Button>
          </span>
        }>Precisas de pelo menos um grupo com uma categoria.</EmptyState>
      ) : null}
      {groups.map((g, gi) => {
        const gname = tidy(g.name) || 'sem nome'
        const gkey = `group:${g.id}`
        return (
          <div key={g.id} className="setup-group-slot">
            {groupUndoAt(gi)}
            {drop && 'groupIndex' in drop && drag?.kind === 'group' && drop.groupIndex === groups.filter((x) => x.id !== drag.id).findIndex((x) => x.id === g.id) && dropLine}
            <section className="setup-group" data-group={g.id} aria-label={`Grupo ${gname}`}
              data-moved={moved === g.id || undefined} data-lifted={drag?.active && drag.id === g.id || undefined}>
              <div className="setup-row setup-row--group">
                <span {...handleProps('group', g.id)}>⠿</span>
                <ListInput fieldKey={gkey} error={ctl.error(gkey)} className="setup-name setup-name--group" aria-label={`Nome do grupo ${gi + 1}`}
                  value={g.name} onChange={(e) => setGroups(ed.renameGroup(groups, g.id, e.target.value), gkey)}
                  onBlur={() => { if (tidy(g.name) !== g.name) setGroups(ed.renameGroup(groups, g.id, tidy(g.name))); ctl.touch(gkey) }}
                  onKeyDown={onGroupKey(gi)} />
                <span className="setup-row__meta">{g.categories.length === 1 ? '1 categoria' : `${g.categories.length} categorias`}</span>
                <RowMenu label={`Mais ações para o grupo ${gname}`} menuLabel={`Grupo ${gname}`} items={groupMenu(g, gi)} />
              </div>
              <ul className="setup-cats">
                {g.categories.map((c, ci) => {
                  const ckey = `cat:${c.id}`
                  const cname = tidy(c.name) || 'Categoria sem nome'
                  const catUndo = undo?.kind === 'category' && undo.groupId === g.id && Math.min(undo.index, g.categories.length) === ci
                  return (
                    <li key={c.id} className="setup-cat-slot">
                      {catUndo && <UndoLine text={undoText(undo)} onUndo={doUndo} blocked={undoBlocked} />}
                      {drop && 'groupId' in drop && drag?.kind === 'category' && drop.groupId === g.id
                        && drop.index === g.categories.filter((x) => x.id !== drag.id).findIndex((x) => x.id === c.id) && dropLine}
                      <div className="setup-row setup-row--cat" data-cat={c.id} data-moved={moved === c.id || undefined}
                        data-lifted={drag?.active && drag.id === c.id || undefined}>
                        <span {...handleProps('category', c.id)}>⠿</span>
                        <ListInput fieldKey={ckey} error={ctl.error(ckey)} className="setup-name" aria-label={`Categoria em ${gname}`}
                          value={c.name} onChange={(e) => { fresh.delete(c.id); setGroups(ed.renameCategory(groups, c.id, e.target.value), ckey) }}
                          onBlur={() => { if (tidy(c.name) !== c.name) setGroups(ed.renameCategory(groups, c.id, tidy(c.name))); ctl.touch(ckey) }}
                          onKeyDown={onCategoryKey(gi, ci)} />
                        <IconButton className="setup-remove" icon="close" label={`Remover ${cname}`} tabIndex={-1} onClick={() => removeCategory(c.id)} />
                        <RowMenu label={`Mais ações para ${cname}`} menuLabel={cname} items={categoryMenu(g, gi, ci)} />
                      </div>
                    </li>
                  )
                })}
                {undo?.kind === 'category' && undo.groupId === g.id && undo.index >= g.categories.length && (
                  <li className="setup-cat-slot"><UndoLine text={undoText(undo)} onUndo={doUndo} blocked={undoBlocked} /></li>
                )}
                {drop && 'groupId' in drop && drag?.kind === 'category' && drop.groupId === g.id
                  && drop.index >= g.categories.filter((x) => x.id !== drag.id).length && <li className="setup-cat-slot">{dropLine}</li>}
              </ul>
              {!g.categories.length && (
                <p className="setup-muted setup-group__empty">
                  Este grupo não tem categorias.{' '}
                  <Button variant="link" size="sm" onClick={() => removeGroup(g.id)}>Remover grupo</Button>
                </p>
              )}
              <div className="setup-group__add">
                <Button variant="ghost" size="sm" icon="plus" aria-disabled={catsFull || undefined}
                  aria-describedby={catsFull ? 'setup-cat-limit' : undefined} onClick={() => addCategory(g.id)}>Adicionar categoria</Button>
              </div>
            </section>
          </div>
        )
      })}
      {groupUndoAt(groups.length)}
      {drop && 'groupIndex' in drop && drag?.kind === 'group' && drop.groupIndex >= groups.length - 1 && dropLine}
      {groups.length > 0 && (
        <div className="setup-editor__foot">
          <Button variant="secondary" icon="plus" onClick={addGroup} aria-disabled={groupsFull || catsFull || undefined}
            aria-describedby={groupsFull ? 'setup-group-limit' : catsFull ? 'setup-cat-limit' : undefined}>Adicionar grupo</Button>
          {groupsFull && <span className="setup-muted" id="setup-group-limit">{GROUP_LIMIT}</span>}
          {catsFull && <span className="setup-muted" id="setup-cat-limit">{CAT_LIMIT}</span>}
          {!isSuggested(groups) && <Button variant="link" size="sm" onClick={reset}>Repor a lista sugerida</Button>}
        </div>
      )}
      <p className="setup-muted setup-keys-hint">Dica: {alt} + ↑ e {alt} + ↓ sobem ou descem a categoria onde estás a escrever. Enter acrescenta outra logo abaixo.</p>
    </div>
  )
}
