import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode, useEffect, useRef, useState, type ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { Button } from './Button'
import { ConfirmProvider } from './Confirm'
import { useConfirm, type ConfirmOptions } from './confirmContext'
import { Dialog } from './Dialog'
import { Tooltip } from './Popover'
import { ToastProvider } from '../Toast'
import { useToast } from '../toastContext'
import { mockMediaQueries } from '../test/mediaQuery'

// jsdom's <dialog> is the stand-in of src/test/setup.ts: open/close, Esc → cancel. What only a browser
// does (top layer, inert page, Tab staying inside) is checked in e2e/tests/gallery.spec.ts.

function Opener({ onClose = () => {}, children, ...rest }: { onClose?: () => void; children?: ReactNode; dismissible?: boolean }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button onClick={() => setOpen(true)}>abrir</button>
      <Dialog {...rest} open={open} onClose={() => { onClose(); setOpen(false) }} title="Adicionar despesa" description="Fica no mês que escolheres.">
        {children ?? <><button>primeiro</button><input aria-label="Valor" data-autofocus /></>}
      </Dialog>
    </>
  )
}

describe('Dialog', () => {
  it('is a modal dialog named by its title and described by its description', async () => {
    render(<Opener />)
    await userEvent.click(screen.getByRole('button', { name: 'abrir' }))
    const dialog = screen.getByRole('dialog', { name: 'Adicionar despesa' })
    expect(dialog.tagName).toBe('DIALOG')
    expect(dialog).toHaveProperty('open', true)
    expect(dialog.getAttribute('aria-describedby')).toBeTruthy()
    expect(document.getElementById(dialog.getAttribute('aria-describedby')!)!.textContent).toBe('Fica no mês que escolheres.')
  })

  it('moves focus to the field marked data-autofocus (React autoFocus runs before showModal)', async () => {
    render(<Opener />)
    await userEvent.click(screen.getByRole('button', { name: 'abrir' }))
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Valor' }))
  })

  it('otherwise focuses the first control of the body, not the close button', async () => {
    render(<Opener><button>primeiro</button><button>segundo</button></Opener>)
    await userEvent.click(screen.getByRole('button', { name: 'abrir' }))
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'primeiro' }))
  })

  describe('on touch, it does not open the keyboard by itself (telemovel.md §4.3, D7)', () => {
    const COARSE = '(pointer: coarse)'

    it('focuses the title, which a screen reader announces, instead of the marked field', async () => {
      const media = mockMediaQueries({ [COARSE]: true })
      try {
        render(<Opener><input aria-label="Valor" data-autofocus /><input aria-label="Nota" /></Opener>)
        await userEvent.click(screen.getByRole('button', { name: 'abrir' }))
        const title = screen.getByRole('heading', { name: 'Adicionar despesa' })
        expect(document.activeElement).toBe(title)
        expect(title.getAttribute('tabindex')).toBe('-1')
      } finally { media.restore() }
    })

    it('a dialog with a single text field, marked autofocus, still focuses it: typing is the point', async () => {
      const media = mockMediaQueries({ [COARSE]: true })
      try {
        render(<Opener><input type="checkbox" aria-label="Também" /><input aria-label="Nome da pasta" data-autofocus /></Opener>)
        await userEvent.click(screen.getByRole('button', { name: 'abrir' }))
        expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Nome da pasta' }))
      } finally { media.restore() }
    })

    it('initialFocus wins (a confirmation starts on «Cancelar», which opens no keyboard)', async () => {
      const media = mockMediaQueries({ [COARSE]: true })
      function WithInitial() {
        const cancel = useRef<HTMLButtonElement>(null)
        return <Dialog onClose={() => {}} title="Apagar?" initialFocus={cancel}><input aria-label="x" /><button ref={cancel}>Cancelar</button></Dialog>
      }
      try {
        render(<WithInitial />)
        expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancelar' }))
      } finally { media.restore() }
    })
  })

  it('Esc asks the parent to close, and focus goes back to the opener', async () => {
    const onClose = vi.fn()
    render(<Opener onClose={onClose} />)
    const opener = screen.getByRole('button', { name: 'abrir' })
    await userEvent.click(opener)
    await userEvent.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(opener)
  })

  it('the close button is labelled «Fechar» and closes', async () => {
    const onClose = vi.fn()
    render(<Opener onClose={onClose} />)
    await userEvent.click(screen.getByRole('button', { name: 'abrir' }))
    await userEvent.click(screen.getByRole('button', { name: 'Fechar' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('a click on the backdrop closes it, unless it is not dismissible', async () => {
    const onClose = vi.fn()
    const { unmount } = render(<Opener onClose={onClose} />)
    await userEvent.click(screen.getByRole('button', { name: 'abrir' }))
    const backdrop = screen.getByRole('dialog')  // the target is the <dialog> itself: the backdrop
    fireEvent.mouseDown(backdrop)
    fireEvent.click(backdrop)
    expect(onClose).toHaveBeenCalledTimes(1)
    unmount()

    const onClose2 = vi.fn()
    render(<Opener onClose={onClose2} dismissible={false} />)
    await userEvent.click(screen.getByRole('button', { name: 'abrir' }))
    fireEvent.mouseDown(screen.getByRole('dialog'))
    fireEvent.click(screen.getByRole('dialog'))
    fireEvent.mouseDown(screen.getByRole('button', { name: 'primeiro' }))  // inside the card: never closes
    fireEvent.click(screen.getByRole('button', { name: 'primeiro' }))
    expect(onClose2).not.toHaveBeenCalled()
  })

  it('regression: a click that did not start on the backdrop does not close it (double-click, drag out)', async () => {
    const onClose = vi.fn()
    render(<Opener onClose={onClose} />)
    await userEvent.click(screen.getByRole('button', { name: 'abrir' }))
    const backdrop = screen.getByRole('dialog')
    // the second half of a double-click whose first click opened the dialog: no mousedown on it
    fireEvent.click(backdrop)
    // a text selection dragged from a field out onto the backdrop
    fireEvent.mouseDown(screen.getByRole('textbox', { name: 'Valor' }))
    fireEvent.click(backdrop)
    // pressed on the backdrop, released inside: the click target is not the backdrop
    fireEvent.mouseDown(backdrop)
    fireEvent.mouseUp(screen.getByRole('button', { name: 'primeiro' }))
    fireEvent.click(screen.getByRole('button', { name: 'primeiro' }))
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog')).toBeTruthy()
  })

  it('regression: under StrictMode, focus goes into the dialog and back to the opener (Modal pattern)', async () => {
    function Unmounting() {
      const [open, setOpen] = useState(false)
      return <>
        <button onClick={() => setOpen(true)}>abrir</button>
        {open && <Dialog title="Pastas" onClose={() => setOpen(false)}><button>dentro</button></Dialog>}
      </>
    }
    render(<StrictMode><Unmounting /></StrictMode>)
    const opener = screen.getByRole('button', { name: 'abrir' })
    await userEvent.click(opener)
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'dentro' }))
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(opener)
  })

  it('regression: under StrictMode the dialog stays open after mounting (its own close is not taken for the browser\'s)', async () => {
    const onClose = vi.fn()
    function Unmounting() {
      const [open, setOpen] = useState(false)
      return <>
        <button onClick={() => setOpen(true)}>abrir</button>
        {open && <Dialog title="Pastas" onClose={() => { onClose(); setOpen(false) }}><button>dentro</button></Dialog>}
      </>
    }
    render(<StrictMode><Unmounting /></StrictMode>)
    await userEvent.click(screen.getByRole('button', { name: 'abrir' }))
    await act(() => new Promise((r) => setTimeout(r, 10)))  // let the queued `close` events arrive
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog', { name: 'Pastas' })).toHaveProperty('open', true)
  })

  it('regression: Esc on a tooltip inside the dialog hides the tooltip only; the next Esc closes', async () => {
    const onClose = vi.fn()
    render(<Opener onClose={onClose}><Tooltip content="Volta a ler o ficheiro."><button>Ler outra vez</button></Tooltip></Opener>)
    await userEvent.click(screen.getByRole('button', { name: 'abrir' }))
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Ler outra vez' }))
    const tip = screen.getByRole('tooltip', { hidden: true })
    expect(tip.dataset.open).toBe('true')  // shown on keyboard focus
    await userEvent.keyboard('{Escape}')
    expect(tip.dataset.open).toBeUndefined()
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog')).toBeTruthy()
    await userEvent.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('while open, the toast region lives inside it (the rest of the page is inert); it moves back after', async () => {
    function WithToast() {
      const toast = useToast()
      return <Opener><button onClick={() => toast.show({ message: 'Ficheiro lido outra vez.', tone: 'info' })}>avisar</button></Opener>
    }
    render(<ToastProvider><WithToast /></ToastProvider>)
    const region = () => document.querySelector('.ui-toast-region')!
    expect(region().closest('dialog')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'abrir' }))
    await userEvent.click(screen.getByRole('button', { name: 'avisar' }))
    expect(region().closest('dialog')).toBe(screen.getByRole('dialog'))
    expect(within(screen.getByRole('dialog')).getByText('Ficheiro lido outra vez.')).toBeTruthy()
    await userEvent.keyboard('{Escape}')
    expect(region().closest('dialog')).toBeNull()
    expect(screen.getByText('Ficheiro lido outra vez.')).toBeTruthy()
  })

  it('gives focus back when the parent unmounts it while open (the Modal pattern)', async () => {
    function Unmounting() {
      const [open, setOpen] = useState(false)
      return <>
        <button onClick={() => setOpen(true)}>abrir</button>
        {open && <Dialog title="Pastas" onClose={() => setOpen(false)}><button onClick={() => setOpen(false)}>feito</button></Dialog>}
      </>
    }
    render(<Unmounting />)
    const opener = screen.getByRole('button', { name: 'abrir' })
    await userEvent.click(opener)
    await userEvent.click(screen.getByRole('button', { name: 'feito' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(opener)
  })

  it('initialFocus wins over everything else', async () => {
    function WithInitial() {
      const ref = useRef<HTMLButtonElement>(null)
      return <Dialog title="Repor o ficheiro?" onClose={() => {}} initialFocus={ref}
        footer={<><Button ref={ref}>Cancelar</Button><Button variant="primary">Repor ficheiro</Button></>}>
        <input aria-label="Nota" data-autofocus />
      </Dialog>
    }
    render(<WithInitial />)
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancelar' }))
  })
})

function Asker({ options, onAnswer }: { options: ConfirmOptions; onAnswer: (ok: boolean) => void }) {
  const ask = useConfirm()
  return <button onClick={async () => onAnswer(await ask(options))}>Apagar</button>
}

const APAGAR: ConfirmOptions = { title: 'Apagar o objetivo «Férias»?', body: 'Podes desfazer logo a seguir.', confirmLabel: 'Apagar objetivo', tone: 'danger' }

describe('useConfirm', () => {
  const setup = (options = APAGAR) => {
    const onAnswer = vi.fn()
    render(<ConfirmProvider><Asker options={options} onAnswer={onAnswer} /></ConfirmProvider>)
    return { onAnswer, opener: screen.getByRole('button', { name: 'Apagar' }) }
  }

  it('asks in an alertdialog named by the question, with focus on «Cancelar»', async () => {
    const { opener } = setup()
    await userEvent.click(opener)
    const dialog = screen.getByRole('alertdialog', { name: 'Apagar o objetivo «Férias»?' })
    expect(dialog.textContent).toContain('Podes desfazer logo a seguir.')
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancelar' }))
  })

  it('resolves true on the confirm button (destructive look for tone danger) and gives focus back', async () => {
    const { onAnswer, opener } = setup()
    await userEvent.click(opener)
    const yes = screen.getByRole('button', { name: 'Apagar objetivo' })
    expect(yes.className).toContain('ui-button--danger')
    await userEvent.click(yes)
    expect(onAnswer).toHaveBeenCalledWith(true)
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(document.activeElement).toBe(opener)
  })

  it('resolves false on «Cancelar», on Esc and on «Fechar»; Enter right after opening cancels', async () => {
    const { onAnswer, opener } = setup()
    await userEvent.click(opener)
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    await userEvent.click(opener)
    await userEvent.keyboard('{Escape}')
    await userEvent.click(opener)
    await userEvent.click(screen.getByRole('button', { name: 'Fechar' }))
    await userEvent.click(opener)
    await userEvent.keyboard('{Enter}')  // focus is on «Cancelar»
    expect(onAnswer.mock.calls).toEqual([[false], [false], [false], [false]])
  })

  it('a non-destructive question uses the primary look', async () => {
    const { opener } = setup({ title: 'Substituir o ficheiro de dados?', confirmLabel: 'Substituir ficheiro' })
    await userEvent.click(opener)
    expect(screen.getByRole('button', { name: 'Substituir ficheiro' }).className).toContain('ui-button--primary')
  })

  it('asking again while a question is open answers the first one with false', async () => {
    const grabbed: { confirm?: ReturnType<typeof useConfirm> } = {}
    function Grab() {
      const ask = useConfirm()
      useEffect(() => { grabbed.confirm = ask }, [ask])
      return null
    }
    render(<ConfirmProvider><Grab /></ConfirmProvider>)
    const confirm = grabbed.confirm!
    let first!: Promise<boolean>
    let second!: Promise<boolean>
    act(() => { first = confirm({ title: 'Primeira?', confirmLabel: 'Sim, primeira' }) })
    act(() => { second = confirm({ title: 'Segunda?', confirmLabel: 'Sim, segunda' }) })
    await expect(first).resolves.toBe(false)
    expect(screen.getByRole('alertdialog', { name: 'Segunda?' })).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Sim, segunda' }))
    await expect(second).resolves.toBe(true)
  })

  it('rendering without a provider is fine; asking without one throws', () => {
    const grabbed: { confirm?: ReturnType<typeof useConfirm> } = {}
    function Grab() {
      const ask = useConfirm()
      useEffect(() => { grabbed.confirm = ask }, [ask])
      return null
    }
    render(<Grab />)
    expect(() => grabbed.confirm!(APAGAR)).toThrow(/ConfirmProvider/)
  })
})
