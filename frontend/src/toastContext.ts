import { createContext, useContext } from 'react'

/** success: a write went through (may offer "Desfazer"); info: nothing to undo; error: something failed. */
export type ToastTone = 'success' | 'info' | 'error'
export type ToastInput = {
  message: string
  tone: ToastTone
  /** Shown as "Desfazer" only on success toasts. */
  onUndo?: () => void
}
export type ToastApi = { show: (t: ToastInput) => void; dismiss: () => void }

/** How long a toast stays, not counting the time it is hovered or focused. */
export const TOAST_MS = 10_000

export const ToastContext = createContext<ToastApi | null>(null)

export function useToast(): ToastApi {
  const api = useContext(ToastContext)
  if (!api) throw new Error('useToast must be used inside <ToastProvider>')
  return api
}
