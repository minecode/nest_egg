import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api, type Meta, type StatementExcluded, type StatementPeriod, type StatementResult, type StatementTx } from './api'
import { qk } from './queryKeys'
import { StatementImport } from './Statement'

// Invented data only.
const meta = (years: number[]) =>
  ({ today: '2026-03-20', years, tabs: [], people: ['A'], workspace: { settings: {} } }) as unknown as Meta

const tx = (id: number, date: string, description: string, amount: number, extra: Partial<StatementTx> = {}): StatementTx => ({
  id, date, description, amount, balance: null, sign_source: 'coluna', year: Number(date.slice(0, 4)), month: Number(date.slice(5, 7)),
  status: 'em_falta', merchant: description.toLowerCase(), ...extra,
})
const out = (date: string, description: string, amount: number): StatementExcluded => ({ date, description, amount, reason: 'outside_period' })

function result(period: StatementPeriod, transactions: StatementTx[], excluded: StatementExcluded[] = [], range: [string, string] = ['2026-03-01', '2026-03-31']): StatementResult {
  return {
    month_end: [], period: range, warnings: [], counts: { em_falta: transactions.filter((t) => t.status === 'em_falta').length },
    transactions, assigned_period: period, excluded, unmatched_items: [],
    categories: { 2026: [{ section: 'regular', group: null, category: 'Supermercado' }] },
  }
}

const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
function renderImport(onDone = vi.fn(), qc = newClient()) {
  render(
    <QueryClientProvider client={qc}>
      <StatementImport ws="w1" onDone={onDone} />
    </QueryClientProvider>,
  )
  return onDone
}

const pdf = () => new File(['%PDF-1.7 invented'], 'extrato.pdf', { type: 'application/pdf' })
const readButton = () => screen.getByRole('button', { name: /Ler extrato/ })

async function pickMonthly(user: ReturnType<typeof userEvent.setup>, year: string, month: string) {
  await user.click(screen.getByRole('radio', { name: 'Mensal' }))
  await user.selectOptions(await screen.findByRole('combobox', { name: 'Ano do extrato' }), year)
  await user.selectOptions(screen.getByRole('combobox', { name: 'Mês do extrato' }), month)
}
async function pickFile(user: ReturnType<typeof userEvent.setup>) {
  await user.upload(screen.getByLabelText('Extrato do banco (PDF)'), pdf())
}

