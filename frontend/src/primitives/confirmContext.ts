import { createContext, useCallback, useContext, type ReactNode } from 'react'

export type ConfirmOptions = {
  /** The question, e.g. «Apagar o objetivo «Férias»?». */
  title: string
  /** The consequences, in a sentence or two. */
  body?: ReactNode
  /** Repeats the verb of the title (voz.md §5): «Apagar objetivo». */
  confirmLabel: string
  cancelLabel?: string
  /** 'danger' for what destroys data; 'default' for what can be undone or is reversible. */
  tone?: 'danger' | 'default'
}

export type Confirm = (options: ConfirmOptions) => Promise<boolean>

export const ConfirmContext = createContext<Confirm | null>(null)

/** `await ask({...})` resolves true when the person confirms, false on Cancelar, Esc, the close
 *  button or a click outside. Replaces window.confirm() (voz.md §6, FE-7). Needs <ConfirmProvider>
 *  (main.tsx); calling it without one throws, rendering without one does not. */
export function useConfirm(): Confirm {
  const ctx = useContext(ConfirmContext)
  return useCallback<Confirm>((o) => {
    if (!ctx) throw new Error('useConfirm must be used inside <ConfirmProvider>')
    return ctx(o)
  }, [ctx])
}
