/**
 * The modal <dialog>s open right now, in opening order (Dialog registers itself). A modal dialog makes
 * the rest of the page inert, so UI that must stay usable on top of it (the toast region) moves into
 * the topmost one.
 */
const open: HTMLDialogElement[] = []
const listeners = new Set<() => void>()
const notify = () => { for (const fn of [...listeners]) fn() }

export function modalOpened(dialog: HTMLDialogElement) {
  if (open.includes(dialog)) return
  open.push(dialog)
  notify()
}

export function modalClosed(dialog: HTMLDialogElement) {
  const i = open.indexOf(dialog)
  if (i === -1) return
  open.splice(i, 1)
  notify()
}

export const topModal = (): HTMLDialogElement | undefined => open.at(-1)

export function onModalsChange(fn: () => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}
