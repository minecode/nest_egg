import { useCallback, useEffect, useLayoutEffect, useRef, useState, useTransition } from 'react'
import type { Kind } from './AddEntry'
import type { AlertTarget } from './AlertsBanner'
import type { IconName } from './Brand'
import { motionIsFull } from './motion'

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

export type NavOptions = {
  /** Swap at once, without the page transition: navigation from the keyboard stays instant
   *  (fundacao-frontend.md §3.4 and §7, the risk of a transition delaying the next key press). */
  instant?: boolean
  /** Move the keyboard focus to the new page's heading once it is shown (movimento.md §4, #3). */
  focusHeading?: boolean
}
export type Go = (page: Page, sub?: string, focus?: AlertTarget | null, opts?: NavOptions) => void

/** The hash link of a route (for <a href>, so links open in a new tab and show where they go). */
export const hrefOf = (page: Page, sub?: string) => routeHash({ page, sub: sub ?? defaultSub(page) })

/** True for a click that came from the keyboard (Enter on a link or button: no pointer, detail 0). */
export const fromKeyboard = (e: { detail: number }) => e.detail === 0

/** Current route, the alert to focus on arrival, and `go` to navigate. `?add=extrato` opens the
 *  statement import on load.
 *
 *  Navigation is a React transition (startTransition) with full motion: React keeps the current page until the new
 *  one's lazy chunk is in (FE-3), and a <ViewTransition> around the page animates the swap (M3).
 *  Under reduced motion (read at each navigation) it is a plain update, so nothing animates.
 *  `pending` is true while the next page is loading. `headingSeq` grows each time a navigation asks
 *  for the focus to move to the heading. */
export function useRoute(addParam: string | null) {
  const [route, setRoute] = useState<Route>(() =>
    addParam === 'extrato' ? { page: 'extrato', sub: '' } : parseHash(location.hash))
  const [focus, setFocus] = useState<AlertTarget | null>(null)
  const [headingSeq, setHeadingSeq] = useState(0)
  const [pending, startNav] = useTransition()
  const go = useCallback<Go>((page, sub, f = null, opts = {}) => {
    const r = { page, sub: sub ?? defaultSub(page) }
    history.replaceState(null, '', routeHash(r))
    const apply = () => {
      setRoute(r); setFocus(f)
      if (opts.focusHeading) setHeadingSeq((n) => n + 1)
    }
    // the «Animações» preference as it is now, not when the current page mounted: under reduced motion
    // the swap is a plain update, and React starts no view transition for it (only transitions animate)
    if (opts.instant || !motionIsFull()) apply()
    else startNav(apply)
  }, [])
  // back to the top when the page changes; inside the commit, so the transition's new snapshot is the
  // top of the new page (scrolling before would show the old page jumping)
  const first = useRef(true)
  useLayoutEffect(() => {
    if (first.current) { first.current = false; return }
    window.scrollTo({ top: 0 })
  }, [route])
  useEffect(() => {
    if (addParam === 'extrato') history.replaceState(null, '', routeHash({ page: 'extrato', sub: '' }))
    const on = () => {
      const apply = () => setRoute(parseHash(location.hash))
      if (motionIsFull()) startNav(apply)
      else apply()
    }
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [addParam])
  return { route, focus, go, pending, headingSeq }
}
