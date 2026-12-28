import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api, fmt, MONTH_SHORT, type AccountEntry, type Accounts, type Meta, type StatementExcluded, type StatementPeriod, type StatementResult, type StatementTx } from './api'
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

const ACCOUNTS = { accounts: [{ name: 'Poupança', active: true }, { name: 'XTB', active: true }, { name: 'Antiga', active: false }] } as Accounts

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
    vi.spyOn(api, 'accounts').mockResolvedValue(ACCOUNTS)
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
    expect(read).toHaveBeenCalledWith('w1', expect.any(File), { year: 2026, month: 3 }, undefined, undefined)  // no password; the main account's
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
    expect(read).toHaveBeenCalledWith('w1', expect.any(File), { year: 2025, month: null }, undefined, undefined)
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
    vi.spyOn(api, 'applyStatement').mockResolvedValue({ added: [{}], income_added: 0, moves_added: 0, salaries_updated: 0, recalculated: 3, backup: 'b' } as never)
    const user = userEvent.setup()
    const onDone = renderImport()
    await pickMonthly(user, '2026', '3')
    await pickFile(user)
    await user.click(readButton())
    await screen.findByText('1 movimento não vai ser registado porque a data não é de março de 2026.', { exact: false })
    expect(screen.getByText('2 movimentos no PDF, de 4 mar a 1 abr 2026. 1 é de março de 2026.')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: /Adicionar 1 movimento/ }))
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(
      '1 despesa do extrato adicionada. 1 movimento não foi registado porque a data não é de março de 2026.'))
  })

  it('no movement in the period: says so instead of the table and offers «Mudar conta ou período»', async () => {
    vi.spyOn(api, 'readStatement').mockResolvedValue(result({ year: 2026, month: 5 }, [],
      [out('2026-03-04', 'Mercado Exemplo', -12.5)], ['2026-03-04', '2026-03-04']))
    const user = userEvent.setup()
    renderImport()
    await pickMonthly(user, '2026', '5')
    await pickFile(user)
    await user.click(readButton())
    const notice = await screen.findByText(/Nenhum movimento tem data em maio de 2026\. Confirma se escolheste o mês certo\./)
    expect(within(notice).getByRole('button', { name: 'Mudar conta ou período do extrato' })).toBeTruthy()
    // no review table, filters nor add button: only the excluded list (inside its <details>)
    expect(screen.queryByRole('radiogroup', { name: 'Mostrar' })).toBeNull()
    expect(screen.queryByRole('button', { name: /Adicionar/ })).toBeNull()
    expect(document.querySelectorAll('table').length).toBe(1)
    expect(document.querySelector('table')!.closest('details')).toBeTruthy()
    // the button sits in the notice only, not twice
    expect(screen.getAllByRole('button', { name: 'Mudar conta ou período do extrato' })).toHaveLength(1)
    expect(screen.getByText('1 movimento no PDF, a 4 mar 2026.')).toBeTruthy()
    expect(screen.getByText('Não registados (1)')).toBeTruthy()
  })

  it('«Mudar conta ou período» unlocks the period, warns only after a change in the list, and re-reads with the new one', async () => {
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
    const warning = 'Ao mudar a conta ou o período, voltamos a ler o PDF e as escolhas feitas na lista perdem-se.'
    expect(screen.queryByText(warning)).toBeNull()

    // a kept line's month can still be changed
    const lineMonth = screen.getByRole('combobox', { name: 'Mês de Mercado Exemplo' }) as HTMLSelectElement
    expect(lineMonth.value).toBe('3')
    await user.selectOptions(lineMonth, '4')
    expect(lineMonth.value).toBe('4')
    expect(screen.getByText(warning)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Mudar conta ou período do extrato' }).getAttribute('aria-describedby'))
      .toBe(screen.getByText(warning).id)

    await user.click(screen.getByRole('button', { name: 'Mudar conta ou período do extrato' }))
    expect(screen.queryByRole('heading', { name: 'Extrato de março de 2026' })).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'Mensal' }))
    await user.selectOptions(screen.getByRole('combobox', { name: 'Mês do extrato' }), '4')
    await user.click(readButton())
    await screen.findByRole('heading', { name: 'Extrato de abril de 2026' })
    expect(read).toHaveBeenCalledTimes(2)
    expect(read).toHaveBeenLastCalledWith('w1', expect.any(File), { year: 2026, month: 4 }, undefined, undefined)
  })

  it('yearly: the month of a kept line can be changed and is the one written', async () => {
    vi.spyOn(api, 'readStatement').mockResolvedValue(result({ year: 2026, month: null },
      [tx(1, '2026-06-30', 'Mercado Exemplo', -12.5, { suggestion: { category: 'Supermercado', section: 'regular', source: 'memória' } })]))
    const apply = vi.spyOn(api, 'applyStatement').mockResolvedValue({ added: [{}], income_added: 0, moves_added: 0, salaries_updated: 0, recalculated: 1, backup: 'b' } as never)
    const user = userEvent.setup()
    renderImport()
    await user.click(screen.getByRole('radio', { name: 'Anual' }))
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Ano do extrato' }), '2026')
    await pickFile(user)
    await user.click(readButton())
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Mês de Mercado Exemplo' }), '7')
    await user.click(screen.getByRole('button', { name: /Adicionar 1 movimento/ }))
    await waitFor(() => expect(apply).toHaveBeenCalled())
    expect(apply.mock.calls[0][1].items![0]).toMatchObject({ year: 2026, month: 7, category: 'Supermercado', section: 'regular' })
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
    expect(within(hint).getByRole('button', { name: 'Mudar conta ou período do extrato' })).toBeTruthy()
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
    vi.spyOn(api, 'applyStatement').mockResolvedValue({ added: [{}, {}], income_added: 0, moves_added: 0, salaries_updated: 0, recalculated: 1, backup: 'b' } as never)
    const user = userEvent.setup()
    const onDone = renderImport()
    await readMarch(user)
    await screen.findByText(/3 movimentos não vão ser registados: 2 com data fora de março de 2026 e 1 com data que não existe em 2026\. Confirma se escolheste o ano certo\./)
    expect(screen.getByText('4 movimentos no PDF, de 4 mar a 2 abr 2026. 1 é de março de 2026.')).toBeTruthy()
    const details = screen.getByText('Não registados (3)').closest('details')!
    expect(within(details).getByRole('heading', { level: 3, name: 'Fora de março de 2026 (2)' })).toBeTruthy()
    expect(within(details).getByRole('heading', { level: 3, name: 'Data que não existe em 2026 (1)' })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: /Adicionar 1 movimento/ }))
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(
      '2 despesas do extrato adicionadas. 3 movimentos não foram registados: 2 com data fora de março de 2026 e 1 com data que não existe em 2026.'))
  })

  it('toast for invalid dates only (plural)', async () => {
    vi.spyOn(api, 'readStatement').mockResolvedValue(result({ year: 2026, month: 3 },
      [tx(1, '2026-03-04', 'Mercado Exemplo', -12.5, { suggestion: { category: 'Supermercado', section: 'regular', source: 'memória' } })],
      [invalid('29.02', 'Padaria Exemplo', -3.2), invalid('30.02', 'Café Exemplo', -1)], ['2026-03-04', '2026-03-04']))
    vi.spyOn(api, 'applyStatement').mockResolvedValue({ added: [{}], income_added: 0, moves_added: 0, salaries_updated: 0, recalculated: 1, backup: 'b' } as never)
    const user = userEvent.setup()
    const onDone = renderImport()
    await readMarch(user)
    await user.click(await screen.findByRole('button', { name: /Adicionar 1 movimento/ }))
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(
      '1 despesa do extrato adicionada. 2 movimentos não foram registados porque as datas não existem em 2026.'))
  })

  it('toast for one invalid date names the day, without advice', async () => {
    vi.spyOn(api, 'readStatement').mockResolvedValue(result({ year: 2026, month: 3 },
      [tx(1, '2026-03-04', 'Mercado Exemplo', -12.5, { suggestion: { category: 'Supermercado', section: 'regular', source: 'memória' } })],
      [invalid('29.02', 'Padaria Exemplo', -3.2)], ['2026-03-04', '2026-03-04']))
    vi.spyOn(api, 'applyStatement').mockResolvedValue({ added: [{}], income_added: 0, moves_added: 0, salaries_updated: 0, recalculated: 1, backup: 'b' } as never)
    const user = userEvent.setup()
    const onDone = renderImport()
    await readMarch(user)
    await user.click(await screen.findByRole('button', { name: /Adicionar 1 movimento/ }))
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
    expect(screen.getByRole('button', { name: /Adicionar 3 movimentos/ })).toBeTruthy()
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

describe('the review of a statement in one list (#327)', () => {
  const match = (extra: object) => ({ year: 2026, month: 3, amount: 12.5, ...extra })
  const LONG = 'Compra Exemplo 05.03.2026 10:15 LOJA COM UM NOME MESMO MUITO COMPRIDO Numéro de carte: 500000******0000 e mais texto do banco'
  const rows = [
    tx(0, '2026-03-02', 'Mercado Exemplo', -20, { suggestion: { category: 'Supermercado', section: 'regular', source: 'palavra-chave' } }),
    tx(1, '2026-03-03', LONG, -7),
    tx(2, '2026-03-04', 'Farmácia Exemplo', -12.5, { status: 'registada', confidence: 'alta', match: match({ section: 'regular', category: 'Saúde', index: 2, note: 'farmácia', date: '2026-03-04' }) }),
    tx(3, '2026-03-05', 'Loja Partida', -50, { status: 'dividida', matches: [
      { year: 2026, month: 3, section: 'regular', category: 'Supermercado', index: 0, amount: 20 }, { year: 2026, month: 3, section: 'regular', category: 'Saúde', index: 0, amount: 30 }] }),
    tx(4, '2026-03-06', 'Restaurante Exemplo', -30, { status: 'valor_diferente', diff: -0.5, match: match({ section: 'regular', category: 'Saúde', index: 1, amount: 29.5 }) }),
    tx(5, '2026-03-07', 'Ana Exemplo', 40, { status: 'receita', note_suggestion: 'Transf. de Ana', merchant: 'ana exemplo' }),
    tx(6, '2026-03-25', 'Empresa Exemplo', 1500, { status: 'receita_registada', confidence: 'alta', match: match({ kind: 'vencimento', who: 'Ana', amount: 1500 }) }),
  ]
  const sample = (transactions = rows): StatementResult => ({
    ...result({ year: 2026, month: 3 }, transactions),
    unmatched_items: [{ year: 2026, month: 3, section: 'regular', category: 'Viagens', index: 0, amount: 99 }],
    categories: { 2026: [
      { section: 'regular', group: null, category: 'Supermercado' }, { section: 'regular', group: null, category: 'Saúde' },
      { section: 'temporaria', group: null, category: 'Sem categoria' }] },
  })
  async function review(res = sample()) {
    const read = vi.spyOn(api, 'readStatement').mockResolvedValue(res)
    const user = userEvent.setup()
    const onDone = renderImport()
    await pickMonthly(user, '2026', '3')
    await pickFile(user)
    await user.click(readButton())
    await screen.findAllByRole('heading', { name: /^(Débitos|Créditos)$/ })
    return { user, onDone, read }
  }
  const box = (name: string | RegExp) => screen.getByRole<HTMLInputElement>('checkbox', { name })

  beforeEach(() => {
    vi.spyOn(api, 'meta').mockResolvedValue(meta([2025, 2026]))
    vi.spyOn(api, 'incomeHistory').mockResolvedValue({ today: '2026-03-20', people: [], categories: ['Transferências'], years: [], items: [] })
    vi.spyOn(api, 'reconciliation').mockResolvedValue({ main: 0, rows: [] } as never)
    vi.spyOn(api, 'accounts').mockResolvedValue(ACCOUNTS)
  })
  afterEach(() => { vi.restoreAllMocks() })

  it('no views to switch: every movement is under «Débitos» or «Créditos», the recorded ones locked', async () => {
    await review()
    expect(screen.queryByRole('radiogroup', { name: 'Mostrar' })).toBeNull()
    const debits = screen.getByRole('table', { name: 'Débitos' }), credits = screen.getByRole('table', { name: 'Créditos' })
    expect(within(debits).getAllByRole('row')).toHaveLength(1 + 5)
    expect(within(credits).getAllByRole('row')).toHaveLength(1 + 2)
    expect(screen.getByText('3 por registar · 4 já registados')).toBeTruthy()
    // locked: no checkbox and no fields; what «Diferenças» said is on the row
    const locked = within(debits).getByText('Farmácia Exemplo').closest('tr')!
    expect(within(locked).queryAllByRole('checkbox')).toHaveLength(0)
    expect(within(locked).queryAllByRole('combobox')).toHaveLength(0)
    expect(locked.textContent).toContain('Já registado')
    expect(within(debits).getByText('Loja Partida').closest('tr')!.textContent).toContain(`Supermercado ${fmt.eur(20)} + Saúde ${fmt.eur(30)}`)
    expect(within(debits).getByText('Restaurante Exemplo').closest('tr')!.textContent).toContain(`Está registado com ${fmt.eur(29.5)}.`)
    // what is not one expense or income is edited in its own page
    expect(screen.getByRole('link', { name: 'Editar em Receitas: Empresa Exemplo' }).getAttribute('href')).toBe('#receitas/vencimentos')
    expect(screen.getByText('Registadas, mas não aparecem neste extrato (1)')).toBeTruthy()
  })

  it('a long description is there in full, and the field to save it holds its first 60 characters', async () => {
    await review()
    expect(screen.getByText(LONG).className).toBe('stmt-desc')
    const field = screen.getByRole<HTMLTextAreaElement>('textbox', { name: `Descrição a guardar de ${LONG}` })
    expect(field.tagName).toBe('TEXTAREA')
    expect(field.value).toBe(LONG.slice(0, 60))
  })

  it('«Selecionar todos» for the list and for each group; part of them is neither on nor off', async () => {
    const { user } = await review()
    const all = box('Selecionar todos os movimentos (3)'), debits = box('Selecionar todos os débitos (2)'), credits = box('Selecionar todos os créditos (1)')
    expect([all.checked, all.indeterminate, debits.indeterminate, credits.checked]).toEqual([false, true, true, false])
    await user.click(all)
    expect([all.checked, all.indeterminate, debits.checked, credits.checked]).toEqual([true, false, true, true])
    expect(screen.getByRole('button', { name: 'Adicionar 3 movimentos' })).toBeTruthy()
    expect(screen.getByText('2 despesas e 1 receita · 2 sem categoria')).toBeTruthy()
    await user.click(debits)
    expect(box('Adicionar Mercado Exemplo').checked).toBe(false)
    expect([all.indeterminate, credits.checked]).toEqual([true, true])
    await user.click(credits)
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Adicionar movimentos' }).disabled).toBe(true)
  })

  it('adds expenses and incomes together, with no category needed, and says what is left to categorise', async () => {
    const apply = vi.spyOn(api, 'applyStatement').mockResolvedValue({ added: [{}, {}], income_added: 1, moves_added: 0, salaries_updated: 0, updated: 0, skipped: 0, recalculated: 1, backup: 'b' } as never)
    const { user, onDone } = await review()
    await user.click(box('Selecionar todos os movimentos (3)'))
    await user.click(screen.getByRole('button', { name: 'Adicionar 3 movimentos' }))
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(
      '2 despesas e 1 receita do extrato adicionadas. 2 ficaram sem categoria: estão em «Por completar» de 2026.'))
    expect(apply).toHaveBeenCalledTimes(1)  // one call, one save, one Desfazer
    const body = apply.mock.calls[0][1]
    expect(body.items).toEqual([
      expect.objectContaining({ description: 'Mercado Exemplo', category: 'Supermercado', section: 'regular' }),
      expect.objectContaining({ description: LONG, category: null })])
    expect(body.income!.add).toEqual([expect.objectContaining({ amount: 40, note: 'Transf. de Ana', category: undefined, merchant: 'ana exemplo' })])
  })

  it('«Sem categoria» is one option, not also an extraordinary category; choosing a category selects the movement', async () => {
    const { user } = await review()
    const select = screen.getByRole<HTMLSelectElement>('combobox', { name: `Categoria de ${LONG}` })
    expect(within(select).getAllByRole('option', { name: 'Sem categoria' })).toHaveLength(1)
    expect(box(`Adicionar ${LONG}`).checked).toBe(false)
    await user.selectOptions(select, 'regular|Saúde')
    expect(box(`Adicionar ${LONG}`).checked).toBe(true)
    await user.selectOptions(select, '')
    expect(box(`Adicionar ${LONG}`).checked).toBe(true)  // still selected: it can go without one
  })

  it('«Editar» unlocks a recorded movement; saving keeps the list and the choices not saved yet', async () => {
    const edit = vi.spyOn(api, 'editExpenseItem').mockResolvedValue({ recalculated: 1, backup: 'b' } as never)
    const { user, onDone, read } = await review()
    await user.click(box(`Adicionar ${LONG}`))
    let answer!: (r: StatementResult) => void
    read.mockReturnValue(new Promise<StatementResult>((r) => { answer = r }))

    await user.click(screen.getByRole('button', { name: 'Editar Farmácia Exemplo' }))
    const cat = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Categoria de Farmácia Exemplo' })
    expect(document.activeElement).toBe(cat)
    expect(cat.value).toBe('regular|Saúde')
    expect(within(cat).queryByRole('option', { name: 'Sem categoria' })).toBeNull()
    await user.selectOptions(cat, 'regular|Supermercado')
    await user.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(edit).toHaveBeenCalledWith('w1', { year: 2026, month: 3, section: 'regular', category: 'Saúde', index: 2, expected: 12.5,
      note: 'farmácia', to_category: 'Supermercado', to_section: 'regular' }))
    await waitFor(() => expect(read).toHaveBeenCalledTimes(2))
    // the PDF is being read again: the list is still there, and nothing can be added twice meanwhile
    expect(screen.getByRole('table', { name: 'Débitos' })).toBeTruthy()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Adicionar 2 movimentos' }).disabled).toBe(true)
    await act(async () => { answer(sample()) })
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Adicionar 2 movimentos' }).disabled).toBe(false))
    expect(box(`Adicionar ${LONG}`).checked).toBe(true)
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Editar Farmácia Exemplo' }))
    expect(onDone).toHaveBeenCalledWith('Movimento atualizado.')
  })

  it('an expense waiting in «Sem categoria» is categorised with «Editar»', async () => {
    const edit = vi.spyOn(api, 'editExpenseItem').mockResolvedValue({ recalculated: 1, backup: 'b' } as never)
    const { user } = await review(sample([tx(0, '2026-03-02', 'Loja Nova', -9, { status: 'registada', confidence: 'alta',
      match: match({ section: 'temporaria', category: 'Sem categoria', index: 0, amount: 9, note: 'Loja Nova', date: '2026-03-02' }) })]))
    await user.click(screen.getByRole('button', { name: 'Editar Loja Nova' }))
    const cat = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Categoria de Loja Nova' })
    expect(cat.value).toBe('')
    await user.selectOptions(cat, 'regular|Saúde')
    await user.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(edit).toHaveBeenCalledWith('w1', expect.objectContaining({ section: 'temporaria', category: 'Sem categoria', to_category: 'Saúde', to_section: 'regular' })))
  })

  it('fills in the descriptions missing from recorded movements in one go, the probable matches left out', async () => {
    const apply = vi.spyOn(api, 'applyStatement').mockResolvedValue({ added: [], income_added: 0, moves_added: 0, salaries_updated: 0, updated: 2, skipped: 0 } as never)
    const noted = (id: number, extra: Partial<StatementTx>) => tx(id, '2026-03-04', `Movimento ${id}`, -5, { status: 'registada', note_suggestion: `nota ${id}`, confidence: 'alta',
      match: match({ section: 'regular', category: 'Saúde', index: id, amount: 5 }), ...extra })
    const { user, onDone } = await review(sample([noted(0, {}), noted(1, { confidence: 'baixa' }),
      noted(2, { amount: 5, status: 'receita_registada', income_suggestion: 'Transferências', match: match({ kind: 'outras receitas', index: 2, amount: 5 }) })]))
    expect(screen.getByText(/2 movimentos já registados não têm descrição\./)).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Completar com a descrição do extrato' }))
    await waitFor(() => expect(onDone).toHaveBeenCalledWith('2 movimentos completados com a descrição do extrato.'))
    expect(apply.mock.calls[0][1].notes).toEqual([expect.objectContaining({ category: 'Saúde', index: 0, note: 'nota 0', date: '2026-03-04' })])
    // the category the engine guesses is not on screen, so it is neither saved nor learned
    expect(apply.mock.calls[0][1].income!.notes).toEqual([{ year: 2026, month: 3, index: 2, expected: 5, note: 'nota 2', date: '2026-03-04' }])
  })

  it('a recorded income with only its category missing is not «to complete»: «Editar» opens on the suggested one', async () => {
    const edit = vi.spyOn(api, 'editOtherIncome').mockResolvedValue({ recalculated: 1, backup: 'b' } as never)
    const { user } = await review(sample([tx(0, '2026-03-04', 'Bruno Exemplo', 5, { status: 'receita_registada', confidence: 'alta', note_suggestion: 'Transf. de Bruno',
      income_suggestion: 'Transferências', match: match({ kind: 'outras receitas', index: 2, amount: 5, description: 'Transf. de Bruno', date: '2026-03-04' }) })]))
    expect(screen.queryByRole('button', { name: /^Completar/ })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Editar Bruno Exemplo' }))
    expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Categoria de Bruno Exemplo' }).value).toBe('Transferências')
    await user.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(edit).toHaveBeenCalledWith('w1', { year: 2026, month: 3, index: 2, expected: 5, note: 'Transf. de Bruno', category: 'Transferências' }))
  })

  describe('«Editar» on a recorded income that is something else (#348)', () => {
    const recorded = { ...sample([tx(0, '2026-03-04', 'Bruno Exemplo', 5, { status: 'receita_registada', confidence: 'alta',
      match: match({ kind: 'outras receitas', index: 2, amount: 5, description: 'Transf. de Bruno', category: 'Vendas' }) })]),
      accounts: ['Poupança'], people: { 2026: ['Ana', 'Bruno'] }, salaries: [{ year: 2026, month: 2, person_index: 1, amount: 1200, extras: 0, received: true }] } as StatementResult
    const edit = async () => {
      const convert = vi.spyOn(api, 'convertOtherIncome').mockResolvedValue({ recalculated: 1, backup: 'b' } as never)
      const { user, onDone, read } = await review(recorded)
      await user.click(screen.getByRole('button', { name: 'Editar Bruno Exemplo' }))
      return { user, onDone, read, convert, kind: screen.getByRole<HTMLSelectElement>('combobox', { name: 'Categoria, conta ou vencimento de Bruno Exemplo' }) }
    }

    it('money of another account, with the day of the statement when it had none', async () => {
      const { user, onDone, convert, kind } = await edit()
      expect(kind.value).toBe('Vendas')
      await user.selectOptions(kind, 'Poupança')
      expect(screen.getByText('De «Poupança» para a conta principal. Não conta como receita.')).toBeTruthy()
      await user.click(screen.getByRole('button', { name: 'Guardar' }))
      await waitFor(() => expect(onDone).toHaveBeenCalledWith('A receita passou a ser um movimento com «Poupança».'))
      expect(convert).toHaveBeenCalledWith('w1', { year: 2026, month: 3, index: 2, expected: 5, note: 'Transf. de Bruno', date: '2026-03-04', account: 'Poupança' })
    })

    it('a salary of the month chosen, said before it is saved', async () => {
      const { user, onDone, convert, kind } = await edit()
      await user.selectOptions(kind, 'Vencimento de Bruno')
      expect(screen.queryByRole('textbox', { name: /^Descrição a guardar de Bruno/ })).toBeNull()
      await user.selectOptions(screen.getByRole('combobox', { name: 'Mês de Bruno Exemplo' }), 'fev')
      expect(screen.getByText(/^O vencimento de Bruno em fev 2026 passa de 1\s200,00\s€ para 5,00\s€\.$/)).toBeTruthy()
      await user.click(screen.getByRole('button', { name: 'Guardar' }))
      await waitFor(() => expect(onDone).toHaveBeenCalledWith('A receita passou a ser o vencimento de Bruno em fev 2026.'))
      expect(convert).toHaveBeenCalledWith('w1', { year: 2026, month: 3, index: 2, expected: 5, to_year: 2026, to_month: 2, person_index: 1, date: '2026-03-04' })
    })

    it('the focus goes to «Editar em Receitas», which a salary has in place of «Editar»', async () => {
      const { user, read, kind } = await edit()
      read.mockResolvedValue({ ...recorded, transactions: [{ ...recorded.transactions[0], match: match({ kind: 'vencimento', who: 'Bruno', amount: 5 }) }] })
      await user.selectOptions(kind, 'Vencimento de Bruno')
      await user.click(screen.getByRole('button', { name: 'Guardar' }))
      const link = await screen.findByRole('link', { name: 'Editar em Receitas: Bruno Exemplo' })
      await waitFor(() => expect(document.activeElement).toBe(link))
    })
  })

  describe('across the turn of the year', () => {
    const cats = (...extra: string[]) => ['Supermercado', 'Saúde'].map((category) => ({ section: 'regular' as const, group: null, category }))
      .concat(extra.map((category) => ({ section: 'temporaria' as never, group: null, category })))
    const turn = (t: StatementTx): StatementResult => ({ ...result({ year: t.year, month: t.month }, [t]), categories: { 2026: cats('Obras'), 2027: cats() } })
    const months = (name: string) => within(screen.getByRole('combobox', { name })).getAllByRole('option').map((o) => o.textContent)

    it('1 Jan recorded in December: «Editar» shows its month and category, and moves it to January of the right year', async () => {
      const edit = vi.spyOn(api, 'editExpenseItem').mockResolvedValue({ recalculated: 1, backup: 'b' } as never)
      const { user } = await review(turn({ ...tx(0, '2027-01-01', 'Loja Exemplo', -9, { status: 'registada', confidence: 'media',
        match: { year: 2026, month: 12, section: 'temporaria', category: 'Obras', index: 0, amount: 9, note: 'loja', date: '2027-01-01' } }), year: 2027, month: 1 }))
      await user.click(screen.getByRole('button', { name: 'Editar Loja Exemplo' }))
      const month = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Mês de Loja Exemplo' }), cat = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Categoria de Loja Exemplo' })
      expect(month.selectedOptions[0].textContent).toBe('dez 2026')
      expect(cat.value).toBe('temporaria|Obras')
      await user.selectOptions(month, 'jan')
      // «Obras» is of 2026 only: another category has to be chosen before saving
      expect(cat.value).toBe('')
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Guardar' }).disabled).toBe(true)
      await user.selectOptions(cat, 'regular|Saúde')
      await user.click(screen.getByRole('button', { name: 'Guardar' }))
      await waitFor(() => expect(edit).toHaveBeenCalledWith('w1', { year: 2026, month: 12, section: 'temporaria', category: 'Obras', index: 0, expected: 9, note: 'loja',
        to_year: 2027, to_month: 1, to_category: 'Saúde', to_section: 'regular' }))
    })

    it('31 Dec can be added to January of the next year, and nowhere else outside its year', async () => {
      const apply = vi.spyOn(api, 'applyStatement').mockResolvedValue({ added: [{}], income_added: 0, moves_added: 0, salaries_updated: 0, updated: 0, skipped: 0 } as never)
      const { user } = await review(turn(tx(0, '2026-12-31', 'Loja Exemplo', -9)))
      expect(months('Mês de Loja Exemplo')).toEqual([...MONTH_SHORT, 'jan 2027'])
      await user.selectOptions(screen.getByRole('combobox', { name: 'Mês de Loja Exemplo' }), 'jan 2027')
      await user.click(box('Adicionar Loja Exemplo'))
      await user.click(screen.getByRole('button', { name: 'Adicionar 1 movimento' }))
      await waitFor(() => expect(apply.mock.calls[0][1].items).toEqual([expect.objectContaining({ year: 2027, month: 1, date: '2026-12-31', category: null })]))
    })
  })

  it('a movement recorded in a far month is not offered again: not selected, not in «Selecionar todos», and the row says so', async () => {
    vi.spyOn(api, 'applyStatement').mockResolvedValue({ added: [{}], income_added: 0, moves_added: 0, salaries_updated: 0, updated: 0, skipped: 0 } as never)
    const { user, read } = await review()
    await user.selectOptions(screen.getByRole('combobox', { name: 'Mês de Mercado Exemplo' }), 'jul')
    await user.click(screen.getByRole('button', { name: 'Adicionar 1 movimento' }))
    await waitFor(() => expect(read).toHaveBeenCalledTimes(2))
    await screen.findByText('Registado há pouco em jul 2026. Seleciona-o só se o quiseres registar outra vez.')
    expect(box('Adicionar Mercado Exemplo').checked).toBe(false)
    await user.click(box('Selecionar todos os movimentos (2)'))
    expect(box('Adicionar Mercado Exemplo').checked).toBe(false)
    expect(screen.getByText('2 por registar · 5 já registados')).toBeTruthy()
  })

  it('«Mudar conta ou período» while a save is running: the statement read next stays, the old one is not read again', async () => {
    let saved!: () => void
    vi.spyOn(api, 'applyStatement').mockReturnValue(new Promise((r) => { saved = () => r({ added: [{}], income_added: 0, moves_added: 0, salaries_updated: 0, updated: 0, skipped: 0 } as never) }))
    const { user, read } = await review()
    await user.click(screen.getByRole('button', { name: 'Adicionar 1 movimento' }))
    await user.click(screen.getByRole('button', { name: 'Mudar conta ou período do extrato' }))
    read.mockResolvedValue({ ...sample(), assigned_period: { year: 2026, month: 4 } })
    await user.selectOptions(screen.getByRole('combobox', { name: 'Mês do extrato' }), '4')
    await user.click(readButton())
    await screen.findByRole('heading', { name: 'Extrato de abril de 2026' })
    await act(async () => { saved() })
    expect(read.mock.calls.map((c) => c[2].month)).toEqual([3, 4])
    expect(screen.getByRole('heading', { name: 'Extrato de abril de 2026' })).toBeTruthy()
  })

  it('the reason for a category goes away with it; what cannot be recorded is not counted as recorded', async () => {
    const { user } = await review(sample([rows[0], tx(1, '2026-03-02', 'Sem valor', 0), tx(2, '2031-03-02', 'Ano por vir', -3, { status: 'sem_separador' })]))
    expect(screen.getByText('Categoria sugerida pelo nome')).toBeTruthy()
    await user.selectOptions(screen.getByRole('combobox', { name: 'Categoria de Mercado Exemplo' }), 'regular|Saúde')
    expect(screen.queryByText('Categoria sugerida pelo nome')).toBeNull()
    expect(screen.getByText('1 por registar')).toBeTruthy()
  })

  it('an answer that arrives after «Mudar conta ou período» does not bring the old list back; a failed new comparison shows no list', async () => {
    vi.spyOn(api, 'applyStatement').mockResolvedValue({ added: [{}], income_added: 0, moves_added: 0, salaries_updated: 0, updated: 0, skipped: 0 } as never)
    const { user, read } = await review()
    let answer!: (r: StatementResult) => void
    read.mockReturnValueOnce(new Promise<StatementResult>((r) => { answer = r }))
    await user.click(screen.getByRole('button', { name: 'Adicionar 1 movimento' }))
    await waitFor(() => expect(read).toHaveBeenCalledTimes(2))
    await user.click(screen.getByRole('button', { name: 'Mudar conta ou período do extrato' }))
    await act(async () => { answer(sample()) })
    expect(screen.queryByRole('table', { name: 'Débitos' })).toBeNull()

    await user.click(readButton())
    await screen.findByRole('table', { name: 'Débitos' })
    read.mockRejectedValueOnce(new Error('Não foi possível ler este PDF.'))
    await user.click(screen.getByRole('button', { name: 'Adicionar 1 movimento' }))
    await screen.findByText(/Não foi possível ler este PDF\./)
    expect(screen.queryByRole('table', { name: 'Débitos' })).toBeNull()  // it would offer again what was just added
  })

  describe('movements between accounts and salaries (#335)', () => {
    const DONE = { added: [], income_added: 0, updated: 0, skipped: 0, moves_added: 0, salaries_updated: 0 }
    const withDest = (transactions: StatementTx[], extra: Partial<StatementResult> = {}): StatementResult => ({
      ...sample(transactions), accounts: ['Poupança', 'XTB'], people: { 2026: ['Ana', 'Rui'] },
      salaries: [{ year: 2026, month: 3, person_index: 0, amount: 1400, extras: 0, received: false }, { year: 2026, month: 3, person_index: 1, amount: 900, extras: 100, received: true }],
      ...extra,
    })
    const debit = tx(0, '2026-03-02', 'Transferência Exemplo', -200, { hint: 'Parece uma transferência.' })
    const credit = tx(1, '2026-03-05', 'Resgate Exemplo', 80, { status: 'receita', note_suggestion: 'resgate' })
    const pay = tx(2, '2026-03-25', 'Ordenado Exemplo', 1500, { status: 'receita', note_suggestion: 'ordenado' })
    const select = (name: string) => screen.getByRole<HTMLSelectElement>('combobox', { name })
    const rowOf = (text: string) => screen.getByText(text).closest('tr')!

    it('a debit can go to an account and a credit can come from one, saved with the rest and not as an expense or an income', async () => {
      const apply = vi.spyOn(api, 'applyStatement').mockResolvedValue({ ...DONE, added: [{}], moves_added: 2 } as never)
      const { user, onDone } = await review(withDest([debit, credit, tx(3, '2026-03-09', 'Mercado Exemplo', -5)]))
      expect(screen.getByText('Parece uma transferência.')).toBeTruthy()
      const from = select('Categoria ou conta de Transferência Exemplo'), to = select('Categoria, conta ou vencimento de Resgate Exemplo')
      expect(within(from).getByRole('group', { name: 'Passou para a conta' })).toBeTruthy()
      expect(within(from).queryByRole('group', { name: 'Vencimentos' })).toBeNull()  // money out is nobody's salary
      expect(within(to).getAllByRole('group').map((g) => (g as HTMLOptGroupElement).label)).toEqual(['Veio da conta', 'Vencimentos', 'Categorias de receitas'])
      await user.selectOptions(from, 'Poupança')
      await user.selectOptions(to, 'XTB')
      expect(box('Adicionar Transferência Exemplo').checked).toBe(true)  // choosing selects it
      expect(screen.queryByText('Parece uma transferência.')).toBeNull()  // answered
      expect(screen.getByText('Da conta principal para «Poupança». Não conta como despesa.')).toBeTruthy()
      expect(screen.getByText('De «XTB» para a conta principal. Não conta como receita.')).toBeTruthy()
      await user.click(box('Adicionar Mercado Exemplo'))
      expect(screen.getByText(/1 despesa e 2 movimentos entre contas · 1 sem categoria/)).toBeTruthy()
      await user.click(screen.getByRole('button', { name: 'Adicionar 3 movimentos' }))
      await waitFor(() => expect(onDone).toHaveBeenCalledWith(
        '1 despesa e 2 movimentos entre contas do extrato adicionados. 1 ficou sem categoria: está em «Por completar» de 2026.'))
      const body = apply.mock.calls[0][1]
      expect(body.moves).toEqual([
        { date: '2026-03-02', description: 'Transferência Exemplo', amount: -200, year: 2026, month: 3, account: 'Poupança', note: 'Transferência Exemplo' },
        { date: '2026-03-05', description: 'Resgate Exemplo', amount: 80, year: 2026, month: 3, account: 'XTB', note: 'resgate' }])
      expect([body.items!.length, body.income!.add, body.salaries]).toEqual([1, [], []])
    })

    it('going back to a category takes the account away', async () => {
      const apply = vi.spyOn(api, 'applyStatement').mockResolvedValue({ ...DONE, added: [{}] } as never)
      const { user } = await review(withDest([debit]))
      const from = select('Categoria ou conta de Transferência Exemplo')
      await user.selectOptions(from, 'Poupança')
      await user.selectOptions(from, 'regular|Saúde')
      expect(screen.queryByText(/Não conta como despesa/)).toBeNull()
      await user.click(screen.getByRole('button', { name: 'Adicionar 1 movimento' }))
      await waitFor(() => expect(apply).toHaveBeenCalled())
      expect(apply.mock.calls[0][1].items).toEqual([expect.objectContaining({ category: 'Saúde' })])
      expect(apply.mock.calls[0][1].moves).toEqual([])
    })

    it('a detected salary comes chosen and selected: saving marks it as received, with the amount of the statement', async () => {
      const apply = vi.spyOn(api, 'applyStatement').mockResolvedValue({ ...DONE, salaries_updated: 1 } as never)
      const { user, onDone } = await review(withDest([{ ...pay, salary_suggestion: { year: 2026, month: 3, person_index: 0, sure: true } }]))
      expect(box('Adicionar Ordenado Exemplo').checked).toBe(true)
      expect(select('Categoria, conta ou vencimento de Ordenado Exemplo').selectedOptions[0].textContent).toBe('Vencimento de Ana')
      expect(screen.getByText('Vencimento detetado no extrato')).toBeTruthy()
      expect(rowOf('Ordenado Exemplo').textContent).toContain(`O vencimento de Ana em mar 2026 passa de ${fmt.eur(1400)} para ${fmt.eur(1500)} e fica como recebido.`)
      expect(screen.queryByRole('textbox', { name: 'Descrição a guardar de Ordenado Exemplo' })).toBeNull()  // a salary has none
      expect(screen.getByRole('status').textContent).toBe('1 vencimento')
      await user.click(screen.getByRole('button', { name: 'Adicionar 1 movimento' }))
      await waitFor(() => expect(onDone).toHaveBeenCalledWith('1 vencimento ficou como recebido.'))
      expect(apply.mock.calls[0][1]).toEqual({ items: [], income: { add: [] }, moves: [], salaries: [{ year: 2026, month: 3, person_index: 0, amount: 1500 }] })
    })

    it('a salary that can be of the month before is filled in but not selected, and says why until the user chooses', async () => {
      const { user } = await review(withDest([{ ...pay, hint: 'Confirma se é o deste mês.', salary_suggestion: { year: 2026, month: 3, person_index: 0, sure: false } }]))
      expect(box('Adicionar Ordenado Exemplo').checked).toBe(false)
      expect(select('Categoria, conta ou vencimento de Ordenado Exemplo').selectedOptions[0].textContent).toBe('Vencimento de Ana')
      expect(screen.getByText('Confirma se é o deste mês.')).toBeTruthy()
      await user.selectOptions(select('Mês de Ordenado Exemplo'), 'fev')
      expect(screen.queryByText('Confirma se é o deste mês.')).toBeNull()
    })

    it('«Não é este movimento» opens a probable match, also after the next reading, and never a certain one', async () => {
      vi.spyOn(api, 'applyStatement').mockResolvedValue({ ...DONE, added: [{}] } as never)
      const split = { ...rows[3], id: 5, description: 'Transferência Partida' }
      const res = withDest([rows[0], rows[2], rows[4], split])
      const { user, read } = await review(res)
      expect(screen.queryByRole('button', { name: 'Não é este movimento: Farmácia Exemplo' })).toBeNull()
      expect(screen.getByRole('button', { name: 'Não é este movimento: Restaurante Exemplo' })).toBeTruthy()
      await user.click(screen.getByRole('button', { name: 'Não é este movimento: Transferência Partida' }))
      const to = () => select('Categoria ou conta de Transferência Partida')
      expect(document.activeElement).toBe(to())
      expect(box('Adicionar Transferência Partida').checked).toBe(false)
      await user.click(screen.getByRole('button', { name: 'Adicionar 1 movimento' }))  // another one
      await waitFor(() => expect(read).toHaveBeenCalledTimes(2))
      await waitFor(() => expect(to()).toBeTruthy())
      await user.selectOptions(to(), 'Poupança')
      await user.click(screen.getByRole('button', { name: 'Adicionar 1 movimento' }))
      await waitFor(() => expect(read).toHaveBeenCalledTimes(3))
      // recorded now: what the engine says about it counts again
      await waitFor(() => expect(screen.queryByRole('combobox', { name: 'Categoria ou conta de Transferência Partida' })).toBeNull())
    })

    it('says what changes in the salary: only received, already received, with other payslip values, none yet', async () => {
      const { user } = await review(withDest([{ ...pay, amount: 1400 }]))
      const to = select('Categoria, conta ou vencimento de Ordenado Exemplo')
      await user.selectOptions(to, 'Vencimento de Ana')
      expect(screen.getByText('O vencimento de Ana em mar 2026 fica como recebido.')).toBeTruthy()
      expect(screen.queryByText('Vencimento detetado no extrato')).toBeNull()  // the user chose it
      await user.selectOptions(to, 'Vencimento de Rui')
      expect(rowOf('Ordenado Exemplo').textContent).toContain(`O vencimento de Rui em mar 2026 passa de ${fmt.eur(900)} para ${fmt.eur(1400)}. Inclui ${fmt.eur(100)} de outros valores do recibo, que não mudam.`)
      await user.selectOptions(select('Mês de Ordenado Exemplo'), 'fev')
      expect(rowOf('Ordenado Exemplo').textContent).toContain(`O vencimento de Rui em fev 2026 fica com ${fmt.eur(1400)} e como recebido.`)
    })

    it('two movements cannot be the same salary', async () => {
      const { user } = await review(withDest([pay, { ...pay, id: 3, description: 'Segundo Exemplo' }]))
      await user.selectOptions(select('Categoria, conta ou vencimento de Ordenado Exemplo'), 'Vencimento de Ana')
      await user.selectOptions(select('Categoria, conta ou vencimento de Segundo Exemplo'), 'Vencimento de Ana')
      const add = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Adicionar 2 movimentos' })
      expect(screen.getAllByText('Escolheste outro movimento para este vencimento. Deixa só um.')).toHaveLength(2)
      expect(screen.getByText('Há mais do que um movimento para o mesmo vencimento. Deixa só um.')).toBeTruthy()
      expect(add().disabled).toBe(true)
      await user.selectOptions(select('Categoria, conta ou vencimento de Segundo Exemplo'), 'Vencimento de Rui')
      expect(add().disabled).toBe(false)
    })

    it('a person that is not in the year of the month chosen is not kept', async () => {
      const t = tx(0, '2026-12-30', 'Ordenado Exemplo', 1500, { status: 'receita' })
      const res = withDest([t], { people: { 2026: ['Ana', 'Rui'], 2027: ['Rui'] } })
      const { user } = await review({ ...res, categories: { ...res.categories, 2027: [] } })
      const to = select('Categoria, conta ou vencimento de Ordenado Exemplo')
      await user.selectOptions(to, 'Vencimento de Rui')
      await user.selectOptions(select('Mês de Ordenado Exemplo'), 'jan 2027')
      expect(to.selectedOptions[0].textContent).toBe('Vencimento de Rui')
      await user.selectOptions(select('Mês de Ordenado Exemplo'), 'dez')
      await user.selectOptions(to, 'Vencimento de Ana')
      await user.selectOptions(select('Mês de Ordenado Exemplo'), 'jan 2027')
      expect(to.value).toBe('')
    })

    it('a movement already in Contas is locked, shows the two accounts, and «Editar» changes it here', async () => {
      const entry = { type: 'movimento' as const, year: 2026, month: 3, amount: 200, source: { kind: 'main' as const, name: null }, target: { kind: 'account' as const, name: 'Poupança' },
        note: '02/03 poupança do mês', income: null, row: 7, editable: true, fixed_note: false }
      const known = { ...debit, hint: undefined, status: 'registada' as const, confidence: 'alta' as const, match: match({ kind: 'conta', amount: 200, note: entry.note, entry }) }
      const update = vi.spyOn(api, 'updateMovement').mockResolvedValue({ recalculated: 1 } as never)
      const { user, onDone } = await review(withDest([known]))
      expect(rowOf('Transferência Exemplo').textContent).toContain('Conta principal →para Poupança · mar 2026')
      expect(screen.getByText('poupança do mês')).toBeTruthy()
      await user.click(screen.getByRole('button', { name: 'Editar Transferência Exemplo' }))
      const account = select('Conta de Transferência Exemplo')
      expect(document.activeElement).toBe(account)
      await user.selectOptions(account, 'XTB')
      await user.click(screen.getByRole('button', { name: 'Guardar' }))
      const { row, editable: _e, fixed_note: _f, ...shown } = entry
      await waitFor(() => expect(update).toHaveBeenCalledWith('w1', row, { ...shown, target: { kind: 'account', name: 'XTB' }, expected: shown }))
      expect(onDone).toHaveBeenCalledWith('Movimento atualizado.')
    })

    it('one recorded by hand gets the day of the statement when it is saved; one the app cannot change opens Contas', async () => {
      const entry = { type: 'movimento' as const, year: 2026, month: 3, amount: 80, source: { kind: 'account' as const, name: 'XTB' }, target: { kind: 'main' as const, name: null },
        note: null, income: null, row: 9, editable: true, fixed_note: false }
      const known = (id: number, description: string, more: object) => ({ ...credit, id, description, status: 'registada' as const, confidence: 'baixa' as const,
        match: match({ kind: 'conta', amount: 80, note: null, entry: { ...entry, ...more } }) })
      const update = vi.spyOn(api, 'updateMovement').mockResolvedValue({ recalculated: 1 } as never)
      const { user } = await review(withDest([known(1, 'Feito à mão', {}), known(2, 'Antigo', { editable: false }), known(3, 'Automático', { fixed_note: true })]))
      for (const name of ['Antigo', 'Automático']) {
        expect(screen.queryByRole('button', { name: `Editar ${name}` })).toBeNull()
        expect(screen.getByRole('link', { name: `Editar em Contas: ${name}` }).getAttribute('href')).toBe('#contas')
      }
      await user.click(screen.getByRole('button', { name: 'Editar Feito à mão' }))
      await user.type(screen.getByRole('textbox', { name: 'Descrição a guardar de Feito à mão' }), 'Venda')
      await user.click(screen.getByRole('button', { name: 'Guardar' }))
      await waitFor(() => expect(update).toHaveBeenCalledWith('w1', 9, expect.objectContaining({ note: '05/03 Venda', source: entry.source, target: entry.target })))
    })

    it('with no accounts nor people the list has only categories, as before', async () => {
      await review(withDest([debit, credit], { accounts: [], people: {} }))
      expect(within(select('Categoria de Transferência Exemplo')).getAllByRole('group').map((g) => (g as HTMLOptGroupElement).label)).toEqual(['Regulares', 'Extraordinárias'])
      expect(within(select('Categoria de Resgate Exemplo')).queryAllByRole('group')).toHaveLength(0)
    })
  })

  describe('the statement of another account (#344)', () => {
    const DONE = { added: [], income_added: 0, updated: 0, skipped: 0, moves_added: 0, rendimentos_added: 0, salaries_updated: 0 }
    const ofAccount = (transactions: StatementTx[], extra: Partial<StatementResult> = {}): StatementResult => ({
      ...sample(transactions), account: 'Poupança', accounts: ['XTB'], people: {}, salaries: [], unmatched_items: [], ...extra,
    })
    const debit = (id: number, description: string, amount: number) => tx(id, '2026-03-02', description, -amount)
    const credit = (id: number, description: string, amount: number, extra = {}) => tx(id, '2026-03-05', description, amount, { status: 'receita', note_suggestion: description, ...extra })
    const select = (name: string) => screen.getByRole<HTMLSelectElement>('combobox', { name })
    const groups = (el: HTMLElement) => within(el).queryAllByRole('group').map((g) => (g as HTMLOptGroupElement).label)
    const options = (el: HTMLElement) => within(el).getAllByRole('option').map((o) => o.textContent)

    it('the form asks which account it is of: the main one unless another is chosen, and never one that is not active', async () => {
      const read = vi.spyOn(api, 'readStatement').mockResolvedValue(ofAccount([credit(0, 'Juros Exemplo', 2)]))
      const user = userEvent.setup()
      renderImport()
      const account = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Conta do extrato' })
      await waitFor(() => expect(options(account)).toEqual(['Conta principal', 'Poupança', 'XTB']))
      expect(account.selectedOptions[0].textContent).toBe('Conta principal')
      await user.selectOptions(account, 'Poupança')
      await pickMonthly(user, '2026', '3')
      expect(screen.getByText('Extrato de março de 2026 · Poupança')).toBeTruthy()
      await pickFile(user)
      await user.click(readButton())
      expect(await screen.findByRole('heading', { name: 'Extrato de março de 2026 · Poupança' })).toBeTruthy()
      expect(read).toHaveBeenCalledWith('w1', expect.any(File), { year: 2026, month: 3 }, undefined, 'Poupança')
      expect(account.matches(':disabled')).toBe(true)  // the list on screen is of that account
      await user.click(screen.getByRole('button', { name: 'Mudar conta ou período do extrato' }))
      expect(account.matches(':disabled')).toBe(false)
    })

    it('money from outside is the default; the other choices are the accounts, an income of the account, or a category for a debit', async () => {
      await review(ofAccount([debit(0, 'Loja Exemplo', 5), credit(1, 'Depósito Exemplo', 80)]))
      const to = select('Destino ou categoria de Loja Exemplo'), from = select('Origem de Depósito Exemplo')
      for (const s of [to, from]) expect(s.selectedOptions[0].textContent).toBe('Fora das contas')
      expect(groups(to)).toEqual(['Passou para a conta', 'Regulares', 'Extraordinárias'])
      expect(options(to)).toEqual(['Fora das contas', 'Conta principal', 'XTB', 'Supermercado', 'Saúde'])
      expect(groups(from)).toEqual(['Veio da conta'])  // never a salary nor an income of the main account
      expect(options(from)).toEqual(['Fora das contas', 'Rendimento', 'Conta principal', 'XTB'])
      expect(screen.getByText(/Muda só o saldo de «Poupança», e não conta como receita nem como despesa\./)).toBeTruthy()
      expect(box('Adicionar Loja Exemplo').checked).toBe(false)
    })

    it('each choice says what it does and is saved as what it is, in one save', async () => {
      const apply = vi.spyOn(api, 'applyStatement').mockResolvedValue({ ...DONE, added: [{}], moves_added: 4, rendimentos_added: 1 } as never)
      const { user, onDone } = await review(ofAccount([debit(0, 'Loja Exemplo', 5), debit(1, 'Ordem Exemplo', 50), debit(2, 'Levantamento Exemplo', 20),
        credit(3, 'Juros Exemplo', 2, { hint: 'Parece um rendimento.' }), credit(4, 'Transferência Exemplo', 300), credit(5, 'Depósito Exemplo', 80)]))
      await user.selectOptions(select('Destino ou categoria de Loja Exemplo'), 'Supermercado')
      await user.selectOptions(select('Destino ou categoria de Ordem Exemplo'), 'XTB')
      await user.selectOptions(select('Origem de Juros Exemplo'), 'Rendimento')
      await user.selectOptions(select('Origem de Transferência Exemplo'), 'Conta principal')
      expect(screen.queryByText('Parece um rendimento.')).toBeNull()
      for (const text of ['Despesa paga por «Poupança». O saldo da conta principal não muda.', 'De «Poupança» para «XTB». Não conta como despesa.',
        'Rendimento de «Poupança». Não conta como receita.', 'Da conta principal para «Poupança». Não conta como receita.']) expect(screen.getByText(text)).toBeTruthy()
      await user.click(box('Selecionar todos os movimentos (6)'))
      expect(screen.getByRole('status').textContent).toBe('1 despesa, 4 movimentos e 1 rendimento')
      await user.click(screen.getByRole('button', { name: 'Adicionar 6 movimentos' }))
      await waitFor(() => expect(onDone).toHaveBeenCalledWith('1 despesa, 4 movimentos e 1 rendimento do extrato de «Poupança» adicionados.'))
      const line = (date: string, description: string, amount: number) => ({ date, description, amount, year: 2026, month: 3, note: description })
      expect(apply).toHaveBeenCalledTimes(1)
      expect(apply.mock.calls[0][1]).toEqual({
        account: 'Poupança', income: { add: [] }, salaries: [],
        items: [{ ...line('2026-03-02', 'Loja Exemplo', -5), section: 'regular', category: 'Supermercado' }],
        moves: [{ ...line('2026-03-02', 'Ordem Exemplo', -50), account: 'XTB' }, { ...line('2026-03-02', 'Levantamento Exemplo', -20), kind: 'outside' },
          { ...line('2026-03-05', 'Transferência Exemplo', 300), kind: 'main' }, { ...line('2026-03-05', 'Depósito Exemplo', 80), kind: 'outside' },
          { ...line('2026-03-05', 'Juros Exemplo', 2), kind: 'rendimento' }],
      })
    })

    const entry = (more: Partial<AccountEntry>): AccountEntry => ({ type: 'movimento', year: 2026, month: 3, amount: 80, source: { kind: 'outside', name: null },
      target: { kind: 'account', name: 'Poupança' }, note: '05/03 Exemplo', income: null, row: 9, editable: true, fixed_note: false, ...more })
    const known = (t: StatementTx, e: AccountEntry, more: object = {}): StatementTx => ({ ...t, status: 'registada', confidence: 'alta',
      match: { year: 2026, month: 3, amount: e.amount, kind: 'conta', note: e.note, entry: e, ...more } })

    it('what is already there says what it is; an expense the account paid is edited in Despesas', async () => {
      const paid = entry({ amount: 5, source: { kind: 'account', name: 'Poupança' }, target: { kind: 'main', name: null }, note: '02/03 Loja' })
      await review(ofAccount([known(debit(0, 'Loja Exemplo', 5), paid, { category: 'Supermercado' }), known(credit(1, 'Depósito Exemplo', 80), entry({})),
        known(credit(2, 'Juros Exemplo', 2), entry({ type: 'rendimento', amount: 2, source: null }))]))
      const row = (text: string) => screen.getByText(text).closest('tr')!.textContent
      expect(row('Loja Exemplo')).toContain('Supermercado · Poupança →para Conta principal · mar 2026')
      expect(row('Depósito Exemplo')).toContain('Fora das contas →para Poupança · mar 2026')
      expect(row('Juros Exemplo')).toContain('Rendimento · mar 2026')
      expect(screen.queryByRole('button', { name: 'Editar Loja Exemplo' })).toBeNull()
      expect(screen.getByRole('link', { name: 'Editar em Despesas: Loja Exemplo' }).getAttribute('href')).toBe('#despesas/tabela')
    })

    it.each([
      ['Rendimento', { type: 'rendimento', amount: 80, source: null }], ['Conta principal', { source: { kind: 'main', name: null } }],
      ['XTB', { source: { kind: 'account', name: 'XTB' } }],
    ])('«Editar» changes where the money of a credit came from: %s', async (label, now) => {
      const update = vi.spyOn(api, 'updateMovement').mockResolvedValue({ recalculated: 1 } as never)
      const { user } = await review(ofAccount([known(credit(1, 'Depósito Exemplo', 80), entry({}))]))
      await user.click(screen.getByRole('button', { name: 'Editar Depósito Exemplo' }))
      const from = select('Origem de Depósito Exemplo')
      expect(from.selectedOptions[0].textContent).toBe('Fora das contas')
      await user.selectOptions(from, label)
      await user.click(screen.getByRole('button', { name: 'Guardar' }))
      const { row, editable: _e, fixed_note: _f, ...shown } = entry({})
      await waitFor(() => expect(update).toHaveBeenCalledWith('w1', row, { ...shown, ...now, expected: shown }))
    })

    it('«Editar» keeps the sign of a loss, and drops the income a movement was only when the account changes', async () => {
      const update = vi.spyOn(api, 'updateMovement').mockResolvedValue({ recalculated: 1 } as never)
      const loss = entry({ type: 'rendimento', amount: -5, source: null, note: '02/03 Taxa', row: 3 })
      const sold = entry({ amount: 50, source: { kind: 'account', name: 'Poupança' }, target: { kind: 'main', name: null }, note: '02/03 Venda', income: 'Receitas 26 · Venda', row: 4 })
      const { user } = await review(ofAccount([known(debit(0, 'Taxa Exemplo', 5), loss), known(debit(1, 'Venda Exemplo', 50), sold)]))
      const save = async (name: string, to?: string) => {
        await user.click(screen.getByRole('button', { name: `Editar ${name}` }))
        if (to) await user.selectOptions(select(`Destino de ${name}`), to)
        await user.click(screen.getByRole('button', { name: 'Guardar' }))
        await waitFor(() => expect(screen.queryByRole('button', { name: 'Guardar' })).toBeNull())
        return update.mock.lastCall![2]
      }
      expect(await save('Taxa Exemplo')).toMatchObject({ type: 'rendimento', amount: -5, source: null, target: loss.target })
      expect(await save('Taxa Exemplo', 'Fora das contas')).toMatchObject({ type: 'movimento', amount: 5, source: loss.target, target: { kind: 'outside' } })
      expect(await save('Venda Exemplo')).toMatchObject({ income: 'Receitas 26 · Venda', target: { kind: 'main' } })
      expect(await save('Venda Exemplo', 'XTB')).toMatchObject({ income: null, target: { kind: 'account', name: 'XTB' } })
    })

    it('«Editar» on a transfer the other bank dated another day keeps the day of its entry', async () => {
      const update = vi.spyOn(api, 'updateMovement').mockResolvedValue({ recalculated: 1 } as never)
      const near = entry({ source: { kind: 'main', name: null }, note: '03/03 Poupança do mês' })
      const { user } = await review(ofAccount([{ ...known(credit(1, 'Entrada Exemplo', 80), near), confidence: 'baixa' }]))
      expect(screen.getByText('03/03 Poupança do mês')).toBeTruthy()  // the day is another one: shown
      await user.click(screen.getByRole('button', { name: 'Editar Entrada Exemplo' }))
      expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Descrição a guardar de Entrada Exemplo' }).value).toBe('Poupança do mês')
      await user.click(screen.getByRole('button', { name: 'Guardar' }))
      await waitFor(() => expect(update.mock.lastCall![2]).toMatchObject({ note: '03/03 Poupança do mês' }))
    })

    it('money already recorded in the other account as from outside is never selected with the others, and is joined in one click', async () => {
      const update = vi.spyOn(api, 'updateMovement').mockResolvedValue({ recalculated: 1 } as never)
      const other = entry({ target: { kind: 'account', name: 'XTB' }, note: '01/03 Entrada', row: 12 })
      const text = 'Já há um movimento igual em «XTB», de 01/03, que veio de fora das contas.'
      const { user, onDone } = await review(ofAccount([{ ...debit(0, 'Ordem Exemplo', 80), hint: 'Parece uma transferência.', already: { text, entry: other } }, debit(1, 'Loja Exemplo', 5)]))
      expect(screen.queryByText('Parece uma transferência.')).toBeNull()
      await user.click(box('Selecionar todos os movimentos (1)'))
      expect(box('Adicionar Ordem Exemplo').checked).toBe(false)
      await user.selectOptions(select('Destino ou categoria de Ordem Exemplo'), 'XTB')
      expect(screen.getByText(text)).toBeTruthy()  // still true when an account is chosen
      await user.click(screen.getByRole('button', { name: 'É o mesmo movimento: Ordem Exemplo' }))
      const { row, editable: _e, fixed_note: _f, ...shown } = other
      await waitFor(() => expect(update).toHaveBeenCalledWith('w1', row, { ...shown, source: { kind: 'account', name: 'Poupança' }, expected: shown }))
      expect(onDone).toHaveBeenCalledWith('Movimento atualizado.')
    })

    it('in the main account\'s statement too, where a suggested category does not select it; with nothing to join there is only the text', async () => {
      const update = vi.spyOn(api, 'updateMovement').mockResolvedValue({ recalculated: 1 } as never)
      const suggestion = { category: 'Saúde', section: 'regular' as const, source: 'regra aprendida' }
      const { user } = await review({ ...sample([{ ...debit(0, 'Ordem Exemplo', 80), suggestion, already: { text: 'Já há um igual.', entry: entry({}) } },
        { ...debit(1, 'Outra Ordem', 80), suggestion, already: { text: 'Já há outro igual.' } }]), accounts: ['Poupança'] })
      for (const name of ['Ordem Exemplo', 'Outra Ordem']) expect(box(`Adicionar ${name}`).checked).toBe(false)
      expect(screen.queryByRole('checkbox', { name: /^Selecionar todos/ })).toBeNull()
      expect(screen.getAllByRole('button', { name: /^É o mesmo movimento/ })).toHaveLength(1)
      await user.click(screen.getByRole('button', { name: 'É o mesmo movimento: Ordem Exemplo' }))
      await waitFor(() => expect(update.mock.lastCall![2]).toMatchObject({ source: { kind: 'main', name: null }, target: { kind: 'account', name: 'Poupança' } }))
    })

    it('a match by the day and the amount alone can be refused', async () => {
      const { user } = await review(ofAccount([{ ...known(credit(1, 'Entrada Exemplo', 80), entry({})), loose: true }]))
      expect(screen.queryByText(/Correspondência provável/)).toBeNull()
      await user.click(screen.getByRole('button', { name: 'Não é este movimento: Entrada Exemplo' }))
      expect(select('Origem de Entrada Exemplo').value).toBe('')
    })

    it('the month-end balance is compared with that account and saved as its own', async () => {
      vi.spyOn(api, 'reconciliation').mockResolvedValue({ today: '2026-03-20', accounts: ['Conta principal', 'Poupança'], main: 'Conta principal',
        rows: { 'Conta principal': [{ year: 2026, month: 3, sheet: 9000 }], Poupança: [{ year: 2026, month: 3, sheet: 500 }] } } as never)
      const set = vi.spyOn(api, 'setRealBalances').mockResolvedValue({ recalculated: 1 } as never)
      const { user, onDone } = await review(ofAccount([credit(0, 'Juros Exemplo', 2)], { month_end: [{ year: 2026, month: 3, date: '2026-03-31', balance: 502 }] }))
      const card = screen.getByRole('heading', { name: 'Saldo final por mês segundo o extrato' }).closest('section')!
      await waitFor(() => expect(card.textContent).toContain(fmt.eur(500)))
      expect(card.textContent).toContain('com o de «Poupança» na app')
      expect(card.textContent).not.toContain(fmt.eur(9000))
      await user.click(within(card).getByRole('button', { name: 'Gravar como saldo do banco' }))
      await waitFor(() => expect(set).toHaveBeenCalledWith('w1', [expect.objectContaining({ account: 'Poupança', real: 502 })]))
      expect(onDone).toHaveBeenCalledWith('Saldo final de 1 mês guardado como saldo real de «Poupança»')
    })
  })
})
