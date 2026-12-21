/**
 * Redesign M3 (shell and transitions) + FE-3 (load performance) + FE-7 (chart data tables): what only
 * a real browser can check.
 * - Page and section navigation are links in a <nav> with aria-current, and clicking them stays in the app.
 * - Every chart offers its values as a table, reachable and usable from the keyboard.
 * - Page changes use a View Transition with «Animações» on, and none when they are reduced.
 * - axe on the shell with a chart table open, in both themes.
 * - The built app: the initial JS is under the 300 kB budget and Recharts arrives only with a chart.
 */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { DIST_DIR } from '../fixtures/paths'
import { expect, test } from '../fixtures/test'

const BUDGET = 300_000

test('page and section links: <nav>, aria-current, the hash follows', async ({ page, workspace }) => {
  await page.goto(`/?ws=${workspace.id}#dashboard`)
  const pages = page.getByRole('navigation', { name: 'Páginas' })
  await expect(pages.getByRole('link', { name: 'Visão geral' })).toHaveAttribute('aria-current', 'page')

  await pages.getByRole('link', { name: 'Receitas' }).click()
  await expect(page.getByRole('heading', { level: 1, name: /Receitas/ })).toBeVisible()
  await expect(pages.getByRole('link', { name: 'Receitas' })).toHaveAttribute('aria-current', 'page')
  await expect(pages.getByRole('link', { name: 'Visão geral' })).not.toHaveAttribute('aria-current', /.*/)
  expect(new URL(page.url()).hash).toBe('#receitas')

  const sections = page.getByRole('navigation', { name: 'Secções de Receitas' })
  await sections.getByRole('link', { name: 'Vencimentos' }).click()
  await expect(sections.getByRole('link', { name: 'Vencimentos' })).toHaveAttribute('aria-current', 'page')
  expect(new URL(page.url()).hash).toBe('#receitas/vencimentos')

  // keyboard: Enter on a link changes the page and puts the focus on its heading
  await pages.getByRole('link', { name: 'Contas' }).focus()
  await page.keyboard.press('Enter')
  const h1 = page.getByRole('heading', { level: 1, name: /Contas/ })
  await expect(h1).toBeFocused()
  expect(new URL(page.url()).hash).toBe('#contas')
})

test("a chart's values as a table, from the keyboard", async ({ page, workspace }) => {
  // the net worth chart lives on its detail page since #197 (Visão geral › Geral has no chart frame)
  await page.goto(`/?ws=${workspace.id}#dashboard/patrimonio`)
  const chart = page.getByRole('figure', { name: 'Evolução do património' })
  await expect(chart.locator('.recharts-surface')).toBeVisible()
  const toggle = chart.getByRole('button', { name: 'Ver como tabela' })
  await toggle.focus()
  await page.keyboard.press('Enter')
  await expect(chart.getByRole('button', { name: 'Esconder tabela' })).toHaveAttribute('aria-expanded', 'true')
  const region = chart.getByRole('region', { name: 'Tabela: Evolução do património' })
  await expect(region).toBeVisible()
  // Tab order: toggle → the plot (Recharts' own keyboard layer, arrows move the tooltip) → the table
  await page.keyboard.press('Tab')
  await expect(chart.locator('.recharts-surface')).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(region).toBeFocused() // scrollable region: reachable so it scrolls from the keyboard
  const table = region.getByRole('table')
  await expect(table.getByRole('columnheader', { name: 'Mês' })).toBeVisible()
  await expect(table.getByRole('columnheader', { name: 'Total' })).toBeVisible()
  expect(await table.getByRole('row').count()).toBeGreaterThan(1)
  await expect(table.getByRole('cell').filter({ hasText: /€$/ }).first()).toBeVisible()

  await chart.getByRole('button', { name: 'Esconder tabela' }).press('Enter')
  await expect(region).toHaveCount(0)
})

// counts document.startViewTransition calls (window.__vt)
const countViewTransitions = (m: string) => {
  localStorage.setItem('financial-tool:motion', m)
  const w = window as unknown as { __vt: number }
  w.__vt = 0
  const original = document.startViewTransition?.bind(document)
  if (original) {
    document.startViewTransition = ((arg: Parameters<typeof original>[0]) => {
      w.__vt++
      return original(arg)
    }) as typeof document.startViewTransition
  }
}
const vtCount = (page: import('@playwright/test').Page) => page.evaluate(() => (window as unknown as { __vt: number }).__vt)

