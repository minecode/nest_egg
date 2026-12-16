import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'

afterEach(() => cleanup())

// jsdom has no matchMedia (the theme hook reads prefers-color-scheme)
if (!window.matchMedia) {
  window.matchMedia = (query: string) => ({
    matches: false, media: query, onchange: null,
    addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {},
    dispatchEvent: () => false,
  }) as MediaQueryList
}

// jsdom has no <dialog> behaviour (showModal/close) nor the popover API. A small stand-in, enough for
// the primitives' tests: open/close toggle the `open` attribute and fire `close`, Esc on an open modal
// fires a cancelable `cancel` and closes unless it (or the keydown) is prevented (like the browser's close
// watcher).
// Focus trapping, inertness and the top layer are the browser's: Playwright covers them
// (e2e/tests/gallery.spec.ts).
if (typeof HTMLDialogElement !== 'undefined' && !HTMLDialogElement.prototype.showModal) {
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || e.defaultPrevented) return
    const dialogs = [...document.querySelectorAll<HTMLDialogElement>('dialog[open]')]
    const top = dialogs.at(-1)
    if (!top) return
    if (top.dispatchEvent(new Event('cancel', { cancelable: true }))) top.close()
  }
  document.addEventListener('keydown', onKey)
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    if (this.open) return
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.show = HTMLDialogElement.prototype.showModal
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement, value?: string) {
    if (!this.open) return
    if (value !== undefined) this.returnValue = value
    this.removeAttribute('open')
    // like the browser, `close` comes later (a queued task), not inside close()
    setTimeout(() => this.dispatchEvent(new Event('close')))
  }
}
