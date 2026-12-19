import { describe, expect, it } from 'vitest'
import { ADD_LABELS, addActionFor, canonicalHash, detailParent, detailTitle, NEW_GOAL_HASH, isYearly, NAV, PAGES, parseHash, routeHash, subsFor, SUBS } from './routing'

describe('parseHash', () => {
  it('defaults to the dashboard and its first sub-page', () => {
    expect(parseHash('')).toEqual({ page: 'dashboard', sub: 'geral' })
    expect(parseHash('#')).toEqual({ page: 'dashboard', sub: 'geral' })
    expect(parseHash('#nao-existe')).toEqual({ page: 'dashboard', sub: 'geral' })
  })

  it('reads page and sub-page', () => {
    expect(parseHash('#receitas/irs')).toEqual({ page: 'receitas', sub: 'irs' })
    expect(parseHash('#despesas/analise')).toEqual({ page: 'despesas', sub: 'analise' })
    expect(parseHash('despesas')).toEqual({ page: 'despesas', sub: 'tabela' })
  })

  it('falls back to the first sub-page when the sub-page is unknown', () => {
    expect(parseHash('#receitas/xpto')).toEqual({ page: 'receitas', sub: 'resumo' })
  })

  it('keeps a detail page under its page (#197); it has no main action', () => {
    expect(parseHash('#dashboard/patrimonio')).toEqual({ page: 'dashboard', sub: 'patrimonio' })
    expect(detailTitle('dashboard', 'patrimonio')).toBe('Evolução do património')
    expect(detailTitle('dashboard', 'geral')).toBeUndefined()
    expect(addActionFor('dashboard', 'patrimonio')).toBeUndefined()
    expect(addActionFor('dashboard', 'geral')?.label).toBe('Adicionar')
    expect(detailParent('patrimonio')).toBeUndefined()
  })

  it('«Todas as categorias» is a detail page of Despesas › Por categoria (#221): back to Por categoria, no main action', () => {
    expect(parseHash('#despesas/analise/categorias')).toEqual({ page: 'despesas', sub: 'analise/categorias' })
    expect(routeHash({ page: 'despesas', sub: 'analise/categorias' })).toBe('#despesas/analise/categorias')
    expect(canonicalHash('#despesas/analise/categorias')).toBeNull()
    expect(detailTitle('despesas', 'analise/categorias')).toBe('Todas as categorias')
    expect(detailParent('analise/categorias')).toBe('analise')
    expect(addActionFor('despesas', 'analise/categorias')).toBeUndefined()
    // an unknown third part is not a detail page
    expect(parseHash('#despesas/analise/xpto')).toEqual({ page: 'despesas', sub: 'analise' })
  })

  it('«Comparar períodos» is a detail page of Visão geral › Ano (#198): back to Ano, no year, no main action', () => {
    expect(parseHash('#dashboard/ano/comparar')).toEqual({ page: 'dashboard', sub: 'ano/comparar' })
    expect(routeHash({ page: 'dashboard', sub: 'ano/comparar' })).toBe('#dashboard/ano/comparar')
    expect(canonicalHash('#dashboard/ano/comparar')).toBeNull()
    expect(detailTitle('dashboard', 'ano/comparar')).toBe('Comparar períodos')
    expect(detailParent('ano/comparar')).toBe('ano')
    expect(addActionFor('dashboard', 'ano/comparar')).toBeUndefined()
    expect(isYearly('dashboard', 'ano/comparar')).toBe(false)
  })

  it('gives pages without sub-pages an empty sub', () => {
    expect(parseHash('#contas')).toEqual({ page: 'contas', sub: '' })
    expect(parseHash('#contas/whatever')).toEqual({ page: 'contas', sub: '' })
  })

  it('redirects old links', () => {
    // #patrimonio, the MVP's net worth page: now the detail page «Evolução do património» (#197)
    expect(parseHash('#patrimonio')).toEqual({ page: 'dashboard', sub: 'patrimonio' })
    expect(parseHash('#dashboard/resumo')).toEqual({ page: 'dashboard', sub: 'geral' })
    // #198: the Análise section is gone; its link opens Visão geral › Ano
    expect(parseHash('#dashboard/analise')).toEqual({ page: 'dashboard', sub: 'ano' })
    expect(canonicalHash('#dashboard/analise')).toBe('#dashboard/ano')
    expect(SUBS.dashboard).toEqual([['geral', 'Geral'], ['ano', 'Ano']])
    expect(parseHash('#vencimentos')).toEqual({ page: 'receitas', sub: 'vencimentos' })
  })

  it('redirects the pages that moved in the top bar (#173); the statement import is its own page', () => {
    expect(parseHash('#extrato')).toEqual({ page: 'extrato', sub: '' })
    expect(parseHash('#extrato/whatever')).toEqual({ page: 'extrato', sub: '' })
    expect(parseHash('#despesas/extrato')).toEqual({ page: 'extrato', sub: '' })
    expect(parseHash('#objetivos')).toEqual({ page: 'planear', sub: 'objetivos' })
    expect(parseHash('#planear/autonomia')).toEqual({ page: 'planear', sub: 'autonomia' })
  })
})

describe('routeHash', () => {
  it('leaves the default sub-page out', () => {
    expect(routeHash({ page: 'receitas', sub: 'resumo' })).toBe('#receitas')
    expect(routeHash({ page: 'receitas', sub: 'irs' })).toBe('#receitas/irs')
    expect(routeHash({ page: 'contas', sub: '' })).toBe('#contas')
  })

  it('round-trips through parseHash', () => {
    for (const hash of ['#receitas/vencimentos', '#definicoes/aparencia', '#planear', '#planear/simular', '#despesas', '#extrato']) {
      expect(routeHash(parseHash(hash))).toBe(hash)
    }
  })
})

