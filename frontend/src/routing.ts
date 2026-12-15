import { useCallback, useEffect, useState } from 'react'
import type { Kind } from './AddEntry'
import type { AlertTarget } from './AlertsBanner'
import type { IconName } from './Brand'

/** Hash routing: `#page` or `#page/sub`. The table of pages lives here so App only lays them out. */
export type Page = 'dashboard' | 'objetivos' | 'receitas' | 'despesas' | 'contas' | 'extrato' | 'definicoes'
export type Route = { page: Page; sub: string }
type NavItem = { page: Page; label: string; icon: IconName }

export const NAV: { title?: string; items: NavItem[] }[] = [
  { items: [{ page: 'dashboard', label: 'Visão geral', icon: 'dashboard' }, { page: 'objetivos', label: 'Objetivos', icon: 'objetivos' }] },
  { title: 'Dinheiro', items: [
    { page: 'receitas', label: 'Receitas', icon: 'receitas' },
    { page: 'despesas', label: 'Despesas', icon: 'despesas' },
    { page: 'contas', label: 'Contas', icon: 'contas' },
  ] },
  { title: 'Ferramentas', items: [{ page: 'extrato', label: 'Importar extrato', icon: 'extrato' }] },
]
export const PAGES: Page[] = ['dashboard', 'objetivos', 'receitas', 'despesas', 'contas', 'extrato', 'definicoes']

/** Sub-pages, shown as tabs under the page title. The first is the default. */
export const SUBS: Partial<Record<Page, [string, string][]>> = {
  dashboard: [['geral', 'Geral'], ['ano', 'Ano'], ['analise', 'Análise']],
  receitas: [['resumo', 'Resumo'], ['vencimentos', 'Vencimentos'], ['outras', 'Outras receitas'], ['irs', 'IRS']],
  despesas: [['tabela', 'Mês a mês'], ['analise', 'Análise']],
  definicoes: [['categorias', 'Categorias'], ['contas', 'Contas e poupança'], ['pessoas', 'Pessoas'], ['vencimento', 'Vencimento'], ['irs', 'Tabelas de IRS'], ['projecao', 'Projeção'], ['aparencia', 'Aparência']],
}
export const TITLES: Record<Page, [string, string]> = {
  dashboard: ['Visão geral', 'Onde está o dinheiro, como evoluiu e o ano em números.'],
  objetivos: ['Objetivos', 'Metas de património com a data e o caminho para lá chegar.'],
  receitas: ['Receitas', 'Vencimentos, outras receitas e o IRS de cada mês.'],
  despesas: ['Despesas', 'As despesas do agregado, categoria a categoria.'],
  contas: ['Contas', 'Saldos, reforços e rendimentos de cada conta.'],
  extrato: ['Importar extrato', 'Lê o PDF do banco, compara-o com a folha e lança o que falta.'],
  definicoes: ['Definições', 'Categorias, contas, pessoas, IRS, projeção e aparência.'],
}
/** What "+ Adicionar" offers on each page (nothing elsewhere). */
export const ADD_KINDS: Partial<Record<Page, Kind[]>> = { despesas: ['despesa'], receitas: ['salario', 'outra'], dashboard: ['evento'] }
export const ADD_LABEL: Record<Kind, string> = { despesa: 'Despesa', extrato: 'Extrato', salario: 'Vencimento', outra: 'Outra receita', evento: 'Evento' }

/** Pages (and sub-pages) that depend on the selected year: only these show the year selector. */
export const isYearly = (page: Page, sub: string) =>
  (page === 'dashboard' && sub === 'ano') || (page === 'receitas' && sub !== 'irs') || page === 'despesas' || page === 'contas'

const defaultSub = (page: Page) => SUBS[page]?.[0][0] ?? ''

/** Sub-pages shown for a salary mode: in net mode ('liquido') there is no IRS anywhere. */
export const subsFor = (page: Page, salaryMode: 'bruto' | 'liquido' | undefined) =>
  SUBS[page]?.filter(([k]) => salaryMode !== 'liquido' || k !== 'irs')

/** Route of a location hash ('#receitas/irs'), including the redirects of old links. */
export function parseHash(hash: string): Route {
  const [p, s] = hash.replace(/^#/, '').split('/')
  if (p === 'patrimonio') return { page: 'dashboard', sub: '' }
  if (p === 'dashboard' && s === 'resumo') return { page: 'dashboard', sub: 'geral' }
  if (p === 'vencimentos') return { page: 'receitas', sub: 'vencimentos' }
  const page = PAGES.includes(p as Page) ? p as Page : 'dashboard'
  const subs = SUBS[page]
  return { page, sub: subs ? (subs.some(([k]) => k === s) ? s : subs[0][0]) : '' }
}

/** The hash of a route; the default sub-page is left out. */
export function routeHash({ page, sub }: Route): string {
  return `#${page}${sub && sub !== defaultSub(page) ? `/${sub}` : ''}`
}

export type Go = (page: Page, sub?: string, focus?: AlertTarget | null) => void

/** Current route, the alert to focus on arrival, and `go` to navigate. `?add=extrato` opens the
 *  statement import on load. */
export function useRoute(addParam: string | null) {
  const [route, setRoute] = useState<Route>(() =>
    addParam === 'extrato' ? { page: 'extrato', sub: '' } : parseHash(location.hash))
  const [focus, setFocus] = useState<AlertTarget | null>(null)
  const go = useCallback<Go>((page, sub, f = null) => {
    const r = { page, sub: sub ?? defaultSub(page) }
    setRoute(r); setFocus(f)
    history.replaceState(null, '', routeHash(r))
    window.scrollTo({ top: 0 })
  }, [])
  useEffect(() => {
    if (addParam === 'extrato') history.replaceState(null, '', routeHash({ page: 'extrato', sub: '' }))
    const on = () => setRoute(parseHash(location.hash))
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [addParam])
  return { route, focus, go }
}
