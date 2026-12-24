import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useMotionOK } from './motion'
import { Icon } from './primitives/Icon'
import { onModalsChange, topModal } from './primitives/modals'
import { durationMs, easings, spaces } from './styles/tokens'
import { MAX_TOASTS, TOAST_INFO_MS, TOAST_MS, ToastContext, type ToastApi, type ToastInput } from './toastContext'

/** After a pause, a toast gets at least this long before it goes. */
const MIN_AFTER_PAUSE_MS = 2_000

type Item = ToastInput & {
  id: number
  /** Still offers "Desfazer". Lost for good as soon as anything newer is shown (see ToastProvider). */
  undoable: boolean
}

/** Errors stay until closed (movimento.md); a toast with "Desfazer" stays longer than an informative
 *  one. `override` (tests) replaces the non-error lifetimes. */
const lifetime = (t: Item, override?: number) =>
  t.tone === 'error' ? Infinity : override ?? (t.undoable ? TOAST_MS : TOAST_INFO_MS)

/** Adds `t` (taking "Desfazer" away from every older toast) and trims the list to MAX_TOASTS, dropping
 *  the oldest non-error first: an error must be closed by the user. */
function pushToast(list: Item[], t: ToastInput, id: number): Item[] {
  const next: Item[] = [
    ...list.filter((i) => !t.key || i.key !== t.key).map((i) => (i.undoable ? { ...i, undoable: false } : i)),
    { ...t, id, undoable: t.tone === 'success' && !!t.onUndo },
  ]
  while (next.length > MAX_TOASTS) {
    const drop = next.findIndex((i) => i.tone !== 'error')
    next.splice(drop === -1 || drop === next.length - 1 ? 0 : drop, 1)
  }
  return next
}

/**
 * Toasts in a queue (FE-7): up to MAX_TOASTS at the bottom of the screen, newest last; a new one pushes
 * the oldest out (errors last). Each one times out on its own and pauses while hovered or focused;
 * errors stay until closed.
 *
 * Scoped undo: "Desfazer" restores the file as it was before the last change (the engine's undo), so it
 * is offered only on the newest toast, and only on a success. As soon as anything newer is shown, the
 * older toast keeps its message but loses the button for good, even if the newer one goes first: it
 * could no longer undo *its* action.
 *
 * The region lives in a node of its own that moves into the topmost modal <dialog> while one is open:
 * outside it, the page is inert and the toasts (their "Desfazer" and ✕) could not be reached.
 *
 * `duration` overrides the lifetimes of non-error toasts (tests).
 */
export function ToastProvider({ children, duration }: { children: ReactNode; duration?: number }) {
  const [items, setItems] = useState<Item[]>([])
  const seq = useRef(0)
  const region = useRef<HTMLDivElement>(null)
  const motionOK = useMotionOK()
  const motionRef = useRef(motionOK)
  useLayoutEffect(() => { motionRef.current = motionOK })
  const [host] = useState(() => {
    const el = document.createElement('div')
    el.className = 'ui-toast-host'
    return el
  })
  useLayoutEffect(() => {
    const place = () => {
      const target = topModal() ?? document.body
      if (host.parentNode !== target) target.append(host)
    }
    place()
    const off = onModalsChange(place)
    return () => { off(); host.remove() }
  }, [host])

  const remove = useCallback((id: number) => {
    const el = region.current?.querySelector<HTMLElement>(`[data-toast-id="${id}"]`)
    if (el && motionRef.current) leaveAnimation(el)
    setItems((list) => list.filter((t) => t.id !== id))
  }, [])

  const api = useMemo<ToastApi>(() => ({
    show: (t) => setItems((list) => pushToast(list, t, ++seq.current)),
    dismiss: (key) => setItems((list) => (key ? list.filter((i) => i.key !== key) : [])),
  }), [])

  return (
    <ToastContext.Provider value={api}>
      {children}
      {createPortal(
        <div className="ui-toast-region" ref={region}>
          {items.map((t) => (
            <ToastView key={t.id} toast={t} undo={t.undoable ? t.onUndo : undefined} duration={lifetime(t, duration)} onClose={remove} />
          ))}
        </div>,
        host,
      )}
    </ToastContext.Provider>
  )
}

