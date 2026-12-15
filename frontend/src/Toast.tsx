import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { TOAST_MS, ToastContext, type ToastApi, type ToastInput } from './toastContext'

/** After a pause, a toast gets at least this long before it goes. */
const MIN_AFTER_PAUSE_MS = 2_000

/** One toast at a time: a new one replaces the current one (a queue with scoped undo is FE-7). */
export function ToastProvider({ children, duration = TOAST_MS }: { children: ReactNode; duration?: number }) {
  const [toast, setToast] = useState<(ToastInput & { id: number }) | null>(null)
  const seq = useRef(0)
  const api = useMemo<ToastApi>(() => ({
    show: (t) => setToast({ ...t, id: ++seq.current }),
    dismiss: () => setToast(null),
  }), [])
  return (
    <ToastContext.Provider value={api}>
      {children}
      {toast && <ToastView key={toast.id} toast={toast} duration={duration} onClose={api.dismiss} />}
    </ToastContext.Provider>
  )
}

function ToastView({ toast, duration, onClose }: { toast: ToastInput; duration: number; onClose: () => void }) {
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const paused = hovered || focused
  const remaining = useRef(duration)

  useEffect(() => {
    if (paused) return
    const started = Date.now()
    const t = setTimeout(onClose, remaining.current)
    return () => {
      clearTimeout(t)
      remaining.current = Math.max(MIN_AFTER_PAUSE_MS, remaining.current - (Date.now() - started))
    }
  }, [paused, onClose])

  const undo = toast.tone === 'success' ? toast.onUndo : undefined
  return (
    <div className={`toast toast-${toast.tone}`} role={toast.tone === 'error' ? 'alert' : 'status'}
      onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false) }}>
      <span>{toast.message}</span>
      {undo && <button className="link" onClick={() => { onClose(); undo() }}>Desfazer</button>}
      <button className="icon" onClick={onClose} aria-label="Fechar">✕</button>
    </div>
  )
}
