import { describe, expect, it } from 'vitest'
import type { IncomeHistory, OtherIncomeItem, Payslip, Summary } from './api'
import {
  averageText, futureReceived, incomeFoot, monthlyAverage, otherByCategory, otherRowGroups, otherRows, peopleYear,
  pendingFoot, pendingSlips, personToComplete, slipName, UNCAT, yearIncome,
} from './incomeData'
import { paginate } from './paging'

/** the formatter's thin and non-breaking spaces as plain ones */
const plain = (s: string) => s.replace(/\s/g, ' ')

// invented data only: two people, a salary of 1000 € (Ana) and 800 € (Bruno) a month, 50 € of other income
const PEOPLE = ['Ana', 'Bruno']

/** A year's summary as the engine gives it, for «today» = `today`: the months up to today count what is received,
 *  the later ones the forecast; `unpaid` lists the [person, month] not marked as received. */
function summary(year: number, today: string, unpaid: [string, number][] = []): Summary {
  const [ty, tm] = today.split('-').map(Number)
  const months = Array.from({ length: 12 }, (_, i) => {
    const month = i + 1
    const future = year > ty || (year === ty && month > tm)
    const expected = { Ana: 1000, Bruno: 800 } as Record<string, number>
    const got = Object.fromEntries(PEOPLE.map((p) => [p, !future && unpaid.some(([q, m]) => q === p && m === month) ? 0 : expected[p]]))
    const received = got.Ana + got.Bruno + 50
    return {
      month, label: `m${month}`, is_future: future, income_by_person: got, income_by_person_expected: expected, other_income: 50,
      income: received, income_expected: 1850, income_forecast: future ? received : 0, pending: 1850 - received,
    }
  })
  const sum = (k: 'income' | 'income_expected' | 'income_forecast' | 'pending') => months.reduce((a, m) => a + m[k], 0)
  return {
    year, people: PEOPLE, today, months,
    totals: {
      income: sum('income'), income_expected: sum('income_expected'), income_forecast: sum('income_forecast'), pending: sum('pending'),
      income_by_person: Object.fromEntries(PEOPLE.map((p) => [p, months.reduce((a, m) => a + m.income_by_person[p], 0)])),
      other_income: 600,
      gross_by_person: { Ana: 15000, Bruno: 12000 }, irs_withheld_by_person: { Ana: 2000, Bruno: 1300 }, social_security_by_person: { Ana: 1650, Bruno: 1320 },
    },
  } as unknown as Summary
}

describe('Receitas › Resumo numbers (#223)', () => {
  it('31 Dec: the whole year is received or still to receive; nothing is forecast', () => {
    const s = summary(2026, '2026-12-31', [['Bruno', 12]])
    const y = yearIncome(s)
    expect(y).toEqual({ year: 2026, total: 22200, received: 21400, pending: 800, forecast: 0 })
    expect(plain(incomeFoot(y))).toBe('21 400,00 € recebido · 800,00 € por receber')
    expect(pendingFoot(pendingSlips(s), 2026)).toBe('Vencimento de dezembro · Bruno')
  })

  it('1 Jan: the new year is January (received or not) and eleven months of forecast', () => {
    const s = summary(2027, '2027-01-01', [['Ana', 1]])
    const y = yearIncome(s)
    expect(y).toMatchObject({ total: 22200, received: 850, pending: 1000, forecast: 20350 })
    expect(plain(incomeFoot(y))).toBe('850,00 € recebido · 1 000,00 € por receber · 20 350,00 € previsto')
    expect(pendingSlips(s)).toEqual([{ person: 'Ana', month: 1, amount: 1000 }])
  })

  it('«Por receber»: nothing, one salary, or how many and the oldest', () => {
    expect(pendingFoot([], 2026)).toBe('Está tudo recebido em 2026.')
    const s = summary(2026, '2026-12-31', [['Bruno', 12], ['Ana', 11], ['Bruno', 10]])
    expect(pendingFoot(pendingSlips(s), 2026)).toBe('3 vencimentos, o mais antigo de outubro')
  })

  it('«Média por mês»: the year over 12 months, against the year before (or why not)', () => {
    const now = yearIncome(summary(2026, '2026-12-31'))
    const before = { ...now, year: 2025, total: 21000 }
    const a = monthlyAverage(now, before)
    expect(a).toEqual({ value: 1850, diff: 100, previous: 2025 })
    expect(plain(averageText(a, 2026))).toBe('+100,00 € por mês face a 2025')
    expect(averageText(monthlyAverage(now, { ...before, total: 22200 }), 2026)).toBe('Igual a 2025, por mês.')
    expect(averageText(monthlyAverage(now, null), 2026)).toBe('Sem receitas de 2025 para comparar.')
  })

  it('«Do bruto ao líquido»: the net counts what is expected, like the gross next to it', () => {
    const p = peopleYear(summary(2026, '2026-12-31', [['Bruno', 12]]))
    expect(p.map((x) => [x.person, x.gross, x.net])).toEqual([['Ana', 15000, 12000], ['Bruno', 12000, 9600]])
  })
})

