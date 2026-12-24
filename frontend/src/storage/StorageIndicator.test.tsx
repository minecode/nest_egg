import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { ConfirmContext } from '../primitives/confirmContext'
import { peopleText } from './indicator'
import type { FolderStore } from './folderStore'
import { FolderSwitch, StorageIndicator } from './StorageIndicator'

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

  it('announces with role="alert" that leaving would lose changes (limited mode)', () => {
    render(<StorageIndicator state={{ status: 'limited', name: 'livro', ws: 'pasta', demo: false, dirty: 2, firstDirtyAt: 1, leaving: true }} store={store} onDownload={() => {}} privacy={PRIVACY} />)
    expect(screen.getByRole('alert').textContent).toContain('Tens 2 alterações por descarregar.')
  })

  it('access lost: offers the way out, and leaves the alert to the toast (FolderGate), not to be read twice', () => {
    render(<StorageIndicator state={{ status: 'lost', name: 'Casa Teste', ws: 'pasta' }} store={store} onDownload={() => {}} privacy={PRIVACY} />)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByRole('button', { name: /Sem acesso à pasta/ }).dataset.state).toBe('lost')
    expect(screen.getByText('Dar acesso outra vez', { selector: 'button' })).toBeTruthy()
  })

  const popOf = (pill: HTMLElement) => document.getElementById(pill.getAttribute('popovertarget')!)!

  it('popover (#173): folder name as title, the people, the help text; only one folder: «Escolher outra pasta» directly', async () => {
    const user = userEvent.setup()
    const choose = vi.fn()
    render(<StorageIndicator state={{ status: 'ready', name: 'Casa Teste', ws: 'pasta', save: { state: 'saved', at: Date.now() }, backups: 0 }}
      store={{ choose } as unknown as FolderStore} onDownload={() => {}} privacy={PRIVACY} people={['Ana', 'Bruno']} />)
    const pill = screen.getByRole('button', { name: /Casa Teste: Guardado/ })
    expect(pill.getAttribute('aria-describedby')).toBeTruthy()
    expect(document.getElementById(pill.getAttribute('aria-describedby')!)!.textContent).toBe('Estado da pasta. Carrega para ver os detalhes ou mudar de pasta.')
    const pop = popOf(pill)
    expect(pop.getAttribute('role')).toBe('dialog')
    expect(document.getElementById(pop.getAttribute('aria-labelledby')!)!.textContent).toBe('Casa Teste')
    expect(within(pop).getByText('Ana e Bruno')).toBeTruthy()
    expect(within(pop).queryByRole('button', { name: 'Mudar de pasta', hidden: true })).toBeNull() // no disclosure for one folder
    await user.click(within(pop).getByRole('button', { name: 'Escolher outra pasta', hidden: true }))
    expect(choose).toHaveBeenCalledTimes(1)
    expect(within(pop).getByText(PRIVACY)).toBeTruthy()
  })

  it('switching folder with changes not saved asks first (Confirm), and a «no» keeps the folder', async () => {
    const user = userEvent.setup()
    const choose = vi.fn()
    const ask = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    render(<ConfirmContext value={ask}>
      <StorageIndicator state={{ status: 'ready', name: 'Casa Teste', ws: 'pasta', save: { state: 'failed', reason: 'io' }, backups: 0 }}
        store={{ choose } as unknown as FolderStore} onDownload={() => {}} privacy={PRIVACY} />
    </ConfirmContext>)
    const pop = popOf(screen.getByRole('button', { name: /Casa Teste: Erro ao guardar/ }))
    const other = within(pop).getByRole('button', { name: 'Escolher outra pasta', hidden: true })
    await user.click(other)
    expect(ask).toHaveBeenCalledTimes(1)
    expect(choose).not.toHaveBeenCalled()
    await user.click(other)
    expect(choose).toHaveBeenCalledTimes(1)
  })

  it('no «Mudar de pasta» in the demo nor in limited mode (their own action takes the place)', () => {
    const { unmount } = render(<StorageIndicator state={{ status: 'limited', name: 'Exemplo', ws: 'd', demo: true, dirty: 0, firstDirtyAt: null, leaving: false }}
      store={store} onDownload={() => {}} privacy={PRIVACY} />)
    expect(screen.queryByRole('button', { name: 'Mudar de pasta', hidden: true })).toBeNull()
    expect(screen.getByRole('button', { name: 'Começar com os meus dados', hidden: true })).toBeTruthy()
    unmount()
    render(<StorageIndicator state={{ status: 'limited', name: 'data.xlsx', ws: 'l', demo: false, dirty: 2, firstDirtyAt: null, leaving: false }}
      store={store} onDownload={() => {}} privacy={PRIVACY} />)
    expect(screen.queryByRole('button', { name: 'Mudar de pasta', hidden: true })).toBeNull()
  })

  it('peopleText follows the list rules of voz.md', () => {
    expect(peopleText(['Ana'])).toBe('Ana')
    expect(peopleText(['Ana', 'Bruno'])).toBe('Ana e Bruno')
    expect(peopleText(['Ana', 'Bruno', 'Carla'])).toBe('Ana, Bruno e Carla')
  })

  it('changed outside the app: leaving asks only while a change made here is not saved (QA-D9)', async () => {
    const user = userEvent.setup()
    for (const unsaved of [true, false]) {
      const forget = vi.fn()
      const ask = vi.fn().mockResolvedValue(false)
      const { unmount } = render(<ConfirmContext value={ask}>
        <StorageIndicator state={{ status: 'external-change', name: 'Casa Teste', ws: 'pasta', unsaved }}
          store={{ forget } as unknown as FolderStore} onDownload={() => {}} privacy={PRIVACY} />
      </ConfirmContext>)
      await user.click(screen.getByRole('button', { name: 'Esquecer esta pasta', hidden: true }))
      expect(ask).toHaveBeenCalledTimes(unsaved ? 1 : 0)
      expect(forget).toHaveBeenCalledTimes(unsaved ? 0 : 1)
      unmount()
    }
  })

  it('access lost: «Escolher outra pasta» and «Esquecer esta pasta» ask first; «no» changes nothing and refocuses the indicator', async () => {
    const user = userEvent.setup()
    const choose = vi.fn(), forget = vi.fn()
    const ask = vi.fn().mockResolvedValue(false)
    render(<ConfirmContext value={ask}>
      <StorageIndicator state={{ status: 'lost', name: 'Casa Teste', ws: 'pasta' }}
        store={{ choose, forget } as unknown as FolderStore} onDownload={() => {}} privacy={PRIVACY} />
    </ConfirmContext>)
    const pill = screen.getByRole('button', { name: /Casa Teste: Sem acesso à pasta/ })
    const pop = popOf(pill)
    await user.click(within(pop).getByRole('button', { name: 'Escolher outra pasta', hidden: true }))
    await user.click(within(pop).getByRole('button', { name: 'Esquecer esta pasta', hidden: true }))
    expect(ask).toHaveBeenCalledTimes(2)
    expect(ask.mock.calls.map(([o]) => o.confirmLabel)).toEqual(['Mudar e perder alterações', 'Esquecer e perder alterações'])
    expect(choose).not.toHaveBeenCalled()
    expect(forget).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(pill)
  })

  it('FolderSwitch with recent folders: a disclosure, the open one «Aberta» with aria-current, the others «Abrir «X»»', async () => {
    const user = userEvent.setup()
    const onOpen = vi.fn()
    render(<FolderSwitch folders={[{ id: 'a', name: 'Casa', current: true }, { id: 'b', name: 'Praia', current: false }]}
      onOpen={onOpen} chooseLabel="Gerir pastas" onChoose={() => {}} />)
    const toggle = screen.getByRole('button', { name: 'Mudar de pasta' })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    await user.click(toggle)
    expect(screen.getByText('Aberta').closest('li')!.getAttribute('aria-current')).toBe('true')
    await user.click(screen.getByRole('button', { name: 'Abrir «Praia»' }))
    expect(onOpen).toHaveBeenCalledWith('b', expect.anything())
  })
})
