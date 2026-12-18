import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { GoalsPanel } from './Goals'
import { ConfirmProvider } from './primitives/Confirm'

// invented data only
function renderPanel(startAdding?: boolean) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}><ConfirmProvider>
      <GoalsPanel ws="w1" goals={[]} rows={[]} today="2026-12-17" startAdding={startAdding} />
    </ConfirmProvider></QueryClientProvider>,
  )
}

describe('Planear › Objetivos: «Adicionar objetivo» (#201)', () => {
  it('without goals: the button and the empty sentence in the voz.md style', async () => {
    const user = userEvent.setup()
    renderPanel()
    expect(screen.getByText('Ainda não há objetivos. Por exemplo, «Entrada da casa: 60 000 € de poupança em 2028».')).toBeTruthy()
    expect(screen.queryByRole('textbox', { name: 'Nome' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Adicionar objetivo' }))
    expect(screen.getByRole('textbox', { name: 'Nome' })).toBeTruthy()
    // opened by hand: the focus stays on the button's place (no jump)
    expect(document.activeElement).not.toBe(screen.getByRole('textbox', { name: 'Nome' }))
    expect(screen.getByRole('button', { name: 'Fechar' })).toBeTruthy()
  })

  it('arriving through #planear/objetivos/novo: the form open, the focus on its first field', () => {
    renderPanel(true)
    const name = screen.getByRole('textbox', { name: 'Nome' })
    expect(document.activeElement).toBe(name)
    expect(screen.queryByRole('button', { name: 'Adicionar objetivo' })).toBeNull()
  })
})
