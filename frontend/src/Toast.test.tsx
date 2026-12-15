import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ToastProvider } from './Toast'
import { TOAST_MS, useToast, type ToastInput } from './toastContext'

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

  it('a new toast replaces the current one', () => {
    showToast({ message: 'Primeiro', tone: 'success', onUndo: vi.fn() })
    fireEvent.click(screen.getByText('mostrar'))
    expect(screen.getAllByRole('status')).toHaveLength(1)
  })
})
