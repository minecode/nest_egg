import { useCallback, useEffect, useLayoutEffect, useRef, useState, useTransition } from 'react'
import type { Kind } from './AddEntry'
import type { AlertTarget } from './incomplete'
import type { IconName } from './Brand'
import { motionIsFull } from './motion'

/** Hash routing: `#page` or `#page/sub`. The table of pages lives here so App only lays them out.
 *  Top bar (#173): five pages in this order, then Definições as a gear at the end of the bar.
 *  `extrato` is a detail page outside the bar (statements bring expenses and incomes; owner decision
 *  2026-12-16): reached from the add dialog of Visão geral and from Despesas and Receitas. */
export type Page = 'dashboard' | 'despesas' | 'receitas' | 'contas' | 'planear' | 'definicoes' | 'extrato'
/** `intent: 'novo'` (#201): arrive with the page's creation form open (Planear › Objetivos: «Adicionar objetivo»).
 *  It is read from `#planear/objetivos/novo` and never written back to the address (routeHash leaves it out),
 *  so the address becomes `#planear` and «Voltar» or a reload does not open the form again. */
export type Route = { page: Page; sub: string; intent?: 'novo' }
/** Where «Adicionar objetivo» goes: Planear › Objetivos with the form open, the focus on its first field. */
export const NEW_GOAL_HASH = '#planear/objetivos/novo'
type NavItem = { page: Page; label: string; icon: IconName }

export const NAV: NavItem[] = [
  { page: 'dashboard', label: 'Visão geral', icon: 'dashboard' },
  { page: 'despesas', label: 'Despesas', icon: 'despesas' },
  { page: 'receitas', label: 'Receitas', icon: 'receitas' },
  { page: 'contas', label: 'Contas', icon: 'contas' },
  { page: 'planear', label: 'Planear', icon: 'planear' },
]
export const SETTINGS_LABEL = 'Definições'
export const PAGES: Page[] = [...NAV.map((n) => n.page), 'definicoes', 'extrato']

/** Sub-pages, shown as tabs under the page title. The first is the default. */
export const SUBS: Partial<Record<Page, [string, string][]>> = {
  dashboard: [['geral', 'Geral'], ['ano', 'Ano']],
  despesas: [['tabela', 'Mês a mês'], ['analise', 'Por categoria']],
  receitas: [['resumo', 'Resumo'], ['vencimentos', 'Vencimentos'], ['outras', 'Outras receitas']],
  planear: [['objetivos', 'Objetivos'], ['simular', 'Simular'], ['autonomia', 'Autonomia']],
  definicoes: [['categorias', 'Categorias'], ['contas', 'Contas e poupança'], ['pessoas', 'Pessoas'], ['projecao', 'Projeção'], ['aparencia', 'Aparência']],
}
export const TITLES: Record<Page, [string, string]> = {
  dashboard: ['Visão geral', 'Onde está o dinheiro, como evoluiu e o ano em números.'],
  despesas: ['Despesas', 'As despesas do agregado, categoria a categoria.'],
  receitas: ['Receitas', 'Vencimentos e outras receitas de cada mês.'],
  contas: ['Contas', 'Saldos, movimentos e rendimentos de cada conta.'],
  planear: ['Planear', 'Objetivos, simulações e quanto tempo dura o teu dinheiro.'],
  definicoes: ['Definições', 'Categorias, contas, pessoas, projeção e aparência.'],
  extrato: ['Importar extrato', 'Lê o PDF do banco, compara-o com a folha e lança o que falta.'],
}
/** Detail pages that belong to a page (painel.md §5.1): their own address under the page, «‹ Visão geral»
 *  before the h1, no sections, no main action; they scroll (the main pages do not). */
export const DETAILS: Partial<Record<Page, Record<string, string>>> = {
  dashboard: { patrimonio: 'Evolução do património', 'ano/comparar': 'Comparar períodos' },
  despesas: { 'analise/categorias': 'Todas as categorias' },
}
/** The title of a detail page, or undefined for a main page or section. */
export const detailTitle = (page: Page, sub: string): string | undefined => DETAILS[page]?.[sub]
/** The section a detail page goes back to: «Comparar períodos» (`ano/comparar`) to Visão geral › Ano, the others to
 *  the page's first section. */
export const detailParent = (sub: string): string | undefined => (sub.includes('/') ? sub.slice(0, sub.indexOf('/')) : undefined)

