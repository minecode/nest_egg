/**
 * Fixed positions in the top bar and the page header (#193; docs/design/redesign/painel/painel.md §3.5 and
 * §3.7, barra-topo.md §2 and §5; owner decisions 22, 23, 27 and 28).
 *
 * At 1280×650, 1536×730 and 1920×960, going through every page, section and detail page by clicking (as a
 * person does, so a shift during the transition is caught too):
 * - the persistent controls of the header (`[data-slot=fresh|undo|refresh|action]`) and every item of the
 *   top bar have one box per key (0.5 px); the h1 and «‹ Voltar» are compared by their x only;
 * - inside a page, every section tab keeps its box when the current section changes (bold width reserved);
 * - the Year (`[data-slot=year]`) has one box and is centred on the header (1 px);
 * - no gap wider than 16 px between neighbours in the right zone, nor in the bar's right group;
 * - no hidden element with a width in the header outside buttons (no empty places);
 * - the Tab order follows the visual order (bar left → right, then header left → centre → right).
 * Then: limited mode (worker engine, a synthetic file in memory: Desfazer, which works there, in the same box),
 * the «Por completar» counter with N > 0 and at 0 (nothing else in the bar moves), the panel (Esc gives the
 * focus back), and the «Adicionar» dialog of Visão geral (the kind selector and the button keep their boxes).
 * Synthetic data only: the harness workbook; in worker mode the e2e fixture file.
 */
import type { Page } from '@playwright/test'
import { expect, test } from '../fixtures/test'

const SIZES = [[1280, 650], [1536, 730], [1920, 960]] as const
const TOL = 0.5

type Box = { x: number; y: number; w: number; h: number }
type Snapshot = { route: string; boxes: Record<string, Box>; xs: Record<string, number>; year: { box: Box; head: Box } | null; tabs: Record<string, Box> }

/** Boxes of everything that must not move, keyed by what it is. */
async function snapshot(page: Page): Promise<Snapshot> {
  return page.evaluate(() => {
    const r = (el: Element) => { const b = el.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height } }
    const boxes: Record<string, { x: number; y: number; w: number; h: number }> = {}
    const xs: Record<string, number> = {}
    const head = document.querySelector('.page-head')!
    const back = head.querySelector('.page-back')
    for (const el of head.querySelectorAll('[data-slot]')) {
      const k = el.getAttribute('data-slot')!
      if (k !== 'title' && k !== 'year') boxes[`head:${k}`] = r(el)
    }
    // the left zone starts at one x: the h1 on the main pages, «‹ Voltar» on detail pages (only the start)
    xs.start = r(back ?? head.querySelector('[data-slot=title]')!).x
    const bar = document.querySelector('header.topbar')!
    boxes['bar:brand'] = r(bar.querySelector('.topbar-brand')!)
    for (const a of bar.querySelectorAll('.topnav-item')) boxes[`bar:nav:${a.textContent}`] = r(a)
    for (const [k, sel] of [['count', '.topbar-rec-count'], ['import', '.topbar-rec-import'], ['indicator', '.storage-pill'], ['download', '.topbar-download'], ['settings', '.topbar-settings']]) {
      const el = bar.querySelector(sel)
      if (el) boxes[`bar:${k}`] = r(el)
    }
    const tabs: Record<string, { x: number; y: number; w: number; h: number }> = {}
    for (const a of head.querySelectorAll('.subnav-item')) tabs[a.getAttribute('href')!] = r(a)
    const y = head.querySelector('[data-slot=year]')
    return { route: location.hash, boxes, xs, year: y ? { box: r(y), head: r(head) } : null, tabs }
  })
}

const same = (a: Box, b: Box) => Math.abs(a.x - b.x) <= TOL && Math.abs(a.y - b.y) <= TOL && Math.abs(a.w - b.w) <= TOL && Math.abs(a.h - b.h) <= TOL