for (const motion of ['full', 'reduced'] as const) {
  test(`page changes ${motion === 'full' ? 'use' : 'skip'} the View Transition with «Animações» ${motion}`, async ({ page, workspace }) => {
    await page.addInitScript(countViewTransitions, motion)
    await page.goto(`/?ws=${workspace.id}#dashboard`)
    await expect(page.getByRole('heading', { level: 1, name: /Visão geral/ })).toBeVisible()
    await page.waitForLoadState('networkidle')
    const before = await vtCount(page)
    await page.getByRole('navigation', { name: 'Páginas' }).getByRole('link', { name: 'Despesas' }).click()
    await expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible()
    await page.waitForTimeout(400) // past the transition (≤ 250 ms)
    const after = await vtCount(page)
    if (motion === 'full') expect(after).toBeGreaterThan(before)
    else expect([before, after]).toEqual([0, 0]) // not on load either
  })
}

test('switching to «Reduzidas» in Definições applies to the very next page change', async ({ page, workspace }) => {
  await page.addInitScript(countViewTransitions, 'full')
  await page.goto(`/?ws=${workspace.id}#dashboard`)
  await expect(page.getByRole('heading', { level: 1, name: /Visão geral/ })).toBeVisible()
  const nav = page.getByRole('navigation', { name: 'Páginas' })
  // the settings page is mounted with full motion (inside a view transition); Definições is the gear
  // at the end of the top bar, outside the five pages (#173)
  await page.getByRole('banner').getByRole('link', { name: 'Definições' }).click()
  await expect(page.getByRole('heading', { level: 1, name: /Definições/ })).toBeVisible()
  await page.getByRole('navigation', { name: 'Secções de Definições' }).getByRole('link', { name: 'Aparência' }).click()
  const radio = page.getByRole('radiogroup', { name: 'Animações' }).getByRole('radio', { name: 'Reduzidas' })
  await radio.click()
  await expect(radio).toHaveAttribute('aria-checked', 'true')
  await expect(radio).toBeFocused() // the page was not remounted by the switch
  await page.waitForTimeout(400)
  const before = await vtCount(page)
  await nav.getByRole('link', { name: 'Despesas' }).click()
  await expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible()
  await page.waitForTimeout(400)
  expect(await vtCount(page)).toBe(before)
})

for (const theme of ['light', 'dark'] as const) {
  test(`the shell with a chart table open passes axe (${theme})`, async ({ page, workspace, axeCheck }) => {
    await page.addInitScript((t) => localStorage.setItem('financial-tool:theme', t), theme)
    await page.goto(`/?ws=${workspace.id}#receitas`)
    await expect(page.getByRole('heading', { level: 1, name: /Receitas/ })).toBeVisible()
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
    await page.getByRole('main').getByRole('button', { name: 'Ver como tabela' }).first().click()
    await expect(page.getByRole('main').getByRole('table').first()).toBeVisible()
    await page.waitForLoadState('networkidle')
    await axeCheck(page, `shell-chart-table-${theme}`)
  })
}

test('built app: boot JS under budget, Recharts only with a chart', async ({ page, workspace, mode }) => {
  test.skip(mode !== 'prod', 'prod project only')
  // the boot set as scripts/bundle/check.mjs counts it, from the manifest of the build being served:
  // the entry, its static imports, and what it imports dynamically at startup with their imports
  type Chunk = { file: string; imports?: string[]; dynamicImports?: string[] }
  const manifest = JSON.parse(await readFile(join(DIST_DIR, '.vite', 'manifest.json'), 'utf8')) as Record<string, Chunk>
  const boot = new Set<string>()
  const closure = (key: string) => {
    const c = manifest[key]
    if (!c || boot.has(c.file)) return
    boot.add(c.file)
    c.imports?.forEach(closure)
  }
  closure('index.html')
  manifest['index.html'].dynamicImports?.forEach(closure)
  expect([...boot].map((f) => f.replace(/-[\w-]+\.js$/, '')).sort()).toEqual(['assets/appBoot', 'assets/index'])

  // what the browser really fetches and runs: every boot file is requested on load, and its served size
  const served = new Map<string, Promise<number>>()
  page.on('response', (r) => {
    if (r.request().resourceType() !== 'script') return
    served.set(new URL(r.url()).pathname.slice(1), r.body().then((b) => b.length, () => 0))
  })
  await page.goto(`/?ws=${workspace.id}#definicoes`)
  await expect(page.getByRole('heading', { level: 1, name: /Definições/ })).toBeVisible()
  await page.waitForLoadState('networkidle')
  for (const f of boot) expect(served.has(f), f).toBe(true)
  const total = (await Promise.all([...boot].map((f) => served.get(f)!))).reduce((a, b) => a + b, 0)
  expect(total).toBeGreaterThan(100_000) // really measured
  expect(total).toBeLessThan(BUDGET)
  expect([...served.keys()].filter((p) => /\/recharts-/.test(p))).toEqual([])

  // Visão geral › Geral draws its rings in plain SVG (#201): no Recharts there; Ano has Recharts charts (#198), and
  // Recharts comes with them, in its own chunk, after the boot
  await page.getByRole('navigation', { name: 'Páginas' }).getByRole('link', { name: 'Visão geral' }).click()
  await expect(page.getByRole('region', { name: 'Património' }).locator('.dash-donut')).toBeVisible()
  expect([...served.keys()].filter((p) => /\/recharts-/.test(p))).toEqual([])
  await page.getByRole('navigation', { name: 'Secções de Visão geral' }).getByRole('link', { name: 'Ano' }).click()
  await expect(page.locator('main .recharts-surface').first()).toBeVisible()
  expect([...served.keys()].some((p) => /recharts-/.test(p))).toBe(true)
  for (const f of boot) expect(/recharts-/.test(f), f).toBe(false)
})