describe('StatementImport: period chosen before reading (STMT-1)', () => {
  beforeEach(() => {
    vi.spyOn(api, 'meta').mockResolvedValue(meta([2025, 2026]))
    vi.spyOn(api, 'incomeHistory').mockResolvedValue({ today: '2026-03-20', people: [], categories: [], years: [], items: [] })
    vi.spyOn(api, 'reconciliation').mockResolvedValue({ main: 0, rows: [] } as never)
  })
  afterEach(() => { vi.restoreAllMocks() })

  it('starts with nothing chosen and blocks the read until type, year, month and PDF are there', async () => {
    const read = vi.spyOn(api, 'readStatement')
    const user = userEvent.setup()
    renderImport()
    const group = screen.getByRole('group', { name: 'Período do extrato' })
    for (const r of within(group).getAllByRole('radio')) expect((r as HTMLInputElement).checked).toBe(false)
    expect(within(group).getAllByRole('radio').map((r) => r.getAttribute('aria-describedby') && document.getElementById(r.getAttribute('aria-describedby')!.split(' ')[0])?.textContent))
      .toEqual(['Escolhes o mês e o ano.', 'Escolhes só o ano.'])

    expect(readButton().getAttribute('aria-disabled')).toBe('true')
    expect(screen.getByText('Escolhe se o extrato é mensal ou anual para continuar.')).toBeTruthy()
    await user.click(readButton())
    expect(read).not.toHaveBeenCalled()
    expect(screen.getByText('Escolhe se o extrato é mensal ou anual.')).toBeTruthy()
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'Mensal' }))

    await user.click(screen.getByRole('radio', { name: 'Mensal' }))
    expect(screen.getByText('Escolhe o ano do extrato para continuar.')).toBeTruthy()
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Ano do extrato' }), '2026')
    expect(screen.getByText('Escolhe o mês do extrato para continuar.')).toBeTruthy()
    await user.click(readButton())
    expect(read).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(screen.getByRole('combobox', { name: 'Mês do extrato' }))
    expect(screen.getByText('Escolhe o mês do extrato.')).toBeTruthy()

    await user.selectOptions(screen.getByRole('combobox', { name: 'Mês do extrato' }), '3')
    expect(screen.getByText('Escolhe o PDF do extrato para continuar.')).toBeTruthy()
    expect(screen.getByText('Extrato de março de 2026').getAttribute('aria-live')).toBe('polite')
    expect(screen.getByText('Só entram os movimentos com data em março de 2026. Os outros não são registados.')).toBeTruthy()
    await pickFile(user)
    expect(readButton().getAttribute('aria-disabled')).toBe('false')
  })

  it('arrow keys move between the two types', async () => {
    const user = userEvent.setup()
    renderImport()
    await user.click(screen.getByRole('radio', { name: 'Mensal' }))
    await user.keyboard('{ArrowDown}')
    expect((screen.getByRole('radio', { name: 'Anual' }) as HTMLInputElement).checked).toBe(true)
    expect(screen.queryByRole('combobox', { name: 'Mês do extrato' })).toBeNull()
  })

  it('monthly: sends year and month', async () => {
    const read = vi.spyOn(api, 'readStatement').mockResolvedValue(result({ year: 2026, month: 3 }, [tx(1, '2026-03-04', 'Mercado Exemplo', -12.5)]))
    const user = userEvent.setup()
    renderImport()
    await pickMonthly(user, '2026', '3')
    await pickFile(user)
    await user.click(readButton())
    await screen.findByRole('heading', { name: 'Extrato de março de 2026' })
    expect(read).toHaveBeenCalledWith('w1', expect.any(File), { year: 2026, month: 3 }, undefined)
    expect(screen.getByText('1 movimento, de 1 mar a 31 mar 2026.')).toBeTruthy()
  })

  it('yearly: sends the year and no month', async () => {
    const read = vi.spyOn(api, 'readStatement').mockResolvedValue(result({ year: 2025, month: null }, [tx(1, '2025-06-04', 'Mercado Exemplo', -12.5)], [], ['2025-01-02', '2025-12-30']))
    const user = userEvent.setup()
    renderImport()
    await user.click(screen.getByRole('radio', { name: 'Anual' }))
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Ano do extrato' }), '2025')
    expect(screen.getByText('Só entram os movimentos com data em 2025, cada um no mês da sua data. Os outros não são registados.')).toBeTruthy()
    await pickFile(user)
    await user.click(readButton())
    await screen.findByRole('heading', { name: 'Extrato anual de 2025' })
    expect(read).toHaveBeenCalledWith('w1', expect.any(File), { year: 2025, month: null }, undefined)
  })

  it('a chosen year that is no longer offered counts as not chosen (#195)', async () => {
    const read = vi.spyOn(api, 'readStatement')
    const user = userEvent.setup()
    const qc = newClient()
    renderImport(vi.fn(), qc)
    await user.click(screen.getByRole('radio', { name: 'Anual' }))
    const year = await screen.findByRole('combobox', { name: 'Ano do extrato' }) as HTMLSelectElement
    await waitFor(() => expect(within(year).getByRole('option', { name: '2026' })).toBeTruthy())
    await user.selectOptions(year, '2026')
    await pickFile(user)
    act(() => { qc.setQueryData(qk.meta('w1'), (m: Meta) => ({ ...m, years: [2025] })) })
    await waitFor(() => expect(year.value).toBe(''))
    expect(screen.getByText('Escolhe o ano do extrato para continuar.')).toBeTruthy()
    await user.click(readButton())
    expect(read).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(year)
  })

  it('offers the years the app shows and nothing «ainda não preparado» (P0-2: a year still to come is created by the import)', async () => {
    const user = userEvent.setup()
    renderImport()
    await user.click(screen.getByRole('radio', { name: 'Anual' }))
    const year = await screen.findByRole('combobox', { name: 'Ano do extrato' })
    await waitFor(() => expect(within(year).getByRole('option', { name: '2026' })).toBeTruthy())
    const options = within(year).getAllByRole('option').map((o) => o.textContent)
    expect(options.some((o) => o?.includes('ainda não preparado'))).toBe(false)
  })

  it('lists movements outside the period apart, without checkbox, and says why (plural)', async () => {
    vi.spyOn(api, 'readStatement').mockResolvedValue(result({ year: 2026, month: 3 },
      [tx(1, '2026-03-04', 'Mercado Exemplo', -12.5), tx(2, '2026-03-09', 'Farmácia Exemplo', -8)],
      [out('2026-02-27', 'Padaria Exemplo', -3.2), out('2026-04-01', 'Livraria Exemplo', -15)], ['2026-02-27', '2026-04-01']))
    const user = userEvent.setup()
    renderImport()
    await pickMonthly(user, '2026', '3')
    await pickFile(user)
    await user.click(readButton())
    await screen.findByRole('heading', { name: 'Extrato de março de 2026' })
    expect(screen.getByText('4 movimentos no PDF, de 27 fev a 1 abr 2026. 2 são de março de 2026.')).toBeTruthy()
    const notice = screen.getAllByRole('status').find((s) => s.textContent?.includes('não vão ser registados'))!
    expect(notice.textContent).toContain('2 movimentos não vão ser registados porque as datas não são de março de 2026.')

    const details = screen.getByText('Não registados (2)').closest('details')!
    expect(within(details).getByRole('heading', { name: 'Fora de março de 2026 (2)' })).toBeTruthy()
    expect(within(details).queryByRole('heading', { name: /não existe/ })).toBeNull()
    expect(details.open).toBe(false)
    await user.click(within(notice).getByRole('button', { name: 'Ver quais' }))
    expect(details.open).toBe(true)
    expect(document.activeElement?.tagName).toBe('SUMMARY')
    expect(within(details).getByText('Padaria Exemplo')).toBeTruthy()
    expect(within(details).getAllByText('Data fora de março de 2026')).toHaveLength(2)
    expect(within(details).queryAllByRole('checkbox')).toHaveLength(0)
    expect(within(details).getByText('Se pertencem a outro mês, importa este PDF outra vez com esse mês.')).toBeTruthy()
    // the main list only has the two kept movements
    expect(screen.queryByRole('checkbox', { name: /Padaria Exemplo/ })).toBeNull()
  })

  it('singular notice and the toast after adding', async () => {
    vi.spyOn(api, 'readStatement').mockResolvedValue(result({ year: 2026, month: 3 },
      [tx(1, '2026-03-04', 'Mercado Exemplo', -12.5, { suggestion: { category: 'Supermercado', section: 'regular', source: 'memória' } })],
      [out('2026-04-01', 'Livraria Exemplo', -15)], ['2026-03-04', '2026-04-01']))
    vi.spyOn(api, 'applyStatement').mockResolvedValue({ added: [{}], recalculated: 3, backup: 'b' } as never)
    const user = userEvent.setup()
    const onDone = renderImport()
    await pickMonthly(user, '2026', '3')
    await pickFile(user)
    await user.click(readButton())
    await screen.findByText('1 movimento não vai ser registado porque a data não é de março de 2026.', { exact: false })
    expect(screen.getByText('2 movimentos no PDF, de 4 mar a 1 abr 2026. 1 é de março de 2026.')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: /Adicionar 1 despesa/ }))
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(
      '1 despesa do extrato adicionada. 1 movimento não foi registado porque a data não é de março de 2026.'))
  })

  it('no movement in the period: says so instead of the table and offers «Mudar período»', async () => {
    vi.spyOn(api, 'readStatement').mockResolvedValue(result({ year: 2026, month: 5 }, [],
      [out('2026-03-04', 'Mercado Exemplo', -12.5)], ['2026-03-04', '2026-03-04']))
    const user = userEvent.setup()
    renderImport()
    await pickMonthly(user, '2026', '5')
    await pickFile(user)
    await user.click(readButton())
    const notice = await screen.findByText(/Nenhum movimento tem data em maio de 2026\. Confirma se escolheste o mês certo\./)
    expect(within(notice).getByRole('button', { name: 'Mudar período do extrato' })).toBeTruthy()
    // no review table, filters nor add button: only the excluded list (inside its <details>)
    expect(screen.queryByRole('radiogroup', { name: 'Mostrar' })).toBeNull()
    expect(screen.queryByRole('button', { name: /Adicionar/ })).toBeNull()
    expect(document.querySelectorAll('table').length).toBe(1)
    expect(document.querySelector('table')!.closest('details')).toBeTruthy()
    // the button sits in the notice only, not twice
    expect(screen.getAllByRole('button', { name: 'Mudar período do extrato' })).toHaveLength(1)
    expect(screen.getByText('1 movimento no PDF, a 4 mar 2026.')).toBeTruthy()
    expect(screen.getByText('Não registados (1)')).toBeTruthy()
  })

  it('«Mudar período» unlocks the period, warns only after a change in the list, and re-reads with the new one', async () => {
    const read = vi.spyOn(api, 'readStatement')
      .mockResolvedValueOnce(result({ year: 2026, month: 3 }, [tx(1, '2026-03-04', 'Mercado Exemplo', -12.5)]))
      .mockResolvedValueOnce(result({ year: 2026, month: 4 }, [], [out('2026-03-04', 'Mercado Exemplo', -12.5)]))
    const user = userEvent.setup()
    renderImport()
    await pickMonthly(user, '2026', '3')
    await pickFile(user)
    await user.click(readButton())
    await screen.findByRole('heading', { name: 'Extrato de março de 2026' })
    // the period of the list on screen is locked
    expect(screen.getByRole('combobox', { name: 'Mês do extrato' }).matches(':disabled')).toBe(true)
    const warning = 'Ao mudar o período, voltamos a ler o PDF e as escolhas feitas na lista perdem-se.'
    expect(screen.queryByText(warning)).toBeNull()

    // a kept line's month can still be changed
    const lineMonth = screen.getByRole('combobox', { name: 'Mês de Mercado Exemplo' }) as HTMLSelectElement
    expect(lineMonth.value).toBe('3')
    await user.selectOptions(lineMonth, '4')
    expect(lineMonth.value).toBe('4')
    expect(screen.getByText(warning)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Mudar período do extrato' }).getAttribute('aria-describedby'))
      .toBe(screen.getByText(warning).id)

    await user.click(screen.getByRole('button', { name: 'Mudar período do extrato' }))
    expect(screen.queryByRole('heading', { name: 'Extrato de março de 2026' })).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'Mensal' }))
    await user.selectOptions(screen.getByRole('combobox', { name: 'Mês do extrato' }), '4')
    await user.click(readButton())
    await screen.findByRole('heading', { name: 'Extrato de abril de 2026' })
    expect(read).toHaveBeenCalledTimes(2)
    expect(read).toHaveBeenLastCalledWith('w1', expect.any(File), { year: 2026, month: 4 }, undefined)
  })

  it('yearly: the month of a kept line can be changed and is the one written', async () => {
    vi.spyOn(api, 'readStatement').mockResolvedValue(result({ year: 2026, month: null },
      [tx(1, '2026-06-30', 'Mercado Exemplo', -12.5, { suggestion: { category: 'Supermercado', section: 'regular', source: 'memória' } })]))
    const apply = vi.spyOn(api, 'applyStatement').mockResolvedValue({ added: [{}], recalculated: 1, backup: 'b' } as never)
    const user = userEvent.setup()
    renderImport()
    await user.click(screen.getByRole('radio', { name: 'Anual' }))
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Ano do extrato' }), '2026')
    await pickFile(user)
    await user.click(readButton())
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Mês de Mercado Exemplo' }), '7')
    await user.click(screen.getByRole('button', { name: /Adicionar 1 despesa/ }))
    await waitFor(() => expect(apply).toHaveBeenCalled())
    expect(apply.mock.calls[0][1][0]).toMatchObject({ year: 2026, month: 7, category: 'Supermercado', section: 'regular' })
  })

  it('promises only what we control about the PDF', () => {
    renderImport()
    expect(screen.getByText(/O PDF é lido no teu navegador e não é guardado nem enviado para os servidores do Pé-de-meia\./)).toBeTruthy()
  })

  it('locks the period while the PDF is being read, so the summary matches the result', async () => {
    let resolve!: (r: StatementResult) => void
    vi.spyOn(api, 'readStatement').mockReturnValue(new Promise<StatementResult>((r) => { resolve = r }))
    const user = userEvent.setup()
    renderImport()
    await pickMonthly(user, '2026', '3')
    await pickFile(user)
    await user.click(readButton())
    await screen.findByRole('button', { name: 'A ler o extrato…' })
    const month = screen.getByRole('combobox', { name: 'Mês do extrato' })
    expect(month.matches(':disabled')).toBe(true)
    expect(screen.getByRole('radio', { name: 'Anual' }).matches(':disabled')).toBe(true)
    resolve(result({ year: 2026, month: 3 }, [tx(1, '2026-03-04', 'Mercado Exemplo', -12.5)]))
    await screen.findByRole('heading', { name: 'Extrato de março de 2026' })
  })

  it('a read error unlocks the period again', async () => {
    vi.spyOn(api, 'readStatement').mockRejectedValue(new Error('Não foi possível ler este PDF.'))
    const user = userEvent.setup()
    renderImport()
    await pickMonthly(user, '2026', '3')
    await pickFile(user)
    await user.click(readButton())
    await screen.findByText(/Não foi possível ler este PDF\./)
    const month = screen.getByRole('combobox', { name: 'Mês do extrato' })
    expect(month.matches(':disabled')).toBe(false)
    await user.selectOptions(month, '4')
    expect(screen.getByText('Extrato de abril de 2026')).toBeTruthy()
  })

  const invalid = (date_text: string | null, description: string, amount: number): StatementExcluded =>
    ({ date: null, date_text, description, amount, reason: 'invalid_date' })
  async function readMarch(user: ReturnType<typeof userEvent.setup>) {
    await pickMonthly(user, '2026', '3')
    await pickFile(user)
    await user.click(readButton())
  }

  it('invalid dates: own notice, own group with the date as written in the PDF (singular)', async () => {
    vi.spyOn(api, 'readStatement').mockResolvedValue(result({ year: 2026, month: 3 }, [tx(1, '2026-03-04', 'Mercado Exemplo', -12.5)],
      [invalid('29.02', 'Padaria Exemplo', -3.2)], ['2026-03-04', '2026-03-04']))
    const user = userEvent.setup()
    renderImport()
    await readMarch(user)
    const notice = await screen.findByText(/1 movimento não vai ser registado porque 29 de fevereiro não existe em 2026\. Confirma se escolheste o ano certo\./)
    expect(within(notice).getByRole('button', { name: 'Ver quais' })).toBeTruthy()
    const details = screen.getByText('Não registados (1)').closest('details')!
    // the review card's title is an h2, so the groups are h3 (no skipped level)
    expect(within(details).getByRole('heading', { level: 3, name: 'Data que não existe em 2026 (1)' })).toBeTruthy()
    expect(within(details).queryByRole('heading', { level: 4 })).toBeNull()
    expect(within(details).queryByRole('heading', { name: /^Fora de/ })).toBeNull()
    expect(within(details).getByText('29 de fevereiro não existe em 2026')).toBeTruthy()
    expect(within(details).getByText('29.02')).toBeTruthy()
    const hint = within(details).getByText(/Confirma se escolheste o ano certo\. Se for preciso, muda o período e o PDF é lido outra vez\./)
    expect(within(hint).getByRole('button', { name: 'Mudar período do extrato' })).toBeTruthy()
    expect(within(details).queryByText(/Data fora de/)).toBeNull()
  })

  it('invalid dates in plural; a day that exists in no year (or unreadable) gets the generic text', async () => {
    vi.spyOn(api, 'readStatement').mockResolvedValue(result({ year: 2026, month: 3 }, [tx(1, '2026-03-04', 'Mercado Exemplo', -12.5)],
      [invalid('29.02', 'Padaria Exemplo', -3.2), invalid('31.04', 'Livraria Exemplo', -15), invalid('xx', 'Café Exemplo', -1)], ['2026-03-04', '2026-03-04']))
    const user = userEvent.setup()
    renderImport()
    await readMarch(user)
    await screen.findByText(/3 movimentos não vão ser registados porque as datas não existem em 2026\. Confirma se escolheste o ano certo\./)
    const details = screen.getByText('Não registados (3)').closest('details')!
    expect(within(details).getByRole('heading', { level: 3, name: 'Datas que não existem em 2026 (3)' })).toBeTruthy()
    expect(within(details).getByText('29 de fevereiro não existe em 2026')).toBeTruthy()
    expect(within(details).getByText('A data «31.04» do PDF não existe. Confirma-a no extrato do banco.')).toBeTruthy()
    expect(within(details).getByText('A data «xx» do PDF não existe. Confirma-a no extrato do banco.')).toBeTruthy()
    expect(within(details).queryByText(/31 de abril/)).toBeNull()
  })

  it('a month written in words is read; a date with its own year is impossible in the PDF itself', async () => {
    vi.spyOn(api, 'readStatement').mockResolvedValue(result({ year: 2026, month: 3 }, [tx(1, '2026-03-04', 'Mercado Exemplo', -12.5)],
      [invalid('29 fev', 'Padaria Exemplo', -3.2), invalid('29-02-2025', 'Livraria Exemplo', -15), invalid('31 abr 2026', 'Café Exemplo', -1)],
      ['2026-03-04', '2026-03-04']))
    const user = userEvent.setup()
    renderImport()
    await readMarch(user)
    const details = (await screen.findByText('Não registados (3)')).closest('details')!
    expect(within(details).getByText('29 de fevereiro não existe em 2026')).toBeTruthy()
    expect(within(details).getByText('A data «29-02-2025» do PDF não existe. Confirma-a no extrato do banco.')).toBeTruthy()
    expect(within(details).getByText('A data «31 abr 2026» do PDF não existe. Confirma-a no extrato do banco.')).toBeTruthy()
    expect(within(details).queryByText('29 de fevereiro não existe em 2025')).toBeNull()
  })

  it('mixed reasons: one notice, two groups, and the mixed toast after adding', async () => {
    vi.spyOn(api, 'readStatement').mockResolvedValue(result({ year: 2026, month: 3 },
      [tx(1, '2026-03-04', 'Mercado Exemplo', -12.5, { suggestion: { category: 'Supermercado', section: 'regular', source: 'memória' } })],
      [out('2026-04-01', 'Livraria Exemplo', -15), out('2026-04-02', 'Café Exemplo', -1.2), invalid('29.02', 'Padaria Exemplo', -3.2)],
      ['2026-03-04', '2026-04-02']))
    vi.spyOn(api, 'applyStatement').mockResolvedValue({ added: [{}, {}], recalculated: 1, backup: 'b' } as never)
    const user = userEvent.setup()
    const onDone = renderImport()
    await readMarch(user)
    await screen.findByText(/3 movimentos não vão ser registados: 2 com data fora de março de 2026 e 1 com data que não existe em 2026\. Confirma se escolheste o ano certo\./)
    expect(screen.getByText('4 movimentos no PDF, de 4 mar a 2 abr 2026. 1 é de março de 2026.')).toBeTruthy()
    const details = screen.getByText('Não registados (3)').closest('details')!
    expect(within(details).getByRole('heading', { level: 3, name: 'Fora de março de 2026 (2)' })).toBeTruthy()
    expect(within(details).getByRole('heading', { level: 3, name: 'Data que não existe em 2026 (1)' })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: /Adicionar 1 despesa/ }))
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(
      '2 despesas do extrato adicionadas. 3 movimentos não foram registados: 2 com data fora de março de 2026 e 1 com data que não existe em 2026.'))
  })

  it('toast for invalid dates only (plural)', async () => {
    vi.spyOn(api, 'readStatement').mockResolvedValue(result({ year: 2026, month: 3 },
      [tx(1, '2026-03-04', 'Mercado Exemplo', -12.5, { suggestion: { category: 'Supermercado', section: 'regular', source: 'memória' } })],
      [invalid('29.02', 'Padaria Exemplo', -3.2), invalid('30.02', 'Café Exemplo', -1)], ['2026-03-04', '2026-03-04']))
    vi.spyOn(api, 'applyStatement').mockResolvedValue({ added: [{}], recalculated: 1, backup: 'b' } as never)
    const user = userEvent.setup()
    const onDone = renderImport()
    await readMarch(user)
    await user.click(await screen.findByRole('button', { name: /Adicionar 1 despesa/ }))
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(
      '1 despesa do extrato adicionada. 2 movimentos não foram registados porque as datas não existem em 2026.'))
  })

  it('toast for one invalid date names the day, without advice', async () => {
    vi.spyOn(api, 'readStatement').mockResolvedValue(result({ year: 2026, month: 3 },
      [tx(1, '2026-03-04', 'Mercado Exemplo', -12.5, { suggestion: { category: 'Supermercado', section: 'regular', source: 'memória' } })],
      [invalid('29.02', 'Padaria Exemplo', -3.2)], ['2026-03-04', '2026-03-04']))
    vi.spyOn(api, 'applyStatement').mockResolvedValue({ added: [{}], recalculated: 1, backup: 'b' } as never)
    const user = userEvent.setup()
    const onDone = renderImport()
    await readMarch(user)
    await user.click(await screen.findByRole('button', { name: /Adicionar 1 despesa/ }))
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(
      '1 despesa do extrato adicionada. 1 movimento não foi registado porque 29 de fevereiro não existe em 2026.'))
  })

  it('every date invalid: period [null, null] gives a subtitle without a date range', async () => {
    vi.spyOn(api, 'readStatement').mockResolvedValue({
      ...result({ year: 2026, month: 3 }, [], [invalid('29.02', 'Padaria Exemplo', -3.2), invalid('30.02', 'Café Exemplo', -1)]),
      period: [null, null],
    })
    const user = userEvent.setup()
    renderImport()
    await readMarch(user)
    expect(await screen.findByText('2 movimentos no PDF.')).toBeTruthy()
    expect(screen.getByText(/Nenhum movimento tem data em março de 2026\./)).toBeTruthy()
  })

  function yearly(transactions: StatementTx[]) {
    vi.spyOn(api, 'readStatement').mockResolvedValue(result({ year: 2026, month: null }, transactions, [], ['2026-01-02', '2026-12-30']))
  }
  async function readYear(user: ReturnType<typeof userEvent.setup>) {
    await user.click(screen.getByRole('radio', { name: 'Anual' }))
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Ano do extrato' }), '2026')
    await pickFile(user)
    await user.click(readButton())
  }
  const sug = { suggestion: { category: 'Supermercado', section: 'regular' as const, source: 'memória' } }

  it('yearly, maybe previous year (plural): notice with the months, tag per line, lines stay ticked and are not excluded', async () => {
    yearly([
      tx(1, '2026-11-28', 'Mercado Exemplo', -12.5, { ...sug, maybe_previous_year: true }),
      tx(2, '2026-12-03', 'Farmácia Exemplo', -8, { ...sug, maybe_previous_year: true }),
      tx(3, '2026-01-05', 'Café Exemplo', -1.5, sug),
    ])
    const user = userEvent.setup()
    renderImport()
    await readYear(user)
    const notice = await screen.findByText('Este extrato parece começar em 2025: há movimentos de novembro e dezembro antes dos de janeiro. Ficam em novembro e dezembro de 2026; confirma-os antes de os registar.')
    expect(notice.getAttribute('role')).toBe('status')
    expect(screen.getAllByText('Pode ser de 2025')).toHaveLength(2)
    expect((screen.getByRole('checkbox', { name: 'Adicionar Mercado Exemplo' }) as HTMLInputElement).checked).toBe(true)
    expect(screen.queryByText(/Não registados/)).toBeNull()
    expect(screen.getByRole('button', { name: /Adicionar 3 despesa/ })).toBeTruthy()
  })

  it('yearly, maybe previous year (singular)', async () => {
    yearly([tx(1, '2026-12-03', 'Farmácia Exemplo', -8, { ...sug, maybe_previous_year: true }), tx(2, '2026-01-05', 'Café Exemplo', -1.5, sug)])
    const user = userEvent.setup()
    renderImport()
    await readYear(user)
    expect(await screen.findByText('Este extrato parece começar em 2025: há 1 movimento de dezembro antes dos de janeiro. Fica em dezembro de 2026; confirma-o antes de o registar.')).toBeTruthy()
    expect(screen.getAllByText('Pode ser de 2025')).toHaveLength(1)
  })
})
