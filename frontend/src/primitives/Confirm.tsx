import { useCallback, useRef, useState, type ReactNode } from 'react'
import { Button } from './Button'
import { ConfirmContext, type Confirm, type ConfirmOptions } from './confirmContext'
import { Dialog } from './Dialog'

type Pending = ConfirmOptions & { resolve: (ok: boolean) => void; seq: number }

/** Hosts the confirmation dialog of useConfirm(). One question at a time: asking again while one is
 *  open answers the first with false. Focus starts on «Cancelar», so a distracted Enter confirms
 *  nothing (ultimas-alteracoes.md §6.3), and returns to the button that asked. */
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<Pending | null>(null)
  const [open, setOpen] = useState(false)
  const seq = useRef(0)
  const current = useRef<Pending | null>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)

  const ask = useCallback<Confirm>((options) => new Promise<boolean>((resolve) => {
    current.current?.resolve(false)
    const next = { ...options, resolve, seq: ++seq.current }
    current.current = next
    setPending(next)
    setOpen(true)
  }), [])

  const answer = (ok: boolean) => {
    const p = current.current
    if (!p) return
    current.current = null
    setOpen(false)  // keeps the content mounted for the exit animation
    p.resolve(ok)
  }

  return (
    <ConfirmContext.Provider value={ask}>
      {children}
      {pending && (
        <Dialog key={pending.seq} open={open} onClose={() => answer(false)} role="alertdialog" size="sm"
          title={pending.title} description={pending.body} initialFocus={cancelRef}
          footer={<>
            <Button ref={cancelRef} onClick={() => answer(false)}>{pending.cancelLabel ?? 'Cancelar'}</Button>
            <Button variant={pending.tone === 'danger' ? 'danger' : 'primary'} onClick={() => answer(true)}>{pending.confirmLabel}</Button>
          </>} />
      )}
    </ConfirmContext.Provider>
  )
}