describe('isYearly', () => {
  it('shows the year selector only where the year matters', () => {
    expect(isYearly('despesas', 'tabela')).toBe(true)
    expect(isYearly('receitas', 'resumo')).toBe(true)
    // owner decision 34 (painel.md, #193): every section of Receitas, IRS included, and of Contas
    expect(isYearly('receitas', 'irs')).toBe(true)
    expect(isYearly('contas', '')).toBe(true)
    expect(isYearly('dashboard', 'ano')).toBe(true)
    expect(isYearly('dashboard', 'geral')).toBe(false)
    expect(isYearly('definicoes', 'categorias')).toBe(false)
  })
})

describe('subsFor (salary mode)', () => {
  const keys = (p: Parameters<typeof subsFor>[0], m: Parameters<typeof subsFor>[1]) => subsFor(p, m)?.map(([k]) => k)
  it('net mode hides every IRS tab', () => {
    expect(keys('receitas', 'liquido')).not.toContain('irs')
    expect(keys('definicoes', 'liquido')).not.toContain('irs')
    expect(keys('definicoes', 'liquido')).toContain('vencimento')
  })
  it('gross mode keeps them', () => {
    expect(keys('receitas', 'bruto')).toContain('irs')
    expect(keys('definicoes', 'bruto')).toContain('irs')
  })
})

describe('«Adicionar objetivo» from Visão geral (#201): #planear/objetivos/novo', () => {
  it('opens Planear › Objetivos with the creation intent, which never goes back to the address', () => {
    expect(NEW_GOAL_HASH).toBe('#planear/objetivos/novo')
    expect(parseHash(NEW_GOAL_HASH)).toEqual({ page: 'planear', sub: 'objetivos', intent: 'novo' })
    // shown as #planear, so «Voltar» or a reload does not open the form again
    expect(routeHash(parseHash(NEW_GOAL_HASH))).toBe('#planear')
    expect(canonicalHash(NEW_GOAL_HASH)).toBe('#planear')
    // only there: «novo» elsewhere is ignored
    expect(parseHash('#despesas/tabela/novo')).toEqual({ page: 'despesas', sub: 'tabela' })
    expect(parseHash('#planear/objetivos')).toEqual({ page: 'planear', sub: 'objetivos' })
  })
})

describe('canonicalHash (old links shown under their new address)', () => {
  it('maps old and non-canonical hashes', () => {
    expect(canonicalHash('#despesas/extrato')).toBe('#extrato')
    expect(canonicalHash('#extrato/whatever')).toBe('#extrato')
    expect(canonicalHash('#objetivos')).toBe('#planear')
    expect(canonicalHash('#planear/objetivos')).toBe('#planear')
    expect(canonicalHash('#patrimonio')).toBe('#dashboard/patrimonio')
    expect(canonicalHash('#vencimentos')).toBe('#receitas/vencimentos')
  })
  it('leaves canonical and empty hashes alone', () => {
    for (const h of ['', '#', '#dashboard', '#dashboard/patrimonio', '#despesas/analise', '#planear/autonomia', '#extrato']) expect(canonicalHash(h)).toBeNull()
  })
})

describe('the top bar pages (#173, owner decisions 2026-12-16)', () => {
  it('five pages in order; Definições and the statement page apart (not in the bar)', () => {
    expect(NAV.map((n) => n.label)).toEqual(['Visão geral', 'Despesas', 'Receitas', 'Contas', 'Planear'])
    expect(PAGES).toEqual(['dashboard', 'despesas', 'receitas', 'contas', 'planear', 'definicoes', 'extrato'])
  })
  it('sections: Despesas › Mês a mês, Por categoria; Planear › Objetivos, Simular, Autonomia', () => {
    expect(SUBS.despesas).toEqual([['tabela', 'Mês a mês'], ['analise', 'Por categoria']])
    expect(SUBS.planear?.map(([, l]) => l)).toEqual(['Objetivos', 'Simular', 'Autonomia'])
  })
  it('no year selector in the statement import nor in Planear', () => {
    expect(isYearly('extrato', '')).toBe(false)
    expect(isYearly('despesas', 'analise')).toBe(true)
    expect(isYearly('planear', 'objetivos')).toBe(false)
  })
  it('explicit add buttons (none in IRS nor on the statement page); every label, for the action\'s fixed width', () => {
    expect(addActionFor('despesas', 'tabela')).toEqual({ label: 'Adicionar despesa', kinds: ['despesa'] })
    expect(addActionFor('receitas', 'resumo')).toEqual({ label: 'Adicionar receita', kinds: ['salario', 'outra'] })
    expect(addActionFor('dashboard', 'geral')).toEqual({ label: 'Adicionar', kinds: ['despesa', 'salario', 'outra', 'evento'] })
    expect(addActionFor('extrato', '')).toBeUndefined()
    expect(ADD_LABELS).toEqual(['Adicionar', 'Adicionar despesa', 'Adicionar receita'])
    // IRS has no add action (review P3-1); «Importar extrato» is in the top bar on every page now (#193)
    expect(addActionFor('receitas', 'irs')).toBeUndefined()
    expect(addActionFor('planear', 'objetivos')).toBeUndefined()
    expect(addActionFor('contas', '')).toBeUndefined()
  })
})
