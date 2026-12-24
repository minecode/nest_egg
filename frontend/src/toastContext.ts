import { createContext, useContext } from 'react'
import { durationMs } from './styles/tokens'

/** success: a write went through (may offer "Desfazer"); info: nothing to undo; error: something failed. */
export type ToastTone = 'success' | 'info' | 'error'
export type ToastInput = {
  message: string
  tone: ToastTone
  /** Shown as "Desfazer" only on success toasts, and only on the newest one (see ToastProvider). */
  onUndo?: () => void
  /** What to do about it («Tentar outra vez»). The toast stays: it may not work, and whoever showed it takes it
   *  away (`key`) when there is nothing left to do. */
  action?: { label: string; run: () => void }
  /** One toast per key: a new one takes the place of the one on screen, and `dismiss(key)` closes it. */
  key?: string
}
export type ToastApi = {
  show: (t: ToastInput) => void
  /** Closes every toast, or only the one with this key. */
  dismiss: (key?: string) => void
}

/** How long a toast with "Desfazer" (and an error) stays, not counting the time it is hovered or
 *  focused (movimento.md: --motion-duration-toast-undo). */
export const TOAST_MS = durationMs['motion-duration-toast-undo']
/** How long an informative toast stays (--motion-duration-toast). */
export const TOAST_INFO_MS = durationMs['motion-duration-toast']
/** At most this many toasts on screen; a new one pushes the oldest out. */
export const MAX_TOASTS = 3

export const ToastContext = createContext<ToastApi | null>(null)

export function useToast(): ToastApi {
  const api = useContext(ToastContext)
  if (!api) throw new Error('useToast must be used inside <ToastProvider>')
  return api
}