/** Gaps between neighbours (in-flow, visible children) of a flex row, in px. */
async function gaps(page: Page, selector: string): Promise<number[]> {
  return page.evaluate((sel) => {
    const out: number[] = []
    for (const row of document.querySelectorAll(sel)) {
      const kids = [...row.children].map((c) => (c.classList.contains('ui-tooltip-anchor') ? c.firstElementChild ?? c : c))
        .filter((c) => getComputedStyle(c).position !== 'absolute' && c.getBoundingClientRect().width > 1)
        .map((c) => c.getBoundingClientRect())
      for (let i = 1; i < kids.length; i++) out.push(kids[i].left - kids[i - 1].right)
    }
    return out
  }, selector)
}

/** Elements hidden with a width in the header, outside buttons (an empty place left for something absent). */
async function emptyPlaces(page: Page): Promise<string[]> {
  return page.evaluate(() => [...document.querySelectorAll('.page-head *')].filter((el) => {
    if (el.closest('button, a')) return false
    const s = getComputedStyle(el)
    return (s.visibility === 'hidden' || s.opacity === '0') && el.getBoundingClientRect().width > 1
  }).map((el) => el.className.toString()))
}

/** The routes of the app, reached by clicking: [how to get there, the expected hash]. */
function routes(page: Page) {
  const nav = (name: string) => page.getByRole('navigation', { name: 'Páginas' }).getByRole('link', { name, exact: true })
  const sections = (title: string, name: string) => page.getByRole('navigation', { name: `Secções de ${title}` }).getByRole('link', { name })
  const list: [string, () => Promise<void>][] = []
  const add = (label: string, click: () => Promise<void>) => list.push([label, click])
  add('Visão geral', () => nav('Visão geral').click())
  add('Visão geral › Ano', () => sections('Visão geral', 'Ano').click())
  // the detail page «Comparar períodos» (#198), from Ano; «‹ Visão geral» goes back to Ano
  add('Comparar períodos', () => page.getByRole('main').getByRole('link', { name: 'Comparar períodos' }).click())
  add('‹ Visão geral (Ano)', () => page.locator('.page-back').click())
  add('Visão geral › Geral', () => sections('Visão geral', 'Geral').click())
  // the detail page of the net worth (#197): «‹ Voltar» starts the left zone at the same x
  add('Evolução do património', () => page.getByRole('main').getByRole('link', { name: 'Ver evolução' }).click())
  add('‹ Visão geral', () => page.locator('.page-back').click())
  add('Despesas', () => nav('Despesas').click())
  add('Despesas › Por categoria', () => sections('Despesas', 'Por categoria').click())
  // the detail page «Todas as categorias» (#221); «‹ Despesas» goes back to Por categoria
  add('Todas as categorias', () => page.getByRole('main').getByRole('link', { name: 'Ver todas' }).click())
  add('‹ Despesas', () => page.locator('.page-back').click())
  add('Despesas › Mês a mês', () => sections('Despesas', 'Mês a mês').click())
  add('Receitas', () => nav('Receitas').click())
  for (const s of ['Vencimentos', 'Outras receitas', 'IRS', 'Resumo']) add(`Receitas › ${s}`, () => sections('Receitas', s).click())
  add('Contas', () => nav('Contas').click())
  add('Planear', () => nav('Planear').click())
  for (const s of [/^Simular/, /^Autonomia/, 'Objetivos'] as const) add(`Planear › ${s}`, () => sections('Planear', s as string).click())
  add('Importar extrato', () => page.getByRole('banner').getByRole('link', { name: 'Importar extrato' }).click())
  add('‹ Voltar', () => page.locator('.page-back').click())
  add('Definições', () => page.getByRole('banner').getByRole('link', { name: 'Definições' }).click())
  for (const s of ['Pessoas', 'Aparência']) add(`Definições › ${s}`, () => sections('Definições', s).click())
  return list
}

async function settle(page: Page) {
  await expect(page.locator('.page-head [data-slot=fresh]')).toBeVisible()
  // the page has its data (no busy region, no skeleton) and its fonts
  await expect(page.locator('main [aria-busy="true"]')).toHaveCount(0)
  await page.evaluate(() => document.fonts.ready)
  // nothing is moving any more (reduced motion: no transitions; a late layout shift would show here);
  // spinners and other endless animations are left out
  await page.waitForFunction(() => document.getAnimations().every((a) =>
    a.playState !== 'running' || a.effect?.getComputedTiming().iterations === Infinity))
}