const slip = (person: string, month: number, more: Partial<Payslip> = {}): Payslip => ({
  month, person, base: 1200, taxa_irs: 0.1, retencao_irs: 120, taxa_ss: 0.11, contribuicao_ss: 132, liquido: 1000,
  duodecimos: false, recebido: true, status: 'recebido', extra_items: [], extra_total: 0, irs_tabela: null, irs_acerto: null, irs_acerto_note: null,
  ...more,
})

describe('Receitas › Vencimentos (#223)', () => {
  it('salaries of months still to come marked as received: none on 31 Dec, the whole next year on 31 Dec, none of January on 1 Jan', () => {
    const year26 = Array.from({ length: 12 }, (_, i) => slip('Ana', i + 1))
    expect(futureReceived(year26, 2026, '2026-12-31')).toBe(0)
    expect(futureReceived(year26, 2027, '2026-12-31')).toBe(12)
    expect(futureReceived(year26, 2027, '2027-01-01')).toBe(11)
  })

  it('a row says its month, net, state, gross and what is left to do', () => {
    const s = slip('Ana', 3, { status: 'por_receber', recebido: false, extra_items: [{ amount: 20, note: null }, { amount: 5, note: 'Prémio' }] })
    expect(plain(slipName(s, true, 0.4))).toBe('Março: líquido 1 000,00 €, por receber, bruto 1 200,00 €, um outro valor sem descrição, 0,40 € de IRS por explicar')
    expect(plain(slipName(slip('Ana', 1), false, 0))).toBe('Janeiro: líquido 1 000,00 €, recebido')
  })

  it('coming from «Por completar», the first person with another payslip value without a description', () => {
    const list = [slip('Ana', 1), slip('Bruno', 2, { extra_items: [{ amount: 9, note: null }] })]
    expect(personToComplete(list, PEOPLE)).toBe(1)
    expect(personToComplete([slip('Ana', 1)], PEOPLE)).toBe(0)
  })
})

const item = (month: number, index: number, more: Partial<OtherIncomeItem> = {}): OtherIncomeItem => ({
  year: 2026, month, is_future: false, index, expr: '10', amount: 10, note: null, category: 'Vendas', description: 'Venda', date: null, ...more,
})

describe('Receitas › Outras receitas (#223)', () => {
  const h = {
    today: '2026-12-31', people: PEOPLE, categories: ['Vendas', 'Juros'], years: [],
    items: [
      item(3, 0, { amount: 40 }),
      item(12, 0, { description: null, category: null }),
      item(12, 1, { date: '2026-12-20', amount: 5 }),
      item(12, 2, { date: '2026-12-02', category: 'Juros', amount: 2 }),
      item(5, 0, { year: 2025 }),
    ],
  } as IncomeHistory

  it('the latest month first; in a month, by day and the undated ones after them', () => {
    const rows = otherRows(h, 2026, { kind: 'all' })
    expect(rows.map((r) => (r.kind === 'month' ? r.name : r.key))).toEqual(['Dezembro', '12-2', '12-1', '12-0', 'Março', '3-0'])
  })

  it('filters: a category, «Sem categoria», the items without a description', () => {
    expect(otherRows(h, 2026, { kind: 'cat', name: 'Juros' }).map((r) => r.key)).toEqual(['m12', '12-2'])
    expect(otherRows(h, 2026, { kind: 'cat', name: UNCAT }).map((r) => r.key)).toEqual(['m12', '12-0'])
    expect(otherRows(h, 2026, { kind: 'nodesc' }).map((r) => r.key)).toEqual(['m12', '12-0'])
  })

  it('a page that starts inside a month repeats its name', () => {
    const pages = paginate(otherRows(h, 2026, { kind: 'all' }), 3, otherRowGroups)
    expect(pages.map((p) => p.map((r) => (r.kind === 'month' ? r.name : r.key)))).toEqual([
      ['Dezembro', '12-2', '12-1'], ['Dezembro (cont.)', '12-0'], ['Março', '3-0'],
    ])
  })

  it('by category: the largest first, «Sem categoria» last; only the year shown', () => {
    expect(otherByCategory(h, 2026)).toEqual([
      { name: 'Vendas', total: 45, count: 2 }, { name: 'Juros', total: 2, count: 1 }, { name: UNCAT, total: 10, count: 1 },
    ])
  })
})
