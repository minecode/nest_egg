import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Suspense, type ComponentType } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ErrorBoundary } from './ErrorBoundary'
import { lazyNamed } from './lazyPage'

const Page = ({ name }: { name: string }) => <h2>Página {name}</h2>

type PageModule = { Page: typeof Page }

function shell(Lazy: ComponentType<{ name: string }>) {
  return render(
    <>
      <nav aria-label="Páginas"><a href="#x">Outra página</a></nav>
      <ErrorBoundary>
        <Suspense fallback={<p>A carregar…</p>}><Lazy name="Teste" /></Suspense>
      </ErrorBoundary>
    </>,
  )
}

describe('lazyNamed: a chunk that fails to load', () => {
  afterEach(() => vi.restoreAllMocks())

  it('shows the page error (the shell stays), and «Recarregar» downloads it again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const load = vi.fn<() => Promise<PageModule>>()
      .mockRejectedValueOnce(new TypeError('Failed to fetch dynamically imported module'))
      .mockResolvedValue({ Page })
    const Lazy = lazyNamed(load, 'Page')
    shell(Lazy)
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Não foi possível mostrar esta página.')
    expect(screen.getByRole('navigation', { name: 'Páginas' })).toBeTruthy()
    expect(load).toHaveBeenCalledTimes(1)  // no download loop while the error is shown

    await userEvent.click(screen.getByRole('button', { name: 'Recarregar' }))
    expect(await screen.findByRole('heading', { name: 'Página Teste' })).toBeTruthy()
    expect(load).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('failing again right after «Recarregar» reloads the tab (the files may have been replaced)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const reload = vi.fn()
    vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, reload })
    const load = vi.fn<() => Promise<PageModule>>().mockRejectedValue(new TypeError('Failed to fetch dynamically imported module'))
    shell(lazyNamed(load, 'Page'))
    await userEvent.click(await screen.findByRole('button', { name: 'Recarregar' }))
    expect(reload).not.toHaveBeenCalled()  // the first time: download again in place
    await userEvent.click(await screen.findByRole('button', { name: 'Recarregar' }))
    expect(load).toHaveBeenCalledTimes(2)
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('a render error that is not a chunk failure just redraws, as before', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    let fail = true
    const Boom = () => { if (fail) throw new Error('x'); return <p>ok</p> }
    render(<ErrorBoundary><Boom /></ErrorBoundary>)
    fail = false
    await userEvent.click(screen.getByRole('button', { name: 'Recarregar' }))
    expect(screen.getByText('ok')).toBeTruthy()
  })
})
