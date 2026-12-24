import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { useEffect, useRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ToastProvider } from './Toast'
import { MAX_TOASTS, TOAST_INFO_MS, TOAST_MS, useToast, type ToastInput } from './toastContext'

function Trigger({ toast }: { toast: ToastInput }) {
  const { show } = useToast()
  return <button onClick={() => show(toast)}>mostrar</button>
}

function showToast(toast: ToastInput) {
  render(<ToastProvider><Trigger toast={toast} /></ToastProvider>)
  fireEvent.click(screen.getByText('mostrar'))
}

describe('ToastProvider', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('offers "Desfazer" on a successful write and calls undo once, closing the toast', () => {
    const onUndo = vi.fn()
    showToast({ message: 'Despesa adicionada', tone: 'success', onUndo })
    fireEvent.click(screen.getByRole('button', { name: 'Desfazer' }))
    expect(onUndo).toHaveBeenCalledTimes(1)
    expect(screen.queryByText('Despesa adicionada')).toBeNull()
  })

  it('never offers "Desfazer" on an error, even when given an undo', () => {
    showToast({ message: 'Falhou a gravação', tone: 'error', onUndo: vi.fn() })
    expect(screen.getByRole('alert').textContent).toContain('Falhou a gravação')
    expect(screen.queryByRole('button', { name: 'Desfazer' })).toBeNull()
  })

  it('never offers "Desfazer" on info (e.g. after an undo)', () => {
    showToast({ message: 'Última alteração desfeita.', tone: 'info', onUndo: vi.fn() })
    expect(screen.getByRole('status').textContent).toContain('Última alteração desfeita.')
    expect(screen.queryByRole('button', { name: 'Desfazer' })).toBeNull()
  })

  it('an action runs, and the toast stays until it is taken away: it may not have worked', () => {
    const run = vi.fn()
    showToast({ message: 'Não foi possível guardar.', tone: 'error', action: { label: 'Tentar outra vez', run } })
    fireEvent.click(screen.getByRole('button', { name: 'Tentar outra vez' }))
    expect(run).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('alert').textContent).toContain('Não foi possível guardar.')
  })

  it('one toast per key: the newest takes its place, and only that one is dismissed', () => {
    const api: { current?: ReturnType<typeof useToast> } = {}
    function Grab() { const t = useToast(); useEffect(() => { api.current = t }); return null }
    render(<ToastProvider><Grab /></ToastProvider>)
    act(() => {
      api.current!.show({ message: 'Aviso', tone: 'info' })
      api.current!.show({ message: 'Primeira falha', tone: 'error', key: 'storage' })
      api.current!.show({ message: 'Segunda falha', tone: 'error', key: 'storage' })
    })
    expect(screen.getAllByRole('alert').map((t) => t.textContent)).toEqual([expect.stringContaining('Segunda falha')])
    act(() => api.current!.dismiss('storage'))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByRole('status').textContent).toContain('Aviso')
  })

  it('goes away after the duration', () => {
    showToast({ message: 'Gravado', tone: 'success', onUndo: vi.fn() })
    act(() => { vi.advanceTimersByTime(TOAST_MS - 100) })
    expect(screen.queryByText('Gravado')).not.toBeNull()
    act(() => { vi.advanceTimersByTime(200) })
    expect(screen.queryByText('Gravado')).toBeNull()
  })

  it('pauses while hovered and resumes on leave', () => {
    showToast({ message: 'Gravado', tone: 'success', onUndo: vi.fn() })
    const toast = screen.getByRole('status')
    act(() => { vi.advanceTimersByTime(5_000) })
    fireEvent.mouseEnter(toast)
    act(() => { vi.advanceTimersByTime(60_000) })
    expect(screen.queryByText('Gravado')).not.toBeNull()
    fireEvent.mouseLeave(toast)
    act(() => { vi.advanceTimersByTime(4_000) })
    expect(screen.queryByText('Gravado')).not.toBeNull()
    act(() => { vi.advanceTimersByTime(1_100) })
    expect(screen.queryByText('Gravado')).toBeNull()
  })

  it('pauses while focused (keyboard users reaching "Desfazer")', () => {
    showToast({ message: 'Gravado', tone: 'success', onUndo: vi.fn() })
    const undo = screen.getByRole('button', { name: 'Desfazer' })
    act(() => { undo.focus() })
    act(() => { vi.advanceTimersByTime(60_000) })
    expect(screen.queryByText('Gravado')).not.toBeNull()
    act(() => { undo.blur() })
    act(() => { vi.advanceTimersByTime(TOAST_MS) })
    expect(screen.queryByText('Gravado')).toBeNull()
  })

  // FE-7 queue: this replaced "a new toast replaces the current one" (one toast at a time, the MVP).
  it('queues toasts, newest last, at most MAX_TOASTS on screen', () => {
    render(<ToastProvider><Many /></ToastProvider>)
    for (let i = 1; i <= MAX_TOASTS + 1; i++) fireEvent.click(screen.getByRole('button', { name: `info ${i}` }))
    const shown = screen.getAllByRole('status').map((t) => t.textContent)
    expect(shown).toHaveLength(MAX_TOASTS)
    expect(shown[0]).toContain('Aviso 2')  // the oldest was pushed out
    expect(shown.at(-1)).toContain(`Aviso ${MAX_TOASTS + 1}`)
  })

  it('each toast times out on its own; informative ones sooner than those with "Desfazer"', () => {
    render(<ToastProvider><Many /></ToastProvider>)
    fireEvent.click(screen.getByRole('button', { name: 'gravar' }))
    fireEvent.click(screen.getByRole('button', { name: 'info 1' }))
    act(() => { vi.advanceTimersByTime(TOAST_INFO_MS + 50) })
    expect(screen.queryByText('Aviso 1')).toBeNull()
    expect(screen.queryByText('Gravado')).not.toBeNull()
    act(() => { vi.advanceTimersByTime(TOAST_MS - TOAST_INFO_MS) })
    expect(screen.queryByText('Gravado')).toBeNull()
  })

  it('scoped undo: only the newest toast offers "Desfazer", so an older one never undoes a later change', () => {
    const first = vi.fn()
    const second = vi.fn()
    render(<ToastProvider><Many undo={[first, second]} /></ToastProvider>)
    fireEvent.click(screen.getByRole('button', { name: 'gravar' }))
    fireEvent.click(screen.getByRole('button', { name: 'gravar' }))
    const [older, newer] = screen.getAllByRole('status')
    expect(within(older).queryByRole('button', { name: 'Desfazer' })).toBeNull()
    fireEvent.click(within(newer).getByRole('button', { name: 'Desfazer' }))
    expect(second).toHaveBeenCalledTimes(1)
    expect(first).not.toHaveBeenCalled()
  })

  it('any newer toast (even an error) takes "Desfazer" away from an older success', () => {
    render(<ToastProvider><Many /></ToastProvider>)
    fireEvent.click(screen.getByRole('button', { name: 'gravar' }))
    fireEvent.click(screen.getByRole('button', { name: 'falhar' }))
    expect(screen.queryByRole('button', { name: 'Desfazer' })).toBeNull()
    expect(screen.getByRole('status').textContent).toContain('Gravado')
  })

  it('regression: closing the newest toast does not give "Desfazer" back to the older success', () => {
    const first = vi.fn()
    render(<ToastProvider><Many undo={[first, vi.fn()]} /></ToastProvider>)
    fireEvent.click(screen.getByRole('button', { name: 'gravar' }))
    fireEvent.click(screen.getByRole('button', { name: 'gravar' }))
    const [, newer] = screen.getAllByRole('status')
    fireEvent.click(within(newer).getByRole('button', { name: 'Fechar' }))
    expect(screen.getAllByRole('status')).toHaveLength(1)
    // the engine's undo is "the last backup": here it would undo the second write, not the first
    expect(screen.queryByRole('button', { name: 'Desfazer' })).toBeNull()
    expect(first).not.toHaveBeenCalled()
  })

  it('regression: a newer info toast that expires first does not give "Desfazer" back either', () => {
    render(<ToastProvider><Many /></ToastProvider>)
    fireEvent.click(screen.getByRole('button', { name: 'gravar' }))
    fireEvent.click(screen.getByRole('button', { name: 'info 1' }))
    act(() => { vi.advanceTimersByTime(TOAST_INFO_MS + 50) })
    expect(screen.queryByText('Aviso 1')).toBeNull()
    expect(screen.queryByText('Gravado')).not.toBeNull()
    expect(screen.queryByRole('button', { name: 'Desfazer' })).toBeNull()
  })

  it('regression: same after a newer error is closed', () => {
    render(<ToastProvider><Many /></ToastProvider>)
    fireEvent.click(screen.getByRole('button', { name: 'gravar' }))
    fireEvent.click(screen.getByRole('button', { name: 'falhar' }))
    fireEvent.click(within(screen.getByRole('alert')).getByRole('button', { name: 'Fechar' }))
    expect(screen.queryByRole('button', { name: 'Desfazer' })).toBeNull()
  })

  it('errors stay until closed (role="alert"), even with a short duration', () => {
    render(<ToastProvider duration={1_000}><Many /></ToastProvider>)
    fireEvent.click(screen.getByRole('button', { name: 'falhar' }))
    act(() => { vi.advanceTimersByTime(10 * 60_000) })
    expect(screen.getByRole('alert').textContent).toContain('Falhou a gravação')
    fireEvent.click(within(screen.getByRole('alert')).getByRole('button', { name: 'Fechar' }))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('a full queue drops the oldest non-error first', () => {
    render(<ToastProvider><Many /></ToastProvider>)
    fireEvent.click(screen.getByRole('button', { name: 'falhar' }))
    for (let i = 1; i <= MAX_TOASTS; i++) fireEvent.click(screen.getByRole('button', { name: `info ${i}` }))
    expect(screen.getByRole('alert').textContent).toContain('Falhou a gravação')
    expect(screen.getAllByRole('status').map((t) => t.textContent)).toEqual([
      expect.stringContaining('Aviso 2'), expect.stringContaining('Aviso 3'),
    ])
  })

  it('"Fechar" closes only its own toast', () => {
    render(<ToastProvider><Many /></ToastProvider>)
    fireEvent.click(screen.getByRole('button', { name: 'info 1' }))
    fireEvent.click(screen.getByRole('button', { name: 'info 2' }))
    fireEvent.click(within(screen.getAllByRole('status')[0]).getByRole('button', { name: 'Fechar' }))
    expect(screen.getAllByRole('status').map((t) => t.textContent)).toEqual([expect.stringContaining('Aviso 2')])
  })
})

function Many({ undo = [] }: { undo?: (() => void)[] }) {
  const { show } = useToast()
  const writes = useRef(0)
  return (
    <>
      {Array.from({ length: MAX_TOASTS + 1 }, (_, i) => (
        <button key={i} onClick={() => show({ message: `Aviso ${i + 1}`, tone: 'info' })}>info {i + 1}</button>
      ))}
      <button onClick={() => { const n = writes.current++; show({ message: 'Gravado', tone: 'success', onUndo: undo[n] ?? vi.fn() }) }}>gravar</button>
      <button onClick={() => show({ message: 'Falhou a gravação', tone: 'error' })}>falhar</button>
    </>
  )
}
