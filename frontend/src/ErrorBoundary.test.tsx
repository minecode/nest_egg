import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ErrorBoundary } from './ErrorBoundary'

let shouldThrow = true
function Fragile() {
  if (shouldThrow) throw new Error('Saldo 12 345,67 € em Conta Ordenado')
  return <p>conteúdo</p>
}

describe('ErrorBoundary', () => {
  beforeEach(() => {
    shouldThrow = true
    vi.spyOn(console, 'error').mockImplementation(() => {})  // React and the boundary log the error
  })
  afterEach(() => { vi.restoreAllMocks() })

  it('shows the fallback with "Recarregar" and without the error message', () => {
    render(<ErrorBoundary><Fragile /></ErrorBoundary>)
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toContain('Não foi possível mostrar esta página.')
    expect(screen.getByRole('button', { name: 'Recarregar' })).toBeTruthy()
    expect(document.body.textContent).not.toContain('12 345,67')
    expect(document.body.textContent).not.toContain('Conta Ordenado')
  })

  it('page scope: "Recarregar" draws the page again', () => {
    render(<ErrorBoundary><Fragile /></ErrorBoundary>)
    shouldThrow = false
    fireEvent.click(screen.getByRole('button', { name: 'Recarregar' }))
    expect(screen.getByText('conteúdo')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('root scope: says the app failed', () => {
    render(<ErrorBoundary scope="root"><Fragile /></ErrorBoundary>)
    expect(screen.getByRole('alert').textContent).toContain('A aplicação encontrou um erro.')
  })

  it('renders children when nothing fails', () => {
    shouldThrow = false
    render(<ErrorBoundary><Fragile /></ErrorBoundary>)
    expect(screen.getByText('conteúdo')).toBeTruthy()
  })
})
