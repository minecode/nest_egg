import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChartAnim, ChartTable } from './chartKit'

// motion.ts keeps the preference in module state: a fresh module graph per test
async function load(motion: 'reduced' | 'full') {
  vi.resetModules()
  localStorage.setItem('financial-tool:motion', motion)
  const [{ ChartFrame }, kit] = await Promise.all([import('./ChartFrame'), import('./chartKit')])
  return { ChartFrame, kit }
}

const table: ChartTable = {
  columns: ['Mês', 'Receitas', 'Nota'],
  rows: [
    { label: 'jan 2026', values: [1234.5, 'real'] },
    { label: 'fev 2026', values: [null, 'previsto'] },
  ],
}

describe('ChartFrame', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => { vi.useRealTimers(); localStorage.clear() })

  it('names the chart and opens its data table from the keyboard, money formatted with fmt.eur', async () => {
    const { ChartFrame } = await load('full')
    const user = userEvent.setup()
    render(<ChartFrame title="Receitas por mês" table={table} height={200}>{() => <div>plot</div>}</ChartFrame>)
    expect(screen.getByRole('figure', { name: 'Receitas por mês' })).toBeTruthy()
    const toggle = screen.getByRole('button', { name: 'Ver como tabela' })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('table')).toBeNull()

    await user.tab()
    expect(document.activeElement).toBe(toggle)
    await user.keyboard('{Enter}')
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(toggle.textContent).toContain('Esconder tabela')
    const t = screen.getByRole('table', { name: 'Receitas por mês' })
    expect(within(t).getAllByRole('columnheader').map((c) => c.textContent)).toEqual(['Mês', 'Receitas', 'Nota'])
    expect(within(t).getByRole('rowheader', { name: 'jan 2026' })).toBeTruthy()
    const cells = within(t).getAllByRole('cell').map((c) => c.textContent)
    const { fmt } = await import('./api')
    expect(cells).toEqual([fmt.eur(1234.5), 'real', '—', 'previsto'])
    expect(cells[0]).toMatch(/^1\s234,50\s€$/)
    // the scroll region is reachable with Tab (scrollable-region-focusable)
    await user.tab()
    expect(document.activeElement).toBe(screen.getByRole('region', { name: 'Tabela: Receitas por mês' }))
    expect(toggle.getAttribute('aria-controls')).toBe(screen.getByRole('region').parentElement!.id)

    await user.click(toggle)
    expect(screen.queryByRole('table')).toBeNull()
  })

  it('has no toggle when the values are already on screen (table null)', async () => {
    const { ChartFrame } = await load('full')
    render(<ChartFrame title="Por fonte" table={null} height={200}>{() => <div>plot</div>}</ChartFrame>)
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('draws the plot with the Recharts module once it is loaded', async () => {
    const { ChartFrame, kit } = await load('full')
    const R = await kit.loadRecharts()
    const seen: unknown[] = []
    render(<ChartFrame title="Gráfico" table={null} height={200}>{(mod) => { seen.push(mod); return <div>plot drawn</div> }}</ChartFrame>)
    expect(await screen.findByText('plot drawn')).toBeTruthy()
    expect(seen.at(-1)).toBe(R)
  })

  it('animates the entrance on the first mount only, at most 400 ms', async () => {
    const { ChartFrame, kit } = await load('full')
    await kit.loadRecharts()
    const anims: ChartAnim[] = []
    vi.useFakeTimers({ shouldAdvanceTime: true })
    render(<ChartFrame title="Gráfico" table={null} height={200}>{(_, a) => { anims.push(a); return <div>plot</div> }}</ChartFrame>)
    await screen.findByText('plot')
    expect(anims.at(-1)).toEqual({ isAnimationActive: true, animationDuration: 400, animationEasing: 'ease-out' })
    expect(kit.CHART_ENTER_MS).toBeLessThanOrEqual(400)
    await act(async () => { vi.advanceTimersByTime(500) })
    expect(anims.at(-1)!.isAnimationActive).toBe(false)
  })

  it('never animates under reduced motion', async () => {
    const { ChartFrame, kit } = await load('reduced')
    await kit.loadRecharts()
    const anims: ChartAnim[] = []
    render(<ChartFrame title="Gráfico" table={null} height={200}>{(_, a) => { anims.push(a); return <div>plot</div> }}</ChartFrame>)
    await screen.findByText('plot')
    expect(anims.every((a) => !a.isAnimationActive)).toBe(true)
  })

  it('a plot that fails keeps the page and the table toggle', async () => {
    const { ChartFrame, kit } = await load('full')
    await kit.loadRecharts()
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const Boom = () => { throw new Error('sensitive 123,45 €') }
    render(<ChartFrame title="Gráfico" table={table} height={200}>{() => <Boom />}</ChartFrame>)
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toBe('Não foi possível mostrar o gráfico. Para ver os valores, carrega em «Ver como tabela».')
    expect(alert.textContent).not.toContain('123,45')
    expect(screen.getByRole('button', { name: 'Ver como tabela' })).toBeTruthy()
    err.mockRestore()
  })

  it('a failed plot without a table (donut) points at the list of values next to it', async () => {
    const { ChartFrame, kit } = await load('full')
    await kit.loadRecharts()
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const Boom = () => { throw new Error('x') }
    render(<ChartFrame title="Gráfico" table={null} height={200}>{() => <Boom />}</ChartFrame>)
    expect((await screen.findByRole('alert')).textContent).toBe('Não foi possível mostrar o gráfico. Os valores estão na lista ao lado.')
    expect(screen.queryByRole('button', { name: 'Ver como tabela' })).toBeNull()
    err.mockRestore()
  })

  it('says «A carregar o gráfico…» while Recharts loads', async () => {
    // (the plot appearing once Recharts arrives is covered in the browser: e2e/tests/shell.spec.ts)
    const { ChartFrame } = await load('full')
    render(<ChartFrame title="Gráfico" table={null} height={200}>{() => <div>plot</div>}</ChartFrame>)
    expect(screen.getByRole('status').textContent).toBe('A carregar o gráfico…')
  })

  it('legend on the left, then the actions with the table toggle last, in one group', async () => {
    const { ChartFrame } = await load('full')
    render(
      <ChartFrame title="Gráfico" table={table} height={200} legend={<p>legenda</p>} actions={<button type="button">Empilhado</button>}>
        {() => <div>plot</div>}
      </ChartFrame>,
    )
    const legend = screen.getByText('legenda')
    const actions = screen.getByRole('button', { name: 'Empilhado' }).parentElement!
    expect(legend.closest('.chart-frame__legend')).toBeTruthy()
    expect(actions.className).toBe('chart-frame__actions')
    expect([...actions.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Empilhado', 'Ver como tabela'])
    expect(legend.compareDocumentPosition(actions) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})

describe('Donut', () => {
  const slices = (n: number) => Array.from({ length: n }, (_, i) => ({ key: `k${i}`, label: `Categoria ${i + 1}`, value: (n - i) * 10 }))

  it('no table when every slice is drawn (the list next to it has every value)', async () => {
    vi.resetModules()
    const { Donut } = await import('./charts')
    render(<Donut slices={slices(5)} center="despesas" title="Despesas por grupo" />)
    expect(screen.getByRole('list', { name: 'Valores: Despesas por grupo' }).querySelectorAll('li')).toHaveLength(5)
    expect(screen.queryByRole('button', { name: 'Ver como tabela' })).toBeNull()
  })

  it('slices folded into «Outros (n)»: a table with every one of them', async () => {
    vi.resetModules()
    const { Donut } = await import('./charts')
    const user = userEvent.setup()
    render(<Donut slices={slices(10)} center="despesas" title="Despesas por grupo" />)
    const list = screen.getByRole('list', { name: 'Valores: Despesas por grupo' })
    expect(within(list).getByText('Outros (3)')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Ver como tabela' }))
    const t = screen.getByRole('table', { name: 'Despesas por grupo' })
    expect(within(t).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Categoria', 'Valor'])
    expect(within(t).getAllByRole('rowheader').map((h) => h.textContent)).toEqual(slices(10).map((s) => s.label))
  })
})
