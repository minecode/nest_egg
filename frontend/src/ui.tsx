import type { ReactNode } from 'react'
import { Dialog, type DialogSize } from './primitives/Dialog'

// The form helpers the pages already import from here; they live with the other primitives now.
export { ErrorText, Field } from './primitives/Field'
export { Segmented } from './primitives/Segmented'

/** A dialog that is open while it is mounted (the pages' pattern: `{open && <Modal …/>}`), on the
 *  native <dialog> primitive: focus moves in and comes back, the page behind is inert, Esc closes. */
export function Modal({ title, onClose, children, size = 'md', className }: {
  title: string; onClose: () => void; children: ReactNode; size?: DialogSize; className?: string
}) {
  return <Dialog title={title} onClose={onClose} size={size} className={className}>{children}</Dialog>
}
