import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useRef, useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { SidePanel } from './SidePanel'

function Host({ onOutside = () => {} }: { onOutside?: () => void }) {
  const [open, setOpen] = useState(false)
  const opener = useRef<HTMLButtonElement>(null)
  return (
    <>
      <button ref={opener} type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)}>Abrir</button>
      <button type="button" onClick={onOutside}>Na página</button>
      {open && (
        <SidePanel title="Por completar" description="Texto de apoio." onClose={() => setOpen(false)} returnFocus={() => opener.current}>
          <button type="button">Linha</button>
        </SidePanel>
      )}
    </>
  )
}

describe('SidePanel (painel.md §5.1; owner 2026-12-18, #206: modal over a blurred, inert page)', () => {
  it('is a named modal dialog with a background that closes it; opening focuses «Fechar»', async () => {
    const user = userEvent.setup()
    render(<Host />)
    await user.click(screen.getByRole('button', { name: 'Abrir' }))
    const panel = screen.getByRole('dialog', { name: 'Por completar' })
    expect(panel.getAttribute('aria-modal')).toBe('true')
    expect(panel.closest('dialog')).toBeNull()
    // in a portal at the end of <body>, after its blurred background
    expect(panel.parentElement).toBe(document.body)
    expect(panel.previousElementSibling?.className).toBe('ui-side-panel-scrim')
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Fechar' }))
    // a quiet, programmatic focus: no tooltip over the panel
    expect(document.querySelector('.ui-tooltip[data-open]')).toBeNull()
  })

  it('without its opener (gone meanwhile), the focus goes to the fallback returnFocus gives', async () => {
    const user = userEvent.setup()
    function Gone() {
      const [open, setOpen] = useState(true)
      const fallback = useRef<HTMLButtonElement>(null)
      return (
        <>
          <button ref={fallback} type="button">Importar extrato</button>
          {open && <SidePanel title="Por completar" onClose={() => setOpen(false)} returnFocus={() => fallback.current} />}
        </>
      )
    }
    render(<Gone />)
    await user.click(screen.getByRole('button', { name: 'Fechar' }))
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Importar extrato' }))
  })

  it('does not trap the focus nor block the page: Tab leaves it, the page stays clickable', async () => {
    const user = userEvent.setup()
    const onOutside = vi.fn()
    render(<Host onOutside={onOutside} />)
    await user.click(screen.getByRole('button', { name: 'Abrir' }))
    await user.click(screen.getByRole('button', { name: 'Na página' }))
    expect(onOutside).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('dialog', { name: 'Por completar' })).toBeTruthy() // still open
    expect(document.querySelector('[inert]')).toBeNull()
  })

  it('Esc closes it and gives the focus back to the opener', async () => {
    const user = userEvent.setup()
    render(<Host />)
    const opener = screen.getByRole('button', { name: 'Abrir' })
    await user.click(opener)
    await user.click(screen.getByRole('button', { name: 'Linha' }))
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(opener)
  })

  it('«Fechar» closes it and gives the focus back too', async () => {
    const user = userEvent.setup()
    render(<Host />)
    const opener = screen.getByRole('button', { name: 'Abrir' })
    await user.click(opener)
    await user.click(screen.getByRole('button', { name: 'Fechar' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(opener)
  })

  it('an Esc meant for a modal dialog on top does not close it', async () => {
    const user = userEvent.setup()
    render(<Host />)
    await user.click(screen.getByRole('button', { name: 'Abrir' }))
    const dialog = document.createElement('dialog')
    dialog.setAttribute('open', '')
    document.body.append(dialog)
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(screen.getByRole('dialog')).toBeTruthy()
    dialog.remove()
  })

  it('one at a time: opening a second panel closes the first (#197)', async () => {
    const user = userEvent.setup()
    function Two() {
      const [a, setA] = useState(false)
      const [b, setB] = useState(false)
      return (
        <>
          <button type="button" onClick={() => setA(true)}>Abrir A</button>
          <button type="button" onClick={() => setB(true)}>Abrir B</button>
          {a && <SidePanel title="Painel A" onClose={() => setA(false)} />}
          {b && <SidePanel title="Painel B" onClose={() => setB(false)} />}
        </>
      )
    }
    render(<Two />)
    await user.click(screen.getByRole('button', { name: 'Abrir A' }))
    expect(screen.getByRole('dialog', { name: 'Painel A' })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Abrir B' }))
    expect(screen.queryByRole('dialog', { name: 'Painel A' })).toBeNull()
    expect(screen.getByRole('dialog', { name: 'Painel B' })).toBeTruthy()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Fechar' }))
  })

  it('makes the page inert behind it (the shell but the top bar) and lifts it on close, the focus back on the opener', async () => {
    const user = userEvent.setup()
    function Shell() {
      const [open, setOpen] = useState(false)
      const opener = useRef<HTMLButtonElement>(null)
      return (
        <div className="shell">
          <header className="topbar"><button ref={opener} type="button" onClick={() => setOpen(true)}>Abrir</button></header>
          <main><button type="button">Na página</button></main>
          {open && <SidePanel title="Painel" onClose={() => setOpen(false)} returnFocus={() => opener.current}><button type="button">Linha</button></SidePanel>}
        </div>
      )
    }
    render(<Shell />)
    await user.click(screen.getByRole('button', { name: 'Abrir' }))
    expect(document.querySelector('main')!.hasAttribute('inert')).toBe(true)
    expect(document.querySelector('.topbar')!.hasAttribute('inert')).toBe(false)
    // Tab stays in the panel: «Fechar» → «Linha» → «Fechar»
    await user.tab()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Linha' }))
    await user.tab()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Fechar' }))
    await user.tab({ shift: true })
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Linha' }))
    // a click on the blurred background closes it
    await user.click(document.querySelector('.ui-side-panel-scrim')!)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.querySelector('main')!.hasAttribute('inert')).toBe(false)
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Abrir' }))
  })
  describe('Android «back» (telemovel.md §4.4): a CloseWatcher, where the browser has one', () => {
    class FakeWatcher {
      static last: FakeWatcher | null = null
      onclose: (() => void) | null = null
      destroyed = false
      constructor() { FakeWatcher.last = this }
      destroy() { this.destroyed = true }
    }

    it('closes the panel and gives the focus back; the watcher goes away with the panel', async () => {
      const w = window as { CloseWatcher?: unknown }
      w.CloseWatcher = FakeWatcher
      try {
        const user = userEvent.setup()
        render(<Host />)
        await user.click(screen.getByRole('button', { name: 'Abrir' }))
        const watcher = FakeWatcher.last!
        expect(watcher.destroyed).toBe(false)
        act(() => watcher.onclose!())
        expect(screen.queryByRole('dialog')).toBeNull()
        expect(watcher.destroyed).toBe(true)
        expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Abrir' }))
      } finally { delete w.CloseWatcher }
    })

    it('without CloseWatcher, nothing changes', async () => {
      const user = userEvent.setup()
      render(<Host />)
      await user.click(screen.getByRole('button', { name: 'Abrir' }))
      expect(screen.getByRole('dialog', { name: 'Por completar' })).toBeTruthy()
    })
  })
})
