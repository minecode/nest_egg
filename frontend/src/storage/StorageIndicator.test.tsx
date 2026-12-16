import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { FolderStore } from './folderStore'
import { StorageIndicator } from './StorageIndicator'

const store = {} as FolderStore
const PRIVACY = 'frase'

describe('StorageIndicator', () => {
  it('names the folder and the state, with data-state for tests', () => {
    render(<StorageIndicator state={{ status: 'ready', name: 'Casa Teste', ws: 'pasta', save: { state: 'saved', at: Date.now() }, backups: 2 }}
      store={store} onDownload={() => {}} privacy={PRIVACY} />)
    const pill = screen.getByRole('button', { name: /Casa Teste: Guardado agora mesmo/ })
    expect(pill.dataset.state).toBe('ready')
    expect(pill.dataset.save).toBe('saved')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('announces errors with role="alert" and offers the way out', () => {
    render(<StorageIndicator state={{ status: 'lost', name: 'Casa Teste', ws: 'pasta' }} store={store} onDownload={() => {}} privacy={PRIVACY} />)
    expect(screen.getByRole('alert').textContent).toContain('Sem acesso à pasta «Casa Teste».')
    expect(screen.getByRole('button', { name: /Sem acesso à pasta/ }).dataset.state).toBe('lost')
    expect(screen.getByText('Dar acesso outra vez', { selector: 'button' })).toBeTruthy()
  })
})