/** Visits every route by clicking and checks the boxes, gaps and empty places on each. */
async function walk(page: Page, label: string) {
  const seen: Record<string, { box: Box; at: string }> = {}
  const seenX: Record<string, { x: number; at: string }> = {}
  const tabsByPage: Record<string, { box: Box; at: string }> = {}
  let yearBox: { box: Box; at: string } | null = null
  const problems: string[] = []
  for (const [name, click] of routes(page)) {
    await click()
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await settle(page)
    const s = await snapshot(page)
    for (const [k, b] of Object.entries(s.boxes)) {
      const prev = seen[k]
      if (!prev) seen[k] = { box: b, at: name }
      else if (!same(prev.box, b)) problems.push(`${k} moved: ${prev.at} ${JSON.stringify(prev.box)} → ${name} ${JSON.stringify(b)}`)
    }
    for (const [k, x] of Object.entries(s.xs)) {
      const prev = seenX[k]
      if (!prev) seenX[k] = { x, at: name }
      else if (Math.abs(prev.x - x) > TOL) problems.push(`${k} x moved: ${prev.at} ${prev.x} → ${name} ${x}`)
    }
    for (const [href, b] of Object.entries(s.tabs)) {
      const prev = tabsByPage[href]
      if (!prev) tabsByPage[href] = { box: b, at: name }
      else if (!same(prev.box, b)) problems.push(`tab ${href} moved: ${prev.at} → ${name}`)
    }
    if (s.year) {
      if (!yearBox) yearBox = { box: s.year.box, at: name }
      else if (!same(yearBox.box, s.year.box)) problems.push(`year moved: ${yearBox.at} → ${name}`)
      const centre = s.year.box.x + s.year.box.w / 2, headCentre = s.year.head.x + s.year.head.w / 2
      if (Math.abs(centre - headCentre) > 1) problems.push(`year not centred on ${name}: ${centre} vs ${headCentre}`)
    }
    for (const g of [...await gaps(page, '.page-head__right'), ...await gaps(page, '.topbar-end')]) {
      if (g > 16.5) problems.push(`gap of ${g} px on ${name}`)
    }
    const empty = await emptyPlaces(page)
    if (empty.length) problems.push(`empty places on ${name}: ${empty.join(', ')}`)
    // nothing in the header or the bar overflows (no horizontal scroll either)
    const over = await page.evaluate(() => ({
      doc: document.documentElement.scrollWidth - innerWidth,
      left: [...document.querySelectorAll('.page-head__left')].map((e) => e.scrollWidth - e.clientWidth)[0] ?? 0,
    }))
    if (over.doc > 0 || over.left > 0) problems.push(`overflow on ${name}: ${JSON.stringify(over)}`)
  }
  expect(problems, label).toEqual([])
  expect(yearBox, 'the year showed somewhere').not.toBeNull()
}

/** The Tab order, from the top of the page into the header: x never goes back inside the bar nor inside
 *  the header, and the bar comes first. */
async function tabOrderIsVisual(page: Page) {
  // from the start of the document (a fresh load: nothing focused yet)
  const stops: { zone: string; x: number; name: string }[] = []
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press('Tab')
    const s = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement
      const zone = el.closest('header.topbar') ? 'bar' : el.closest('.page-head') ? 'head' : el.classList.contains('skip-link') ? 'skip' : 'other'
      return { zone, x: el.getBoundingClientRect().x, name: el.getAttribute('aria-label') ?? el.textContent?.trim() ?? '' }
    })
    if (s.zone === 'other') break
    stops.push(s)
  }
  const zones = stops.map((s) => s.zone).filter((z, i, a) => z !== a[i - 1])
  expect(zones).toEqual(['skip', 'bar', 'head'])
  for (const zone of ['bar', 'head']) {
    const xs = stops.filter((s) => s.zone === zone).map((s) => s.x)
    expect(xs, `${zone}: ${stops.filter((s) => s.zone === zone).map((s) => s.name).join(' → ')}`).toEqual([...xs].sort((a, b) => a - b))
  }
}

