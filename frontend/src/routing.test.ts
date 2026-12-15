import { describe, expect, it } from 'vitest'
import { isYearly, parseHash, routeHash, subsFor } from './routing'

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

  it('gives pages without sub-pages an empty sub', () => {
    expect(parseHash('#contas')).toEqual({ page: 'contas', sub: '' })
    expect(parseHash('#extrato/whatever')).toEqual({ page: 'extrato', sub: '' })
  })

  it('redirects old links', () => {
    expect(parseHash('#patrimonio')).toEqual({ page: 'dashboard', sub: '' })
    expect(parseHash('#dashboard/resumo')).toEqual({ page: 'dashboard', sub: 'geral' })
    expect(parseHash('#vencimentos')).toEqual({ page: 'receitas', sub: 'vencimentos' })
  })
})

describe('routeHash', () => {
  it('leaves the default sub-page out', () => {
    expect(routeHash({ page: 'receitas', sub: 'resumo' })).toBe('#receitas')
    expect(routeHash({ page: 'receitas', sub: 'irs' })).toBe('#receitas/irs')
    expect(routeHash({ page: 'contas', sub: '' })).toBe('#contas')
  })

  it('round-trips through parseHash', () => {
    for (const hash of ['#receitas/vencimentos', '#definicoes/aparencia', '#objetivos', '#despesas']) {
      expect(routeHash(parseHash(hash))).toBe(hash)
    }
  })
})

describe('isYearly', () => {
  it('shows the year selector only where the year matters', () => {
    expect(isYearly('despesas', 'tabela')).toBe(true)
    expect(isYearly('receitas', 'resumo')).toBe(true)
    expect(isYearly('receitas', 'irs')).toBe(false)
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