/** The add button in the page header: an explicit label, and the kinds its dialog offers (the first is
 *  chosen). Nothing on the other pages (barra-topo.md §1). */
const ADD_ACTION: Partial<Record<Page, { label: string; kinds: Kind[] }>> = {
  dashboard: { label: 'Adicionar', kinds: ['despesa', 'salario', 'outra', 'evento'] },
  despesas: { label: 'Adicionar despesa', kinds: ['despesa'] },
  receitas: { label: 'Adicionar receita', kinds: ['salario', 'outra'] },
}
/** Every label the main action can have: its box is as wide as the widest one, so it keeps one size
 *  on every page where it shows (painel.md §3.5). */
export const ADD_LABELS = [...new Set(Object.values(ADD_ACTION).map((a) => a.label))]
/** The visible text of the main action on a phone (telemovel.md §3.4, D9): the accessible name stays the full label. */
export const ADD_SHORT = 'Adicionar'
/** The add action of a page and section: none in a detail page. */
export const addActionFor = (page: Page, sub: string) =>
  detailTitle(page, sub) ? undefined : ADD_ACTION[page]

/** The back link of a detail page (the statement import, «Evolução do património»), by the page it goes
 *  back to. Visible: «‹ Visão geral» (owner decision 2026-12-18, painel.md copy table); its accessible name
 *  says what it does and contains the visible text (WCAG 2.5.3): «Voltar à Visão geral». */
export const BACK_LABEL: Record<Page, string> = {
  dashboard: 'Visão geral', despesas: 'Despesas', receitas: 'Receitas',
  contas: 'Contas', planear: 'Planear', definicoes: 'Definições',
  extrato: 'Visão geral',
}
export const BACK_NAME: Record<Page, string> = {
  dashboard: 'Voltar à Visão geral', despesas: 'Voltar a Despesas', receitas: 'Voltar a Receitas',
  contas: 'Voltar a Contas', planear: 'Voltar a Planear', definicoes: 'Voltar a Definições',
  extrato: 'Voltar à Visão geral',
}

/** Planear's sections that are not built yet (#180): shown with «Em preparação». */
export const IN_PREPARATION: Partial<Record<Page, string[]>> = { planear: ['simular'] }

/** Pages (and sub-pages) that show the year (centred in the header): every section of Despesas, Receitas
 *  and Contas, and Visão geral › Ano. Not the statement import (its own
 *  period, STMT-1), Planear nor Definições. */
export const isYearly = (page: Page, sub: string) =>
  (page === 'dashboard' && sub === 'ano') || page === 'receitas' || page === 'despesas' || page === 'contas'

const defaultSub = (page: Page) => SUBS[page]?.[0][0] ?? ''

/** Route of a location hash ('#receitas/vencimentos'), including the redirects of old links: a section that no
 *  longer exists opens the page's first one (`#receitas/irs`, `#definicoes/irs`, `#definicoes/vencimento`: #225). */
