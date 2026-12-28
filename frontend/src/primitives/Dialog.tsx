import { useId, useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react'
import { IconButton } from './IconButton'
import { modalClosed, modalOpened } from './modals'

export type DialogSize = 'sm' | 'md' | 'lg' | 'xl'

const FOCUSABLE = 'input:not([type=hidden]):not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'

/** Text fields: the controls that open the on-screen keyboard when focused. */
const TEXT_FIELD = 'input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=file]):not([type=button]):not([type=submit]):not([type=reset]):not([type=range]):not([type=color]):not([disabled]), textarea:not([disabled])'

/** Where focus goes when the dialog opens: `initialFocus`, else an element marked autofocus /
 *  data-autofocus (React's autoFocus fires before the dialog is shown, so dialogs mark the field with
 *  data-autofocus too), else the first control of the body, else the close button.
 *  On touch (telemovel.md §4.3, D7) the dialog does not open the keyboard by itself: without
 *  `initialFocus`, focus goes to the title (announced by screen readers), unless the dialog has a single
 *  text field marked autofocus (naming a folder: there, typing is the point). */
function focusInitial(dialog: HTMLDialogElement, initial?: RefObject<HTMLElement | null>) {
  if (initial?.current) { initial.current.focus(); return }
  const marked = dialog.querySelector<HTMLElement>('[autofocus], [data-autofocus]')
  if (window.matchMedia?.('(pointer: coarse)').matches) {
    const single = marked?.matches(TEXT_FIELD) && dialog.querySelectorAll(TEXT_FIELD).length === 1
    const title = dialog.querySelector<HTMLElement>('.ui-dialog__title')
    if (!single && title) { title.focus(); return }
  }
  const target = marked
    ?? dialog.querySelector<HTMLElement>(`.ui-dialog__body :is(${FOCUSABLE}), .ui-dialog__foot :is(${FOCUSABLE})`)
    ?? dialog.querySelector<HTMLElement>(FOCUSABLE)
  target?.focus()
}

/**
 * A modal dialog on the native <dialog> (fundacao-frontend.md §4.1): showModal() puts it in the top
 * layer and makes the rest of the page inert, so focus cannot leave it. Labelled by its title (and
 * described by `description`). Esc and the close button call `onClose`; the parent decides whether it
 * closes (controlled `open`). Focus returns to the element that had it before opening. Clicking the
 * backdrop closes it unless `dismissible` is false.
 *
 * Enter and exit animate in CSS (@starting-style + allow-discrete); reduced motion keeps only a short
 * fade (styles/components.css).
 */
export function Dialog({ open = true, onClose, title, description, children, footer, size = 'md', initialFocus, dismissible = true, role = 'dialog', closeLabel = 'Fechar', className }: {
  open?: boolean
  onClose: () => void
  title: ReactNode
  description?: ReactNode
  children?: ReactNode
  footer?: ReactNode
  size?: DialogSize
  initialFocus?: RefObject<HTMLElement | null>
  /** Close on a click on the backdrop. */
  dismissible?: boolean
  /** 'alertdialog' for confirmations that interrupt the user. */
  role?: 'dialog' | 'alertdialog'
  closeLabel?: string
  className?: string
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const onCloseRef = useRef(onClose)
  useLayoutEffect(() => { onCloseRef.current = onClose })
  const id = useId()
  const titleId = `${id}-title`
  const descId = description ? `${id}-desc` : undefined

  // Open when `open` turns true, remembering where focus was; close and give focus back when it turns
  // false or the dialog unmounts. Focus is given back in the effect body too: React restores the
  // focus it saw before a commit after running cleanups, which would put it back inside the closed
  // dialog. Under StrictMode React runs cleanup + effect once more right after mounting: the rerun
  // finds focus back on the opener, takes it again and reopens.
  const returnTo = useRef<HTMLElement | null>(null)
  useLayoutEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    const giveBack = () => {
      const el = returnTo.current
      if (el?.isConnected) el.focus({ preventScroll: true })
    }
    if (!open) {
      giveBack()
      returnTo.current = null
      return
    }
    const active = document.activeElement
    if (active instanceof HTMLElement && active !== document.body && !dialog.contains(active)) returnTo.current = active
    if (!dialog.open) dialog.showModal()
    focusInitial(dialog, initialFocus)
    modalOpened(dialog)
    return () => {
      modalClosed(dialog)
      if (dialog.open) dialog.close()
      giveBack()
    }
  }, [open, initialFocus])

  // a click closes from the backdrop only when it also started there (not a drag from inside, nor the
  // second click of a double-click whose first one opened the dialog)
  const downOnBackdrop = useRef(false)

  return (
    <dialog ref={ref} role={role === 'alertdialog' ? 'alertdialog' : undefined} aria-modal="true"
      aria-labelledby={titleId} aria-describedby={descId}
      className={`ui-dialog ui-dialog--${size}${className ? ` ${className}` : ''}`}
      onCancel={(e) => { e.preventDefault(); onCloseRef.current() }}
      // closed by the browser without our say (e.g. a second Esc): tell the parent. The event comes a
      // task later, so a close of our own (the cleanup) finds the dialog reopened or `open` false.
      onClose={() => { if (open && !ref.current?.open) onCloseRef.current() }}
      onMouseDown={(e) => { downOnBackdrop.current = e.target === e.currentTarget }}
      onClick={(e) => {
        const fromBackdrop = downOnBackdrop.current && e.target === e.currentTarget
        downOnBackdrop.current = false
        if (dismissible && fromBackdrop) onCloseRef.current()
      }}>
      <div className="ui-dialog__card">
        <div className="ui-dialog__head">
          <div className="ui-dialog__titles">
            <h2 className="ui-dialog__title" id={titleId} tabIndex={-1}>{title}</h2>
            {description && <div className="ui-dialog__desc" id={descId}>{description}</div>}
          </div>
          <IconButton icon="close" label={closeLabel} size="sm" onClick={() => onCloseRef.current()} />
        </div>
        {children != null && <div className="ui-dialog__body">{children}</div>}
        {footer && <div className="ui-dialog__foot">{footer}</div>}
      </div>
    </dialog>
  )
}