test.describe('header and top bar: fixed positions (dev harness)', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('financial-tool:motion', 'reduced'))
  })

  for (const [w, h] of SIZES) {
    test(`${w}×${h}: persistent controls and bar items keep one box on every page, section and detail page`, async ({ page, workspace }) => {
      test.setTimeout(120_000)
      await page.setViewportSize({ width: w, height: h })
      await page.goto(`/?ws=${workspace.id}#dashboard`)
      await settle(page)
      await expect(page.locator('.topbar-rec-count')).toBeVisible() // the synthetic workbook has entries to complete
      await walk(page, `${w}×${h}`)
    })

    test(`${w}×${h}: the Tab order is the visual order`, async ({ page, workspace }) => {
      for (const hash of ['despesas', 'dashboard/ano', 'extrato']) {
        await page.setViewportSize({ width: w, height: h })
        await page.goto(`/?ws=${workspace.id}#${hash}`)
        await page.reload() // a real load: the Tab starts at the top of the document
        await settle(page)
        await tabOrderIsVisual(page)
      }
    })
  }

  test('the counter with N and at 0: nothing else in the bar moves; the panel opens and Esc gives the focus back', async ({ page, workspace }) => {
    await page.setViewportSize({ width: 1280, height: 650 })
    await page.goto(`/?ws=${workspace.id}#contas`)
    await settle(page)
    const counter = page.locator('.topbar-rec-count')
    await expect(counter).toHaveAccessibleName(/^Por completar · \d+: .+ por completar em \d{4}$/)
    const withN = (await snapshot(page)).boxes
    await counter.click()
    const panel = page.getByRole('dialog', { name: 'Por completar' })
    await expect(panel).toBeVisible()
    await expect(panel.getByRole('button', { name: 'Fechar' })).toBeFocused()
    // modal over a blurred page (#206): the page is inert and does not reflow; the top bar stays usable
    await expect(panel).toHaveAttribute('aria-modal', 'true')
    await expect(page.getByRole('main', { includeHidden: true })).toHaveAttribute('inert', '')
    await expect(page.locator('.topbar')).not.toHaveAttribute('inert')
    await expect(page.locator('.ui-side-panel-scrim')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(panel).toBeHidden()
    await expect(counter).toBeFocused()

    // everything complete: the API answers rewritten so nothing lacks a description or a category
    await page.route(/\/api\/w\/[^/]+\/(expenses\/\d+|income\/\d+|income-history)$/, async (route) => {
      const res = await route.fetch()
      const body = await res.json()
      for (const r of body.rows ?? []) for (const c of Object.values(r.months ?? {}) as { items?: { note: string | null }[] }[]) for (const i of c?.items ?? []) i.note ||= 'nota'
      for (const i of body.items ?? []) { i.category ||= 'Outras'; i.description ||= 'Descrição' }
      for (const s of body.payslips ?? []) for (const x of s.extra_items ?? []) x.note ||= 'nota'
      await route.fulfill({ response: res, json: body })
    })
    await page.reload()
    await settle(page)
    await expect(page.locator('.topbar-rec-import')).toBeVisible()
    await expect(counter).toHaveCount(0)
    const atZero = (await snapshot(page)).boxes
    const { 'bar:count': _gone, ...rest } = withN
    for (const [k, b] of Object.entries(rest)) expect(same(atZero[k], b), `${k} moved when the counter went to 0`).toBe(true)
  })

  test('«Adicionar» of Visão geral: the kind selector and the button keep their boxes across kinds', async ({ page, workspace }) => {
    for (const [w, h] of [[1280, 650], [1920, 960]] as const) {
      await page.setViewportSize({ width: w, height: h })
      await page.goto(`/?ws=${workspace.id}#dashboard`)
      await settle(page)
      await page.getByRole('main').getByRole('button', { name: 'Adicionar' }).click()
      const dialog = page.getByRole('dialog', { name: 'Adicionar' })
      await expect(dialog).toBeVisible()
      const kinds = dialog.getByRole('radiogroup').first() // the kinds (the Vencimento form has its own)
      const boxes: Record<string, Box[]> = { kinds: [], submit: [], card: [] }
      for (const k of ['Despesa', 'Vencimento', 'Outra receita', 'Acontecimento']) {
        await kinds.getByRole('radio', { name: k }).click()
        const submit = dialog.locator('.form-actions [type=submit]')
        await expect(submit).toBeVisible()
        await page.waitForFunction(() => document.getAnimations().every((a) =>
          a.playState !== 'running' || a.effect?.getComputedTiming().iterations === Infinity))
        const [kb, sb, cb] = await Promise.all([kinds.boundingBox(), submit.boundingBox(), dialog.locator('.ui-dialog__card').boundingBox()])
        boxes.kinds.push({ x: kb!.x, y: kb!.y, w: kb!.width, h: kb!.height })
        boxes.submit.push({ x: sb!.x + sb!.width, y: sb!.y + sb!.height, w: 0, h: 0 }) // its right and bottom edge (labels differ)
        boxes.card.push({ x: cb!.x, y: cb!.y, w: cb!.width, h: cb!.height })
      }
      for (const [k, list] of Object.entries(boxes)) {
        for (const b of list) expect(same(b, list[0]), `${w}×${h} ${k}: ${JSON.stringify(list)}`).toBe(true)
      }
      await page.keyboard.press('Escape')
    }
  })
})