export function parseHash(hash: string): Route {
  const [p, s, extra] = hash.replace(/^#/, '').split('/')
  if (p === 'planear' && s === 'objetivos' && extra === 'novo') return { page: 'planear', sub: 'objetivos', intent: 'novo' }
  // the MVP's net worth page: its chart now lives in the detail page «Evolução do património» (#197)
  if (p === 'patrimonio') return { page: 'dashboard', sub: 'patrimonio' }
  if (p === 'dashboard' && s === 'resumo') return { page: 'dashboard', sub: 'geral' }
  // #198: the old Análise is Visão geral › Ano; its controls are the detail page «Comparar períodos»
  if (p === 'dashboard' && s === 'analise') return { page: 'dashboard', sub: 'ano' }
  if (p === 'vencimentos') return { page: 'receitas', sub: 'vencimentos' }
  // #173: the goals live in Planear; the statement import was briefly a Despesas section
  if (p === 'despesas' && s === 'extrato') return { page: 'extrato', sub: '' }
  if (p === 'objetivos') return { page: 'planear', sub: 'objetivos' }
  const page = PAGES.includes(p as Page) ? p as Page : 'dashboard'
  const subs = SUBS[page]
  // a detail page under a section (#198, #221): `#dashboard/ano/comparar`, `#despesas/analise/categorias`
  if (s && extra && detailTitle(page, `${s}/${extra}`)) return { page, sub: `${s}/${extra}` }
  if (s && detailTitle(page, s)) return { page, sub: s }
  return { page, sub: subs ? (subs.some(([k]) => k === s) ? s : subs[0][0]) : '' }
}

/** The hash of a route; the default sub-page is left out. */
export function routeHash({ page, sub }: Route): string {
  return `#${page}${sub && sub !== defaultSub(page) ? `/${sub}` : ''}`
}

/** The address to show for a hash that is an old link or an unknown section ('#objetivos' →
 *  '#planear'), or null when it is already the right one (or empty). */
export function canonicalHash(hash: string): string | null {
  if (hash === '' || hash === '#') return null
  const canonical = routeHash(parseHash(hash))
  return canonical === hash ? null : canonical
}

export type NavOptions = {
  /** Swap at once, without the page transition: navigation from the keyboard stays instant
   *  (fundacao-frontend.md §3.4 and §7, the risk of a transition delaying the next key press). */
  instant?: boolean
  /** Move the keyboard focus to the new page's heading once it is shown (movimento.md §4, #3). */
  focusHeading?: boolean
  /** With an alert: the month of the entry to complete */
  month?: number
  /** Arrive with the page's creation form open (Route.intent) */
  intent?: 'novo'
}
export type Go = (page: Page, sub?: string, focus?: AlertTarget | null, opts?: NavOptions) => void

/** The hash link of a route (for <a href>, so links open in a new tab and show where they go). */
export const hrefOf = (page: Page, sub?: string) => routeHash({ page, sub: sub ?? defaultSub(page) })

/** True for a click that came from the keyboard (Enter on a link or button: no pointer, detail 0). */
export const fromKeyboard = (e: { detail: number }) => e.detail === 0

/** Current route, the alert to focus on arrival, and `go` to navigate. `?add=extrato` opens the
 *  statement import (#extrato) on load. An old link is shown under its new address
 *  (history.replaceState: no new history entry).
 *
 *  Navigation is a React transition (startTransition) with full motion: React keeps the current page until the new
 *  one's lazy chunk is in (FE-3), and a <ViewTransition> around the page animates the swap (M3).
 *  Under reduced motion (read at each navigation) it is a plain update, so nothing animates.
 *  `pending` is true while the next page is loading. `headingSeq` grows each time a navigation asks
 *  for the focus to move to the heading. */
/** The month of the entry chosen in «Por completar»; `seq` grows with each one, so choosing the same again counts. */
export type FocusAt = { month: number | null; seq: number }

const STATEMENT: Route = { page: 'extrato', sub: '' }

/** Replaces an old link in the address bar with its new address, in place. */
function fixAddress() {
  const next = canonicalHash(location.hash)
  if (next) history.replaceState(null, '', next)
}

export function useRoute(addParam: string | null) {
  const [route, setRoute] = useState<Route>(() =>
    addParam === 'extrato' ? STATEMENT : parseHash(location.hash))
  const [focus, setFocus] = useState<AlertTarget | null>(null)
  const [focusAt, setFocusAt] = useState<FocusAt>({ month: null, seq: 0 })
  const [headingSeq, setHeadingSeq] = useState(0)
  const [pending, startNav] = useTransition()
  const go = useCallback<Go>((page, sub, f = null, opts = {}) => {
    const r: Route = { page, sub: sub ?? defaultSub(page), ...(opts.intent ? { intent: opts.intent } : {}) }
    history.replaceState(null, '', routeHash(r))
    const apply = () => {
      setRoute(r); setFocus(f)
      if (f) setFocusAt((a) => ({ month: opts.month ?? null, seq: a.seq + 1 }))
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
    // ?add=… is read once (App): take it out of the address, so a reload or a shared link does not
    // open the dialog again
    if (addParam) {
      const q = new URLSearchParams(location.search)
      q.delete('add')
      const search = q.size ? `?${q}` : ''
      history.replaceState(null, '', `${location.pathname}${search}${addParam === 'extrato' ? routeHash(STATEMENT) : canonicalHash(location.hash) ?? location.hash}`)
    } else fixAddress()
    const on = () => {
      // read the route before the address is tidied: an intent (#planear/objetivos/novo) is only in the hash
      const r = parseHash(location.hash)
      fixAddress()
      const apply = () => setRoute(r)
      if (motionIsFull()) startNav(apply)
      else apply()
    }
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [addParam])
  return { route, focus, focusAt, go, pending, headingSeq }
}
