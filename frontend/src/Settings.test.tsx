import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api, type Categories } from './api'
import { ColorsProvider, usePalette } from './colorsContext'
import { SettingsPage } from './Settings'

const WS = 'ws1'
const SAVED = { ok: true, settings: {} } as unknown as Awaited<ReturnType<typeof api.addCategory>>
const ALL = [2025, 2026, 2027]

const book = (gym: number[], extra: Categories['groups'] = []): Categories => ({
  managed: true,
  groups: [
    { name: 'Casa', categories: [{ name: 'Renda', years: ALL }, { name: 'Luz', years: ALL }] },
    { name: 'Lazer', categories: [{ name: 'Ginásio', years: gym }] },
    ...extra,
  ],
  temporary: { 2025: [], 2026: ['Obras'], 2027: [] },
})

const onDone = vi.fn()
const page = (cats: Categories) => {
  vi.spyOn(api, 'categories').mockResolvedValue(cats)
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <SettingsPage ws={WS} years={ALL} defaultYear={2026} onDone={onDone} />
    </QueryClientProvider>,
  )
}
const row = async (name: string) => within((await screen.findByText((_, el) => el?.tagName === 'LI' && !!el.textContent?.startsWith(name))))

beforeEach(() => { onDone.mockReset() })
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('categories of each year (#183)', () => {
  it('says nothing about years when every year has the same categories', async () => {
    page(book(ALL))
    expect(await screen.findByText(/As categorias valem para todos os anos\. Renomear muda o nome em todos\./)).toBeTruthy()
    expect(screen.queryByText(/só em/)).toBeNull()
  })

  it('names the years of a category that not every year has', async () => {
    page(book([2026, 2027]))
    expect((await row('Ginásio')).getByText('só em 2026 e 2027')).toBeTruthy()
    expect((await row('Renda')).queryByText(/só em/)).toBeNull()
    expect(screen.getByText(/Nem todos os anos têm as mesmas categorias\. Renomear uma muda o nome em todos os anos que a têm\./)).toBeTruthy()
  })

  it.each([
    [[2026, 2027], '«Cinema» adicionada a «Lazer» em 2026 e 2027'],
    [ALL, '«Cinema» adicionada a «Lazer» em todos os anos'],
  ])('says to which years a new category went: %j', async (years, message) => {
    page(book(ALL))
    const add = vi.spyOn(api, 'addCategory').mockResolvedValue({ ...SAVED, years })
    fireEvent.click(await screen.findByRole('button', { name: '+ Categoria em Lazer' }))
    fireEvent.change(screen.getByLabelText('Nova categoria'), { target: { value: 'Cinema' } })
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar' }))
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(message))
    expect(add).toHaveBeenCalledWith(WS, { section: 'regular', name: 'Cinema', group: 'Lazer' })
  })

  it.each([
    [[2025], '«Ginásio» passou a «Desporto» em 2025'],
    [ALL, '«Ginásio» passou a «Desporto»'],
  ])('says in which years a category was renamed: %j', async (years, message) => {
    page(book(years))
    const rename = vi.spyOn(api, 'renameCategory').mockResolvedValue({ ...SAVED, changed: ['x'], years })
    fireEvent.click((await row('Ginásio')).getByRole('button', { name: 'Renomear' }))
    fireEvent.change(screen.getByLabelText('Novo nome'), { target: { value: 'Desporto' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(message))
    expect(rename).toHaveBeenCalledWith(WS, { old: 'Ginásio', section: 'regular', kind: 'category', group: 'Lazer', new: 'Desporto' })
  })

  it('opens one form alone for a category that is listed in two groups', async () => {
    const cats = book([2026, 2027])
    cats.groups[0].categories.push({ name: 'Ginásio', years: [2025] })
    page(cats)
    const items = await screen.findAllByText((_, el) => el?.tagName === 'LI' && !!el.textContent?.startsWith('Ginásio'))
    expect(items).toHaveLength(2)
    fireEvent.click(within(items[0]).getByRole('button', { name: 'Renomear' }))
    expect(screen.getAllByLabelText('Novo nome')).toHaveLength(1)
  })

  it('an extraordinary category is still added to its year alone', async () => {
    page(book(ALL))
    vi.spyOn(api, 'addCategory').mockResolvedValue(SAVED)  // the engine names no years here
    fireEvent.click(await screen.findByRole('button', { name: '+ Categoria temporária em 2026' }))
    fireEvent.change(screen.getByLabelText('Nova categoria temporária'), { target: { value: 'Férias' } })
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar' }))
    await waitFor(() => expect(onDone).toHaveBeenCalledWith('Categoria temporária «Férias» criada em 2026'))
  })

  it.each([['before', false], ['after', true]])('a category that changed group wears the colour of the latest one (listed %s it)', async (_, flip) => {
    const cats = book([2026, 2027])
    cats.groups[0].categories.push({ name: 'Ginásio', years: [2025] })  // it was in «Casa» in 2025
    if (flip) cats.groups.reverse()
    vi.spyOn(api, 'categories').mockResolvedValue(cats)
    const Colour = () => <output>{usePalette().category('Ginásio')}</output>
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ColorsProvider value={{ map: { groups: { Casa: '#111111', Lazer: '#222222' } }, ws: WS }}><Colour /></ColorsProvider>
      </QueryClientProvider>,
    )
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('#222222'))
  })
})