test('a page whose chunk fails to load: the shell stays, «Recarregar» downloads it again', async ({ page, workspace, mode }) => {
  test.skip(mode !== 'prod', 'chunk files exist in the build only')
  let fail = true
  await page.route(/\/assets\/Goals-[\w-]+\.js$/, (r) => (fail ? r.abort() : r.fallback()))
  await page.goto(`/?ws=${workspace.id}#dashboard`)
  await expect(page.getByRole('heading', { level: 1, name: /Visão geral/ })).toBeVisible()
  const nav = page.getByRole('navigation', { name: 'Páginas' })
  await nav.getByRole('link', { name: 'Planear' }).click()
  const alert = page.getByRole('main').getByRole('alert').filter({ hasText: 'Não foi possível mostrar esta página.' })
  await expect(alert).toBeVisible()
  await expect(nav.getByRole('link', { name: 'Planear' })).toHaveAttribute('aria-current', 'page') // shell still there
  fail = false
  await alert.getByRole('button', { name: 'Recarregar' }).click()
  await expect(alert).toHaveCount(0)
  await expect(page.getByRole('main').getByRole('heading', { level: 2 }).first()).toBeVisible()
  expect(page.url()).toContain('#planear') // retried in place, not by reloading the tab
})

test('a dialog whose chunk fails to load: the shell stays, «Recarregar» opens it', async ({ page, workspace, mode }) => {
  test.skip(mode !== 'prod', 'chunk files exist in the build only')
  let fail = true
  await page.route(/\/assets\/AddEntry-[\w-]+\.js$/, (r) => (fail ? r.abort() : r.fallback()))
  await page.goto(`/?ws=${workspace.id}#despesas`)
  await expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible()
  await page.getByRole('main').getByRole('button', { name: 'Adicionar despesa', exact: true }).click()
  const alert = page.getByRole('main').getByRole('alert').filter({ hasText: 'Não foi possível abrir esta janela.' })
  await expect(alert).toBeVisible()
  await expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Páginas' })).toBeVisible()
  fail = false
  await alert.getByRole('button', { name: 'Recarregar' }).click()
  await expect(page.getByRole('dialog', { name: 'Adicionar' })).toBeVisible()
})

test('no JS (blocked or failed): the static splash says so after a while, with a reload link', async ({ page, mode }) => {
  test.skip(mode !== 'prod', 'in dev the CSS itself comes through JS')
  await page.route((u) => /\/assets\/.*\.js$/.test(u.pathname), (r) => r.abort())
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('status')).toHaveText('A preparar a app…')
  const problem = page.getByRole('alert')
  await expect(problem).toBeHidden()  // not before the delay (20 s, splash.css)
  // jump the delay: the CSS animation that shows the message, run to its end
  await page.evaluate(() => document.getAnimations().forEach((a) => a.finish()))
  await expect(problem).toBeVisible()
  await expect(problem).toContainText('Não foi possível preparar a app. Recarrega a página para tentar outra vez.')
  await expect(problem.getByRole('link', { name: 'Recarregar' })).toBeVisible()
})