test.describe('header and top bar: fixed positions in limited mode (worker engine)', () => {
  test.skip(({ mode }) => mode !== 'dev', 'dev project only (the engine files come from public/engine)')

  test('the persistent controls keep one box; Desfazer works there (backups in memory) and keeps its box', async ({ page, syntheticXlsx }) => {
    test.setTimeout(240_000)
    await page.addInitScript(() => localStorage.setItem('financial-tool:motion', 'reduced'))
    await page.setViewportSize({ width: 1280, height: 650 })
    await page.goto('/?engine=worker&storage=limited#dashboard')
    await page.getByRole('button', { name: 'Continuar em modo limitado' }).click({ timeout: 60_000 })
    await page.getByLabel('Abrir ficheiro de dados').setInputFiles({ name: 'data.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: syntheticXlsx })
    await expect(page.getByRole('heading', { level: 1, name: /Visão geral/ })).toBeVisible({ timeout: 60_000 })
    const undo = page.locator('.page-head [data-slot=undo]')
    await expect(undo).not.toHaveAttribute('aria-disabled', /.*/)
    await expect(page.locator('.page-head [data-slot=fresh] .page-fresh-long')).toHaveText(/^Ficheiro aberto às \d\d:\d\d$/)
    for (const [w, h] of SIZES) {
      await page.setViewportSize({ width: w, height: h })
      await walk(page, `limited ${w}×${h}`)
    }
    // the bar never overflows with «Descarregar ficheiro» (icon only below 2400 px, with its text from there)
    for (const w of [1100, 1279, 1439, 1699, 1700, 1919, 1920, 2399, 2400, 2560]) {
      await page.setViewportSize({ width: w, height: 800 })
      const o = await page.evaluate(() => {
        const bar = document.querySelector('header.topbar')!
        const end = bar.querySelector('.topbar-end')!
        const nav = bar.querySelector('.topnav')!.getBoundingClientRect()
        const first = end.querySelector('.topbar-rec')!.getBoundingClientRect()
        const kids = [...end.children].map((c) => c.getBoundingClientRect())
        const overlap = kids.slice(1).some((k, i) => k.left < kids[i].right - 0.5)
        return { doc: document.documentElement.scrollWidth - innerWidth, end: end.scrollWidth - end.clientWidth, room: first.left - nav.right, overlap }
      })
      expect(o.doc, `${w}`).toBe(0)
      expect(o.end, `${w}`).toBeLessThanOrEqual(0)
      expect(o.overlap, `${w}: items of the bar's right group overlap`).toBe(false)
      expect(o.room, `${w}: room between the pages and the bar's right group`).toBeGreaterThanOrEqual(8)
    }
  })
})