/** The exit (fade and 8 px down, --motion-duration-exit) runs on a copy, so the real toast leaves the
 *  DOM and the accessibility tree at once and the others move up. Full motion only. */
function leaveAnimation(el: HTMLElement) {
  if (typeof el.animate !== 'function') return
  const r = el.getBoundingClientRect()
  const ghost = el.cloneNode(true) as HTMLElement
  ghost.removeAttribute('role')
  ghost.removeAttribute('data-toast-id')
  ghost.setAttribute('aria-hidden', 'true')
  ghost.inert = true
  ghost.classList.add('ui-toast--ghost')
  for (const [k, v] of [['position', 'fixed'], ['top', `${r.top}px`], ['left', `${r.left}px`], ['width', `${r.width}px`], ['margin', '0']]) ghost.style.setProperty(k, v)
  document.body.append(ghost)
  ghost.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `translateY(${spaces['space-2']})` }], {
    duration: durationMs['motion-duration-exit'], easing: easings['motion-easing-exit'], fill: 'forwards',
  }).finished.finally(() => ghost.remove())
}

function ToastView({ toast, undo, duration, onClose }: { toast: Item; undo?: () => void; duration: number; onClose: (id: number) => void }) {
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const paused = hovered || focused
  const remaining = useRef(duration)
  const [run, setRun] = useState({ n: 0, ms: duration })  // one per (re)start of the countdown, for the time bar
  const [secs, setSecs] = useState(Math.ceil(duration / 1000))
  const motionOK = useMotionOK()
  const close = useCallback(() => onClose(toast.id), [onClose, toast.id])

  useEffect(() => {
    if (paused || duration === Infinity) return
    const started = Date.now()
    const t = setTimeout(close, remaining.current)
    setRun((r) => (r.ms === remaining.current ? r : { n: r.n + 1, ms: remaining.current }))
    const tick = motionOK ? undefined : setInterval(() => setSecs(Math.max(0, Math.ceil((remaining.current - (Date.now() - started)) / 1000))), 1000)
    return () => {
      clearTimeout(t)
      clearInterval(tick)
      remaining.current = Math.max(MIN_AFTER_PAUSE_MS, remaining.current - (Date.now() - started))
    }
  }, [paused, close, motionOK, duration])

  const bar = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    bar.current?.style.setProperty('--toast-from', String(run.ms / duration))
    bar.current?.style.setProperty('--toast-left', `${run.ms}ms`)
  }, [run, duration])

  return (
    <div className={`ui-toast ui-toast--${toast.tone}`} data-toast-id={toast.id} data-paused={paused || undefined}
      role={toast.tone === 'error' ? 'alert' : 'status'}
      onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false) }}>
      <Icon name={toast.tone === 'error' ? 'error' : toast.tone === 'success' ? 'check' : 'info'} className="ui-toast__icon" />
      <span className="ui-toast__msg">{toast.message}</span>
      {undo && <>
        {!motionOK && <span className="ui-toast__secs" aria-hidden>{secs} s</span>}
        <button type="button" className="ui-toast__undo" onClick={() => { close(); undo() }}>
          <Icon name="undo" size={16} />Desfazer
        </button>
      </>}
      {toast.action && <button type="button" className="ui-toast__undo" onClick={toast.action.run}>{toast.action.label}</button>}
      <button type="button" className="ui-toast__close" onClick={close} aria-label="Fechar"><Icon name="close" size={18} /></button>
      {undo && motionOK && <span key={run.n} ref={bar} className="ui-toast__bar" aria-hidden />}
    </div>
  )
}
