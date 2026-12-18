import { describe, expect, it } from 'vitest'
import { freshnessText, readWhen } from './pageHeadText'

const now = new Date(2026, 11, 12, 15, 0)

describe('freshness (painel.md §7.3, decisions 11 and 19)', () => {
  it('relative time of the read: today, yesterday, an older day', () => {
    expect(readWhen(new Date(2026, 11, 12, 14, 5), now)).toEqual({ long: 'às 14:05', short: '14:05' })
    expect(readWhen(new Date(2026, 11, 11, 18, 20), now).long).toBe('ontem às 18:20')
    expect(readWhen(new Date(2026, 11, 2, 9, 0), now)).toEqual({ long: 'a 2 dez', short: '2 dez' })
    // yesterday across a new year
    expect(readWhen(new Date(2026, 11, 31, 23, 50), new Date(2027, 0, 1, 0, 10)).long).toBe('ontem às 23:50')
  })
  it('until entries have dates (#189): «Despesas de {mês}» and «ficheiro lido às …», short form below 1700 px', () => {
    const t = freshnessText({ today: '2026-12-12', readAt: new Date(2026, 11, 12, 14, 5), openedAt: now, now, limited: false })
    expect(t).toEqual({ long: 'Despesas de dezembro · ficheiro lido às 14:05', short: 'Dezembro · 14:05' })
  })
  it('with dated expenses this month (#189): «Despesas até 12 dez», short «Até 12 dez»', () => {
    const t = freshnessText({ today: '2026-12-14', readAt: new Date(2026, 11, 12, 14, 5), openedAt: now, now, limited: false, lastExpense: '2026-12-12' })
    expect(t).toEqual({ long: 'Despesas até 12 dez · ficheiro lido às 14:05', short: 'Até 12 dez · 14:05' })
    // no dated expense: the fallback; limited mode and the demo keep theirs
    expect(freshnessText({ today: '2026-12-14', readAt: now, openedAt: now, now, limited: false, lastExpense: null }).long).toMatch(/^Despesas de dezembro/)
    expect(freshnessText({ today: '2026-12-14', readAt: now, openedAt: now, now, limited: true, lastExpense: '2026-12-12' }).long).toMatch(/^Ficheiro aberto/)
  })
  it('the month is the engine\'s today, read as a calendar date (1 January is January)', () => {
    expect(freshnessText({ today: '2027-01-01', readAt: now, openedAt: now, now, limited: false }).long).toMatch(/^Despesas de janeiro/)
  })
  it('limited mode: when the file was opened, the same text long and short', () => {
    const t = freshnessText({ today: '2026-12-12', readAt: now, openedAt: new Date(2026, 11, 12, 9, 12), now, limited: true })
    expect(t).toEqual({ long: 'Ficheiro aberto às 09:12', short: 'Ficheiro aberto às 09:12' })
  })
  it('the demo: «Dados de exemplo» (owner, 2026-12-17)', () => {
    expect(freshnessText({ today: '2026-12-12', readAt: now, openedAt: now, now, limited: true, demo: true })).toEqual({ long: 'Dados de exemplo', short: 'Dados de exemplo' })
  })
})
