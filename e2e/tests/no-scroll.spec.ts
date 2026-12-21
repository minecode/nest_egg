/**
 * The no-scroll guarantee of the main pages (painel.md §2, §3 and §12, decisions 2 and 8; #197).
 *
 * Visão geral › Geral, on the viewport matrix of §2 in both themes, with the synthetic workbook plus a
 * long list of goals (so the goals card has to paginate):
 * - the document does not scroll: `scrollHeight ≤ innerHeight`, and never sideways;
 * - nothing is cut inside the grid: no card, card body or list holds more than it shows (the lists
 *   paginate by the measured height instead);
 * - the three P1 numbers of the top row are on screen;
 * - axe (serious and critical) at the smallest and the home-screen sizes.
 * Then the side panel (non-modal, decision 36): the page still does not scroll, the Disponível stays visible
 * and usable, nothing focusable hides under the panel (WCAG 2.4.11), Esc gives the focus back; and the
 * detail page «Evolução do património», which may scroll, with «‹ Visão geral».
 * Synthetic data only.
 */
import type { Page } from '@playwright/test'
import { expect, test } from '../fixtures/test'
import { API_URL } from '../fixtures/paths'

const SIZES = [[1280, 650], [1366, 657], [1536, 730], [1440, 790], [1920, 960], [2560, 1300]] as const
const AXE_AT = new Set(['1280×650', '1920×960'])

/** A dozen goals, invented: some late, some on time, one without… enough to need more than one page. */
const GOALS = Array.from({ length: 12 }, (_, i) => ({
  name: `Objetivo de teste ${i + 1}`, value: 5000 * (i + 1) + 1000, when: `${2027 + (i % 4)}-${String((i % 12) + 1).padStart(2, '0')}`,
  metric: (['total', 'poupanca', 'disponivel', 'investimento'] as const)[i % 4],
}))

/** #201: Disponível's end-of-month forecast, Património's ring with its legend and its table in the ring's place,
 *  Autonomia's interval, Receitas without the aggregate badge; nothing cut. */
async function checkCards201(page: Page, label: string) {
  const disp = page.getByRole('region', { name: 'Disponível agora' })
  const end = disp.locator('.dash-end')
  await expect(end).toHaveAttribute('aria-label', /^Disponível previsto no final de \S+: (cerca de .+|sem previsão)$/)
  // one of the two forms shows: the month's name, or «do mês» in the compact density
  await expect(end.locator('.dash-end__line > span:visible')).toHaveText(/^(Previsão de −?[\d\s]+,\d\d\s€ no final (de \S+|do mês)|Sem previsão para o final (de \S+|do mês))$/)
  await expect(end.locator('.dash-end__change')).toHaveText(/^((mais|menos) [\d\s]+,\d\d\s€ do que hoje|As receitas que faltam não chegam para as despesas previstas do mês\.|Ainda não há despesa prevista\.)$/)
  const nw = page.getByRole('region', { name: 'Património' })
  // the ring drawn in plain SVG (shows with the card) and its legend; no table toggle (owner, 2026-12-18)
  await expect(nw.locator('.dash-donut')).toBeVisible()
  await expect(nw.getByRole('list', { name: 'Onde está o património' }).getByRole('listitem').first()).toBeVisible()
  await expect(nw.getByRole('button', { name: 'Ver como tabela' })).toHaveCount(0)
  const auto = page.getByRole('region', { name: 'Autonomia' })
  await expect(auto.locator('.dash-range__text')).toHaveText(/^(entre \d+ e \d+ (mês|meses)(, conforme as despesas variam)?|Não muda com a variação das despesas\.|Ainda não há 6 meses de despesas para mostrar a variação\.)$/)
  // no aggregate badge in Receitas (#201)
  await expect(page.getByRole('region', { name: 'Receitas mensais' }).locator('.ui-badge')).toHaveCount(0)
}

async function settle(page: Page) {
  await expect(page.locator('.page-head [data-slot=fresh]')).toBeVisible()
  await expect(page.locator('main [aria-busy="true"]')).toHaveCount(0)
  await page.evaluate(() => document.fonts.ready)
  await page.waitForFunction(() => document.getAnimations().every((a) =>
    a.playState !== 'running' || a.effect?.getComputedTiming().iterations === Infinity))
}

/** Scroll of the document and anything cut inside the grid (with a 1 px slack for fractional rows). */
async function overflow(page: Page) {
  return page.evaluate(() => {
    const doc = document.scrollingElement!
    const cut = [...document.querySelectorAll<HTMLElement>('.dash-card, .dash-card__body, .dash-list__rows, .dash-card__head')]
      .filter((el) => el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1)
      .map((el) => `${el.closest('.dash-card')?.querySelector('h2')?.textContent} ${el.className}: ${el.scrollWidth}×${el.scrollHeight} in ${el.clientWidth}×${el.clientHeight}`)
    return { height: doc.scrollHeight, inner: innerHeight, width: doc.scrollWidth, innerW: innerWidth, cut }
  })
}

test.describe('Visão geral › Geral: no scroll on the viewport matrix (painel.md §2)', () => {
  test.beforeEach(async ({ page, request, workspace }) => {
    await page.addInitScript(() => localStorage.setItem('financial-tool:motion', 'reduced'))
    for (const g of GOALS) {
      const res = await request.post(`${API_URL}/api/w/${workspace.id}/goals`, { data: g })
      expect(res.ok(), `add goal: HTTP ${res.status()}`).toBeTruthy()
    }
  })

  for (const theme of ['light', 'dark'] as const) {
    test(`${theme}: fits every window of the matrix without scroll, nothing cut, the P1 numbers on screen`, async ({ page, workspace, axeCheck }) => {
      test.setTimeout(120_000)
      await page.addInitScript((t) => localStorage.setItem('financial-tool:theme', t), theme)
      for (const [w, h] of SIZES) {
        const label = `${w}×${h}`
        await page.setViewportSize({ width: w, height: h })
        await page.goto(`/?ws=${workspace.id}#dashboard`)
        await page.reload() // a fresh page at each size (the same address would keep the goals on page 2)
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
        await expect(page.getByRole('heading', { level: 1, name: 'Visão geral' })).toBeVisible()
        await settle(page)
        const o = await overflow(page)
        expect(o.height, `${label}: the page scrolls vertically`).toBeLessThanOrEqual(o.inner)
        expect(o.width, `${label}: the page scrolls sideways`).toBeLessThanOrEqual(o.innerW)
        expect(o.cut, `${label}: content cut inside the grid`).toEqual([])
        for (const name of ['Disponível agora', 'Património', 'Despesas mensais']) {
          const num = page.getByRole('region', { name }).locator('.dash-num').first()
          await expect(num, `${label}: ${name}`).toBeInViewport({ ratio: 1 })
        }
        // the goals do not fit at once: the card paginates (never a fixed number of rows)
        const goals = page.getByRole('region', { name: 'Objetivos' })
        await expect(goals.locator('.dash-pager__range')).toHaveText(/^Linhas 1–\d+ de 12$/)
        await goals.getByRole('button', { name: 'Página seguinte' }).click()
        await expect(goals.locator('.dash-pager__range')).toHaveText(/^Linhas \d+–\d+ de 12$/)
        expect((await overflow(page)).cut, `${label}: second page of goals`).toEqual([])
        await checkCards201(page, label)
        if (AXE_AT.has(label)) await axeCheck(page, `dashboard-geral-${theme}-${label}`)
      }
    })
  }

  for (const variant of ['acima', 'abaixo'] as const) {
    test(`long values with cents (#200) still fit every window of the matrix: 123 456,78 € and up (month ${variant})`, async ({ page, workspace }) => {
      test.setTimeout(120_000)
      // the engine's answers rewritten with long amounts (synthetic, invented): Disponível 123 456,78 €,
      // Património 1 234 567,89 €, the month's income 12 345,67 € of 23 456,78 €, and 23 456,78 € of
      // extraordinary spending in the month card. «acima»: 12 345,67 € regular. «abaixo»: 1,23 € regular, so
      // the card also lists the categories furthest above and below (up to 3 each, the tallest card)
      const regular = variant === 'acima' ? 12345.67 : 1.23
      await page.route(/\/api\/w\/[^/]+\/(timeline|analytics|summary\/\d+)$/, async (route) => {
        const res = await route.fetch()
        const body = await res.json()
        for (const r of body.rows ?? []) if (!r.is_future) { r.available = 123456.78; r.total = 1234567.89; r.savings = 98765.43 }
        // the month's total is compared with the Sumário's forecast (ADR-0006): «abaixo» needs a forecast above it, and
        // a category whose own forecast (the mean of the 12 months before: decision 13) is far above this month's
        // spending, past max(10 €, 5 % of the forecast), for a row «abaixo»
        if (variant === 'abaixo') for (const r of body.rows ?? []) r.expenses_forecast = 99999.99
        for (const m of body.months ?? []) {
          if (m.is_current) { m.expenses_regular = regular; m.expenses_temporary = 23456.78; m.by_category['temporaria|Obras grandes'] = 23456.78 }
          else if (variant === 'abaixo' && m.by_category && !m.is_future) m.by_category['regular|Renda da casa grande'] = 99000
          if ('income_by_person' in m) { m.income = 12345.67; m.income_expected = 23456.78 }
        }
        await route.fulfill({ response: res, json: body })
      })
      for (const [w, h] of SIZES) {
        const label = `${w}×${h} ${variant}`
        await page.setViewportSize({ width: w, height: h })
        await page.goto(`/?ws=${workspace.id}#dashboard`)
        await page.reload()
        await settle(page)
        await expect(page.getByRole('region', { name: 'Disponível agora' }).locator('.sr-only').first()).toHaveText(/^123\s456,78\s€$/)
        await checkCards201(page, label)
        const month = page.getByRole('region', { name: 'Despesas mensais' })
        // option B (cartao-mes.md): «Despesas regulares» and «Total», the same size; the comparison box at the side
        const reg = month.locator('.dash-month__sum > div').filter({ hasText: 'Despesas regulares' })
        const tot = month.locator('.dash-month__sum > div').filter({ hasText: /^Total/ })
        await expect(tot.locator('.ui-money .sr-only')).toHaveText(variant === 'acima' ? /^35\s802,45\s€$/ : /^23\s458,01\s€$/)
        await expect(reg.locator('.ui-money .sr-only')).toHaveText(variant === 'acima' ? /^12\s345,67\s€$/ : /^1,23\s€$/)
        await expect(reg.locator('.dash-month__extra')).toHaveText(/^\+ 23\s456,78\s€ de despesas extraordinárias$/)
        expect(await reg.locator('.dash-num').evaluate((e) => getComputedStyle(e).fontSize), `${label}: the two numbers at one size`)
          .toBe(await tot.locator('.dash-num').evaluate((e) => getComputedStyle(e).fontSize))
        await expect(month.locator('.dash-month__cmp .dash-state')).toHaveText(variant === 'acima' ? /^[\d\s,]+\s€ acima do previsto$/ : /^[\d\s,]+\s€ abaixo do previsto$/)
        if (variant === 'abaixo') await expect(month.getByRole('list', { name: 'Categorias mais afastadas do previsto' }).getByText('abaixo').first()).toBeVisible()
        const o = await overflow(page)
        expect(o.height, `${label}: the page scrolls vertically`).toBeLessThanOrEqual(o.inner)
        expect(o.width, `${label}: the page scrolls sideways`).toBeLessThanOrEqual(o.innerW)
        expect(o.cut, `${label}: content cut inside the grid`).toEqual([])
      }
    })
  }

  test('the month card (option B): nothing moves across its states, at 1280×650 and 1920×960', async ({ page, workspace }) => {
    test.setTimeout(120_000)
    // «acima» with extraordinary spending, «abaixo» without, and no forecast («Sem previsão», ADR-0006 decision 13): synthetic answers
    let state: 'acima' | 'abaixo' | 'none' = 'acima'
    await page.route(/\/api\/w\/[^/]+\/timeline$/, async (route) => {
      const res = await route.fetch()
      const body = await res.json()
      if (state === 'none') for (const r of body.rows) r.expenses_forecast = null
      await route.fulfill({ response: res, json: body })
    })
    await page.route(/\/api\/w\/[^/]+\/analytics$/, async (route) => {
      const res = await route.fetch()
      const body = await res.json()
      const cur = body.months.find((m: { is_current: boolean }) => m.is_current)
      if (state === 'none') body.months = [cur]
      cur.expenses_regular = state === 'abaixo' ? 1.23 : 99999.99
      cur.expenses_temporary = state === 'acima' ? 410 : 0
      if (state === 'acima') cur.by_category['temporaria|Obras'] = 410
      else for (const k of Object.keys(cur.by_category)) if (k.startsWith('temporaria|')) delete cur.by_category[k]
      await route.fulfill({ response: res, json: body })
    })
    const parts = ['.dash-month__label', '.dash-num', '.dash-month__extra', '.dash-month__cmp-title', '.dash-month__cmp .dash-state', '.dash-pace', '.dash-month__why']
    for (const [w, h] of [[1280, 650], [1920, 960]] as const) {
      await page.setViewportSize({ width: w, height: h })
      const seen: Record<string, number[]> = {}
      for (const s of ['acima', 'abaixo', 'none'] as const) {
        state = s
        await page.goto(`/?ws=${workspace.id}#dashboard`)
        await page.reload()
        await settle(page)
        const month = page.getByRole('region', { name: 'Despesas mensais' })
        await expect(month.locator('.dash-month__cmp .dash-state')).toHaveText({ acima: /^[\d\s,]+\s€ acima do previsto$/, abaixo: /^[\d\s,]+\s€ abaixo do previsto$/, none: 'Sem previsão' }[s])
        await expect(month.locator('.dash-month__extra')).toHaveText(s === 'acima' ? /^\+ 410,00\s€ de despesas extraordinárias$/ : /^\+ 0,00\s€ de despesas extraordinárias$/)
        if (s === 'none') {
          // no other estimate anywhere it would count: the Autonomia card and the Disponível say «Sem previsão» too
          await expect(month.locator('.dash-month__why')).toHaveText('Ainda não há despesa prevista para comparar.')
          await expect(page.getByRole('region', { name: 'Autonomia' }).locator('.dash-state')).toHaveText('Sem previsão')
          await expect(page.getByRole('region', { name: 'Disponível agora' }).locator('.dash-end__change')).toHaveText('Ainda não há despesa prevista.')
        }
        for (const sel of parts) {
          const tops = await month.locator(sel).evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top * 2) / 2))
          if (!seen[sel]) seen[sel] = tops
          else expect(tops, `${w}×${h} ${sel} moved in state ${s}`).toEqual(seen[sel])
        }
        const o = await overflow(page)
        expect(o.cut, `${w}×${h} ${s}: content cut inside the grid`).toEqual([])
      }
    }
  })

  test('Objetivos without goals (#201): the icon and «Adicionar objetivo» fit; it opens Planear › Objetivos with the form and the focus in it', async ({ page, workspace }) => {
    await page.route(/\/api\/w\/[^/]+\/goals$/, (route) => route.fulfill({ json: { goals: [] } }))
    for (const [w, h] of [[1280, 650], [1920, 960]] as const) {
      await page.setViewportSize({ width: w, height: h })
      await page.goto(`/?ws=${workspace.id}#dashboard`)
      await page.reload()
      await settle(page)
      const goals = page.getByRole('region', { name: 'Objetivos' })
      await expect(goals.getByText('Ainda não há objetivos.')).toBeVisible()
      const add = goals.getByRole('link', { name: 'Adicionar objetivo' })
      await expect(add).toBeInViewport({ ratio: 1 })
      await expect(add).toHaveAttribute('href', '#planear/objetivos/novo')
      expect((await overflow(page)).cut, `${w}×${h}`).toEqual([])
    }
    await page.getByRole('region', { name: 'Objetivos' }).getByRole('link', { name: 'Adicionar objetivo' }).click()
    await expect(page.getByRole('heading', { level: 1, name: /Planear/ })).toBeVisible()
    await expect(page.getByRole('textbox', { name: 'Nome' })).toBeFocused()
    // the address is #planear: «Voltar» or a reload does not open the form again
    await expect(page).toHaveURL(/#planear$/)
    await page.reload()
    await expect(page.getByRole('button', { name: 'Adicionar objetivo' })).toBeVisible()
    await expect(page.getByRole('textbox', { name: 'Nome' })).toHaveCount(0)
    // the address itself opens it too: on a fresh load, and as a hash change in the open app
    const fresh = await page.context().newPage()
    await fresh.goto(`/?ws=${workspace.id}#planear/objetivos/novo`)
    await expect(fresh.getByRole('textbox', { name: 'Nome' })).toBeFocused()
    await expect(fresh).toHaveURL(/#planear$/)
    await fresh.close()
    await page.goto(`/?ws=${workspace.id}#dashboard`)
    await settle(page)
    await page.evaluate(() => { location.hash = '#planear/objetivos/novo' })
    await expect(page.getByRole('textbox', { name: 'Nome' })).toBeFocused()
    await expect(page).toHaveURL(/#planear$/)
  })

  for (const theme of ['light', 'dark'] as const) {
    test(`${theme}: the Disponível above its limit (#216): the alert fits every window, in the change's place`, async ({ page, request, workspace }) => {
      test.setTimeout(120_000)
      // a limit far below the Disponível (the current format has no automatic transfer, #212)
      expect((await request.put(`${API_URL}/api/w/${workspace.id}/savings-rule`, { data: { limit: 1 } })).ok()).toBeTruthy()
      await page.addInitScript((t) => localStorage.setItem('financial-tool:theme', t), theme)
      for (const [w, h] of SIZES) {
        const label = `${w}×${h} ${theme}`
        await page.setViewportSize({ width: w, height: h })
        await page.goto(`/?ws=${workspace.id}#dashboard`)
        await page.reload()
        await settle(page)
        const disp = page.getByRole('region', { name: 'Disponível agora' })
        const alert = disp.locator('.dash-limit')
        // the full sentence; in the compact density (up to 759 px high) its short form, and the forecast's change yields
        await expect(alert.locator('span:visible')).toHaveText(h < 760
          ? /^Tens [\d\s]+,\d\d\s€ acima do limite\. Podes passar para a poupança\.$/
          : /^Tens [\d\s]+,\d\d\s€ acima do limite de 1,00\s€ no Disponível\. Podes passar para a poupança\.$/)
        await expect(disp.locator('.dash-end__change'), label).toBeVisible({ visible: h >= 760 })
        await expect(alert.locator('.ui-icon'), `${label}: an icon, never the colour alone`).toBeVisible()
        await expect(alert, label).toBeInViewport({ ratio: 1 })
        await expect(disp.getByText(/desde o início do mês$/)).toHaveCount(0)
        await expect(disp.locator('.dash-num').first(), label).toBeInViewport({ ratio: 1 })
        await expect(disp.locator('.dash-end'), label).toBeInViewport({ ratio: 1 })
        const o = await overflow(page)
        expect(o.height, `${label}: the page scrolls vertically`).toBeLessThanOrEqual(o.inner)
        expect(o.width, `${label}: the page scrolls sideways`).toBeLessThanOrEqual(o.innerW)
        expect(o.cut, `${label}: content cut inside the grid`).toEqual([])
      }
    })
  }

  test('the side panel (#206): full content height, the page blurred, inert and not reflowed, Tab kept inside, as wide as its content', async ({ page, workspace }) => {
    for (const [w, h] of [[1280, 650], [1920, 960]] as const) {
      await page.setViewportSize({ width: w, height: h })
      await page.goto(`/?ws=${workspace.id}#dashboard`)
      await settle(page)
      const grid = page.locator('.dash')
      const before = await grid.boundingBox()
      const open = page.getByRole('button', { name: 'Ver categorias e últimas despesas' })
      await open.click()
      const panel = page.getByRole('dialog', { name: /até agora$/ })
      await expect(panel).toBeVisible()
      await expect(panel).toHaveAttribute('aria-modal', 'true')
      await expect(panel.getByRole('button', { name: 'Fechar' })).toBeFocused()
      // the full height of the content area: from under the top bar to the bottom margin
      const geo = await page.evaluate(() => {
        const p = document.querySelector('.ui-side-panel')!.getBoundingClientRect()
        const bar = document.querySelector('.topbar')!.getBoundingClientRect()
        const body = document.querySelector('.ui-side-panel__body')!
        const scrim = getComputedStyle(document.querySelector('.ui-side-panel-scrim')!)
        return { top: p.top, barBottom: bar.bottom, bottom: p.bottom, left: p.left, right: p.right, inner: innerHeight, width: innerWidth,
          sideways: body.scrollWidth - body.clientWidth, blur: scrim.backdropFilter }
      })
      expect(geo.top).toBeGreaterThanOrEqual(geo.barBottom - 1)
      expect(geo.top - geo.barBottom).toBeLessThanOrEqual(24)
      expect(geo.inner - geo.bottom).toBeLessThanOrEqual(24)
      expect(geo.left).toBeGreaterThanOrEqual(0)
      expect(geo.right).toBeLessThanOrEqual(geo.width)
      expect(geo.sideways, `${w}×${h}: no sideways scroll in the panel`).toBeLessThanOrEqual(0)
      expect(geo.blur).toMatch(/blur\(/)
      // the page behind: inert, not reflowed; the top bar stays usable; no page scroll
      await expect(page.getByRole('main', { includeHidden: true })).toHaveAttribute('inert', '')
      await expect(page.locator('.topbar')).not.toHaveAttribute('inert')
      expect(await grid.boundingBox()).toEqual(before)
      const o = await overflow(page)
      expect(o.height).toBeLessThanOrEqual(o.inner)
      // Tab stays in the panel
      for (let i = 0; i < 12; i++) {
        await page.keyboard.press('Tab')
        expect(await page.evaluate(() => !!document.activeElement?.closest('.ui-side-panel')), `Tab ${i + 1} inside`).toBe(true)
      }
      // a click on the blurred background closes it; the focus goes back to the opener and nothing stays inert
      await page.mouse.click(40, geo.inner - 40)
      await expect(panel).toBeHidden()
      await expect(open).toBeFocused()
      await expect(page.getByRole('main')).not.toHaveAttribute('inert')
      // Esc closes too
      await open.click()
      await expect(panel).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(panel).toBeHidden()
      await expect(open).toBeFocused()
      // the page's own panel, then the top bar's «Por completar» (the top bar stays usable): one at a time
      await page.getByRole('region', { name: 'Disponível agora' }).getByRole('button', { name: 'Ver últimos meses' }).click()
      await expect(page.getByRole('dialog', { name: 'Disponível agora' })).toBeVisible()
      await page.locator('.topbar-rec-count').click()
      await expect(page.getByRole('dialog', { name: 'Por completar' })).toBeVisible()
      await expect(page.getByRole('dialog')).toHaveCount(1)
      await page.keyboard.press('Escape')
      await expect(page.getByRole('dialog')).toHaveCount(0)
      expect(await page.locator('[inert]').count(), 'nothing stays inert once the panel is closed').toBe(0)
    }
  })

  test('the side panel over Importar extrato (#206): the page does not reflow, it is blurred behind', async ({ page, workspace }) => {
    await page.setViewportSize({ width: 1280, height: 650 })
    await page.goto(`/?ws=${workspace.id}#extrato`)
    await expect(page.getByRole('heading', { level: 1, name: /Importar extrato/ })).toBeVisible()
    await page.waitForLoadState('networkidle')
    // the page's width and place, the panel's concern (its height may still grow as the page loads)
    const content = page.locator('main')
    const box = async () => { const b = (await content.boundingBox())!; return { x: b.x, y: b.y, width: b.width } }
    const before = await box()
    await page.locator('.topbar-rec-count').click()
    await expect(page.getByRole('dialog', { name: 'Por completar' })).toBeVisible()
    expect(await box()).toEqual(before)
    await expect(page.getByRole('main', { includeHidden: true })).toHaveAttribute('inert', '')
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
  })

  test('«Ver evolução» opens the detail page, which may scroll; «‹ Visão geral» comes back', async ({ page, workspace, axeCheck }) => {
    await page.setViewportSize({ width: 1280, height: 650 })
    await page.goto(`/?ws=${workspace.id}#dashboard`)
    await settle(page)
    await page.getByRole('region', { name: 'Património' }).getByRole('link', { name: 'Ver evolução' }).click()
    await expect(page).toHaveURL(/#dashboard\/patrimonio$/)
    const h1 = page.getByRole('heading', { level: 1, name: 'Evolução do património' })
    await expect(h1).toBeVisible()
    await settle(page)
    await expect(h1).toBeFocused()
    await expect(page.getByRole('figure', { name: 'Evolução do património' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Cada ano' })).toBeAttached()
    await axeCheck(page, 'dashboard-patrimonio')
    await expect(page.locator('.page-back')).toHaveText('‹ Visão geral')
    await expect(page.locator('.page-back')).toHaveAccessibleName('Voltar à Visão geral')
    await page.locator('.page-back').click()
    await expect(page).toHaveURL(/#dashboard$/)
    await expect(page.getByRole('region', { name: 'Disponível agora' })).toBeVisible()
  })
})

/** Planear › Autonomia (#181): the crisis view on the same grid. Both themes, the whole matrix; each account is a row
 *  (the accounts are always there, ADR-0007: the list paginates if it must, never cut). With the emergency fund
 *  (#182): without a fund the empty card, with a fund in one account the card and the tag; in the compact density
 *  (under 760 px of height) the 12 months are a plain line with its two ends in words. */
test.describe('Planear › Autonomia (#181): no scroll on the viewport matrix', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('financial-tool:motion', 'reduced'))
  })

  for (const theme of ['light', 'dark'] as const) {
    for (const withFund of [false, true]) {
      test(`${theme}, ${withFund ? 'with a fund in an account' : 'without a fund'}: fits every window, nothing cut, the total on screen`, async ({ page, request, workspace, axeCheck }) => {
        test.setTimeout(120_000)
        if (withFund) {
          const fund = await request.put(`${API_URL}/api/w/${workspace.id}/emergency-fund`, {
            // the savings account the migration created (fixture_workbook.ACCOUNTS): on the list's first page
            data: { target: { kind: 'amount', value: 987654.32 }, source: { kind: 'account', name: 'Poupanças' } },
          })
          expect(fund.ok(), `set the emergency fund: HTTP ${fund.status()}`).toBeTruthy()
        }
        await page.addInitScript((t) => localStorage.setItem('financial-tool:theme', t), theme)
        for (const [w, h] of SIZES) {
          const label = `${w}×${h}`
          await page.setViewportSize({ width: w, height: h })
          await page.goto(`/?ws=${workspace.id}#planear/autonomia`)
          await page.reload()
          await expect(page.getByRole('heading', { level: 1, name: /Planear/ })).toBeVisible()
          await settle(page)
          const total = page.getByRole('region', { name: 'Se as receitas parassem hoje' })
          // one decimal in this view (owner, 2026-12-18)
          await expect(total.locator('.dash-num')).toHaveText(/^(\d[\d\s]*,\d meses|menos de 1 mês|0 meses)$/)
          await expect(total.locator('.dash-num')).toBeInViewport({ ratio: 1 })
          await expect(total.getByText(/^Ao ritmo de [\d\s]+,\d\d\s€ por mês \(despesa prevista\)/)).toBeVisible()
          const list = page.getByRole('list', { name: 'Quanto dura cada origem' })
          await expect(list.getByRole('listitem').first()).toContainText('Disponível')
          await expect(page.getByText(/Para ver cada conta à parte/)).toHaveCount(0)
          await expect(list.getByRole('listitem').filter({ hasText: 'Poupanças' }).first()).toBeVisible()
          // #212: the migration turned the old automatic transfers into reforços, so no money is outside the accounts
          await expect(list.getByRole('listitem').filter({ hasText: 'Outras poupanças' })).toHaveCount(0)
          const fund = page.getByRole('region', { name: 'Fundo de emergência' })
          if (withFund) {
            await expect(fund.getByText(/\d\s%\sda meta|Meta atingida/)).toBeVisible()
            await expect(fund.getByRole('img', { name: /de uma meta de/ })).toBeVisible()
            await expect(fund.getByRole('button', { name: 'Editar fundo' })).toBeInViewport({ ratio: 1 })
            await expect(list.locator('.dash-autonomia__tag')).toHaveText('fundo')
          } else {
            await expect(fund.getByRole('button', { name: 'Definir fundo de emergência' })).toBeInViewport({ ratio: 1 })
          }
          if (h < 760) await expect(page.getByRole('region', { name: 'Nos últimos 12 meses' }).getByText(/^De .+ em [a-z]{3} \d{4} para .+ hoje\.$/)).toBeVisible()
          else await expect(page.getByRole('figure', { name: 'Autonomia nos últimos 12 meses' }).locator('.recharts-surface')).toBeVisible()
          const o = await overflow(page)
          expect(o.height, `${label}: the page scrolls vertically`).toBeLessThanOrEqual(o.inner)
          expect(o.width, `${label}: the page scrolls sideways`).toBeLessThanOrEqual(o.innerW)
          expect(o.cut, `${label}: content cut inside the grid`).toEqual([])
          if (AXE_AT.has(label)) {
            // the table in the chart's place, still nothing cut
            const card = page.getByRole('region', { name: 'Nos últimos 12 meses' })
            await card.getByRole('button', { name: 'Ver como tabela' }).click()
            await expect(card.getByRole('table')).toBeVisible()
            expect((await overflow(page)).cut, `${label}: with the table`).toEqual([])
            await axeCheck(page, `planear-autonomia-${theme}-${withFund ? 'fundo' : 'sem-fundo'}-${label}`)
          }
        }
      })
    }
  }

  test('no forecast (ADR-0006, owner decision 13): «Sem previsão» in the total, the history and a months target; fits, nothing cut, axe', async ({ page, request, workspace, axeCheck }) => {
    test.setTimeout(120_000)
    expect((await request.put(`${API_URL}/api/w/${workspace.id}/emergency-fund`, { data: { target: { kind: 'months', value: 6 }, source: { kind: 'available' } } })).ok()).toBeTruthy()
    await page.route(/\/api\/w\/[^/]+\/timeline$/, async (route) => {
      const res = await route.fetch()
      const body = await res.json()
      for (const r of body.rows) r.expenses_forecast = null
      await route.fulfill({ response: res, json: body })
    })
    for (const [w, h] of [[1280, 650], [1920, 960]] as const) {
      const label = `${w}×${h}`
      await page.setViewportSize({ width: w, height: h })
      await page.goto(`/?ws=${workspace.id}#planear/autonomia`)
      await page.reload()
      await settle(page)
      const total = page.getByRole('region', { name: 'Se as receitas parassem hoje' })
      await expect(total.locator('.dash-state')).toHaveText('Sem previsão')
      await expect(total.getByText('Ainda não há despesa prevista para contar os meses.')).toBeVisible()
      await expect(total.getByText(/Ao ritmo de/)).toHaveCount(0)
      await expect(page.getByRole('region', { name: 'Nos últimos 12 meses' }).locator('.dash-state')).toHaveText('Sem previsão')
      await expect(page.getByRole('region', { name: 'Fundo de emergência' }).getByText('A meta em meses fica por calcular.')).toBeVisible()
      await expect(page.getByRole('list', { name: 'Quanto dura cada origem' }).getByRole('listitem').first()).toContainText('—')
      const o = await overflow(page)
      expect(o.height, `${label}: the page scrolls vertically`).toBeLessThanOrEqual(o.inner)
      expect(o.width, `${label}: the page scrolls sideways`).toBeLessThanOrEqual(o.innerW)
      expect(o.cut, `${label}: content cut inside the grid`).toEqual([])
      await axeCheck(page, `planear-autonomia-sem-previsao-${label}`)
    }
  })

  test('the emergency fund whose account is gone, and its dialog: fit, nothing cut, the dialog of a fixed height, axe', async ({ page, request, workspace, axeCheck }) => {
    test.setTimeout(120_000)
    const api = `${API_URL}/api/w/${workspace.id}`
    expect((await request.post(`${api}/accounts`, { data: { name: 'Depósito de teste', type: 'Conta poupança', initial: 1500 } })).ok()).toBeTruthy()
    expect((await request.put(`${api}/emergency-fund`, { data: { target: { kind: 'months', value: 6 }, source: { kind: 'account', name: 'Depósito de teste' } } })).ok()).toBeTruthy()
    expect((await request.post(`${api}/accounts/delete`, { data: { name: 'Depósito de teste' } })).ok()).toBeTruthy()
    for (const [w, h] of [[1280, 650], [1920, 960]] as const) {
      const label = `${w}×${h}`
      await page.setViewportSize({ width: w, height: h })
      await page.goto(`/?ws=${workspace.id}#planear/autonomia`)
      await page.reload()
      await settle(page)
      const fund = page.getByRole('region', { name: 'Fundo de emergência' })
      await expect(fund.getByText('A conta «Depósito de teste» já não está disponível para o fundo.')).toBeVisible()
      const o = await overflow(page)
      expect(o.height, `${label}: the page scrolls vertically`).toBeLessThanOrEqual(o.inner)
      expect(o.cut, `${label}: content cut inside the grid`).toEqual([])
      await fund.getByRole('button', { name: 'Escolher onde está' }).click()
      const dialog = page.getByRole('dialog', { name: 'Editar fundo de emergência' })
      await expect(dialog).toBeVisible()
      await expect(dialog.getByRole('combobox', { name: 'Onde está o fundo' })).toBeFocused()
      await expect(dialog.getByText('A conta «Depósito de teste» já não está disponível para o fundo. Escolhe outra.')).toBeVisible()
      await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'))
      const box = async () => dialog.locator('.ui-dialog__card').evaluate((el) => ({ h: el.getBoundingClientRect().height, scroll: el.scrollHeight - el.clientHeight, top: el.getBoundingClientRect().top, bottom: el.getBoundingClientRect().bottom }))
      const before = await box()
      expect(before.scroll, `${label}: the dialog scrolls`).toBeLessThanOrEqual(1)
      expect(before.top).toBeGreaterThanOrEqual(0)
      expect(before.bottom).toBeLessThanOrEqual(h)
      // switching the kind of target moves nothing (a fixed height)
      await dialog.getByRole('radio', { name: 'Valor' }).click()
      expect((await box()).h).toBeCloseTo(before.h, 0)
      await axeCheck(page, `planear-autonomia-fundo-dialogo-${label}`)
      await page.keyboard.press('Escape')
      await expect(dialog).toBeHidden()
    }
  })

  test('«Ver autonomia» on the overview opens it, with the same total (whole months there, one decimal here)', async ({ page, workspace }) => {
    await page.setViewportSize({ width: 1280, height: 650 })
    await page.goto(`/?ws=${workspace.id}#dashboard`)
    await settle(page)
    const card = page.getByRole('region', { name: 'Autonomia' })
    const months = await card.locator('.dash-num').textContent()
    await card.getByRole('link', { name: 'Ver autonomia' }).click()
    await expect(page).toHaveURL(/#planear\/autonomia$/)
    await settle(page)
    const exact = page.getByRole('region', { name: 'Se as receitas parassem hoje' }).locator('.dash-num')
    await expect(exact).toHaveText(/^\d[\d\s]*,\d meses$/)
    // the card is the whole part of the same total (rounding to one decimal may show up to ,0 above it)
    const shown = Number((await exact.textContent())!.replace(/[^\d,]/g, '').replace(',', '.'))
    const whole = Number(months!.replace(/\D/g, ''))
    expect(shown).toBeGreaterThanOrEqual(whole)
    expect(shown).toBeLessThanOrEqual(whole + 1)
  })
})

/** Visão geral › Ano (#198; painel.md §3.4 and §4.2): the three numbers, «O que mudou» and the chart fit every window
 *  of the matrix in both themes; the numbers on screen; the table and the running saldo take the plot's place without
 *  cutting anything; a month and a category open their side panel; «Comparar períodos» is the detail page (it scrolls)
 *  and «‹ Visão geral» goes back to Ano; the old #dashboard/analise opens Ano. */
test.describe('Visão geral › Ano (#198): no scroll on the viewport matrix', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('financial-tool:motion', 'reduced'))
  })

  for (const theme of ['light', 'dark'] as const) {
    test(`${theme}: fits every window, nothing cut, the three numbers on screen`, async ({ page, workspace, axeCheck }) => {
      test.setTimeout(120_000)
      await page.addInitScript((t) => localStorage.setItem('financial-tool:theme', t), theme)
      for (const [w, h] of SIZES) {
        const label = `${w}×${h}`
        await page.setViewportSize({ width: w, height: h })
        await page.goto(`/?ws=${workspace.id}#dashboard/ano`)
        await page.reload()
        await expect(page.getByRole('heading', { level: 1, name: 'Visão geral' })).toBeVisible()
        await expect(page.getByRole('button', { name: /^Ver janeiro de \d{4}$/ })).toBeVisible()
        await settle(page)
        const o = await overflow(page)
        expect(o.height, `${label}: the page scrolls vertically`).toBeLessThanOrEqual(o.inner)
        expect(o.width, `${label}: the page scrolls sideways`).toBeLessThanOrEqual(o.innerW)
        expect(o.cut, `${label}: content cut inside the grid`).toEqual([])
        for (const name of [/^Receitas em \d{4}$/, /^Despesas em \d{4}$/, /^Saldo (previsto )?em \d{4}$/]) {
          const card = page.getByRole('region', { name })
          // a number, or «Sem previsão» when a month to come has no forecast
          await expect(card.locator('.dash-num, .dash-noforecast').first(), `${label}: ${name}`).toBeInViewport({ ratio: 1 })
        }
        await expect(page.getByRole('figure', { name: /^Receitas e despesas de cada mês de \d{4}$/ }).locator('.recharts-surface')).toBeVisible()
        if (AXE_AT.has(label)) {
          const chart = page.getByRole('region', { name: 'Receitas e despesas' })
          await chart.getByRole('button', { name: 'Ver como tabela' }).click()
          await expect(chart.getByRole('table')).toBeVisible()
          expect((await overflow(page)).cut, `${label}: with the table`).toEqual([])
          await chart.getByRole('button', { name: 'Esconder tabela' }).click()
          await chart.getByRole('radio', { name: 'Acumulado' }).click()
          await expect(page.getByRole('figure', { name: /^Saldo acumulado de \d{4}/ }).locator('.recharts-surface')).toBeVisible()
          expect((await overflow(page)).cut, `${label}: the running saldo`).toEqual([])
          await axeCheck(page, `dashboard-ano-${theme}-${label}`)
        }
      }
    })
  }

  test('a month opens its side panel; «Comparar períodos» is the detail page; the old Análise link opens Ano', async ({ page, workspace }) => {
    await page.setViewportSize({ width: 1280, height: 650 })
    await page.goto(`/?ws=${workspace.id}#dashboard/ano`)
    const jan = page.getByRole('button', { name: /^Ver janeiro de \d{4}$/ })
    await jan.click()
    const panel = page.getByRole('dialog', { name: /^Janeiro de \d{4}$/ })
    await expect(panel).toBeVisible()
    await expect(jan).toHaveAttribute('aria-expanded', 'true')
    await page.keyboard.press('Escape')
    await expect(panel).toHaveCount(0)
    await expect(jan).toBeFocused()

    await page.getByRole('main').getByRole('link', { name: 'Comparar períodos' }).click()
    await expect(page).toHaveURL(/#dashboard\/ano\/comparar$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Comparar períodos' })).toBeVisible()
    await page.locator('.page-back').click()
    await expect(page).toHaveURL(/#dashboard\/ano$/)

    await page.goto(`/?ws=${workspace.id}#dashboard/analise`)
    await expect(page).toHaveURL(/#dashboard\/ano$/)
    await expect(page.getByRole('navigation', { name: 'Secções de Visão geral' }).getByRole('link', { name: 'Análise' })).toHaveCount(0)
  })
})

/** Despesas (#221; painel.md §3.4 and §4.3, decisions 43 and 44): «Mês a mês» in its two views and «Por categoria» fit
 *  every window of the matrix in both themes, nothing cut; the lists and the year grid paginate instead of scrolling;
 *  a row opens the cell's side panel; «Todas as categorias» is the detail page (it scrolls) and goes back to Por
 *  categoria. */
test.describe('Despesas (#221): no scroll on the viewport matrix', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('financial-tool:motion', 'reduced'))
  })

  async function fits(page: Page, label: string) {
    await settle(page)
    const o = await overflow(page)
    expect(o.height, `${label}: the page scrolls vertically`).toBeLessThanOrEqual(o.inner)
    expect(o.width, `${label}: the page scrolls sideways`).toBeLessThanOrEqual(o.innerW)
    expect(o.cut, `${label}: content cut inside the grid`).toEqual([])
  }

  for (const theme of ['light', 'dark'] as const) {
    test(`${theme}: Mês a mês (one month and the whole year) and Por categoria fit every window`, async ({ page, workspace, axeCheck }) => {
      test.setTimeout(180_000)
      await page.addInitScript((t) => localStorage.setItem('financial-tool:theme', t), theme)
      for (const [w, h] of SIZES) {
        const label = `${w}×${h}`
        await page.setViewportSize({ width: w, height: h })
        await page.goto(`/?ws=${workspace.id}#despesas`)
        await page.reload()
        await expect(page.getByRole('heading', { level: 1, name: 'Despesas' })).toBeVisible()
        const month = page.getByRole('region', { name: /^Despesas de \S+$/ })
        await expect(month.getByRole('list', { name: /^Categorias de / }).getByRole('button').first()).toBeVisible()
        await fits(page, `${label} um mês`)
        // in the lower windows the sheet has more categories than fit: the table paginates (never a scroll)
        const range = month.locator('.dash-pager__range')
        if (h <= 730) await expect(range).toHaveText(/^Linhas 1–\d+ de \d+$/)
        if (await range.count()) {
          await month.getByRole('button', { name: 'Página seguinte' }).click()
          expect((await overflow(page)).cut, `${label}: second page`).toEqual([])
        }
        await expect(page.getByRole('region', { name: /^Total de / }).locator('.dash-num')).toBeInViewport({ ratio: 1 })
        if (AXE_AT.has(label)) await axeCheck(page, `despesas-mes-${theme}-${label}`)

        await month.getByRole('radio', { name: 'Ano inteiro' }).click()
        const grid = page.getByRole('table', { name: /^Despesas de \d{4} por categoria e por mês$/ })
        await expect(grid).toBeVisible()
        await fits(page, `${label} ano inteiro`)
        // 12 months from about 1440 px, fewer below with ‹ ›
        const cols = await grid.locator('thead th').count()
        if (w >= 1440) expect(cols, `${label}: months shown`).toBe(14)
        if (w <= 1280) {
          expect(cols, `${label}: months shown`).toBeLessThan(14)
          // the window moves with ‹ ›, and still nothing is cut
          await page.getByRole('button', { name: 'Meses anteriores' }).click()
          expect((await overflow(page)).cut, `${label}: earlier months`).toEqual([])
        }
        if (AXE_AT.has(label)) await axeCheck(page, `despesas-ano-${theme}-${label}`)

        await page.getByRole('navigation', { name: 'Secções de Despesas' }).getByRole('link', { name: 'Por categoria' }).click()
        await expect(page.getByRole('region', { name: 'Categorias que mais mudaram' })).toBeVisible()
        await fits(page, `${label} por categoria`)
        await page.getByRole('radio', { name: 'Ano até hoje' }).click()
        await fits(page, `${label} ano até hoje`)
        if (AXE_AT.has(label)) await axeCheck(page, `despesas-categoria-${theme}-${label}`)
      }
    })
  }

  test('a row opens the cell panel; «Todas as categorias» is the detail page; no «Importar extrato» in the header', async ({ page, workspace }) => {
    await page.setViewportSize({ width: 1280, height: 650 })
    await page.goto(`/?ws=${workspace.id}#despesas`)
    // decision 44: «Importar extrato» is in the top bar only
    await expect(page.locator('.page-head').getByRole('link', { name: 'Importar extrato' })).toHaveCount(0)
    const row = page.getByRole('list', { name: /^Categorias de / }).getByRole('button').first()
    await row.click()
    const panel = page.getByRole('dialog', { name: / · \S+ de \d{4}$/ })
    await expect(panel).toBeVisible()
    await expect(panel.getByRole('button', { name: /^(Adicionar|Editar)/ }).first()).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(panel).toHaveCount(0)
    await expect(row).toBeFocused()

    await page.getByRole('navigation', { name: 'Secções de Despesas' }).getByRole('link', { name: 'Por categoria' }).click()
    await page.getByRole('main').getByRole('link', { name: 'Ver todas' }).click()
    await expect(page).toHaveURL(/#despesas\/analise\/categorias$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Todas as categorias' })).toBeVisible()
    await page.getByLabel('Procurar').fill('zzz-nada')
    await expect(page.getByText('Nenhuma categoria tem esse nome.')).toBeVisible()
    await page.locator('.page-back').click()
    await expect(page).toHaveURL(/#despesas\/analise$/)
  })
})

test.describe('Receitas (#223): no scroll on the viewport matrix', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('financial-tool:motion', 'reduced'))
  })

  async function fits(page: Page, label: string) {
    await settle(page)
    const o = await overflow(page)
    expect(o.height, `${label}: the page scrolls vertically`).toBeLessThanOrEqual(o.inner)
    expect(o.width, `${label}: the page scrolls sideways`).toBeLessThanOrEqual(o.innerW)
    expect(o.cut, `${label}: content cut inside the grid`).toEqual([])
  }

  for (const theme of ['light', 'dark'] as const) {
    test(`${theme}: Resumo, Vencimentos and Outras receitas fit every window`, async ({ page, workspace, axeCheck }) => {
      test.setTimeout(180_000)
      await page.addInitScript((t) => localStorage.setItem('financial-tool:theme', t), theme)
      const sections = page.getByRole('navigation', { name: 'Secções de Receitas' })
      for (const [w, h] of SIZES) {
        const label = `${w}×${h}`
        await page.setViewportSize({ width: w, height: h })
        await page.goto(`/?ws=${workspace.id}#receitas`)
        await page.reload()
        await expect(page.getByRole('heading', { level: 1, name: 'Receitas' })).toBeVisible()
        await expect(page.getByRole('region', { name: 'Receitas de cada mês' }).locator('.recharts-surface')).toBeVisible()
        await fits(page, `${label} resumo`)
        for (const name of [/^Receitas de \d{4}$/, /^Por receber$/, /^Média por mês$/]) {
          await expect(page.getByRole('region', { name }).locator('.dash-num')).toBeInViewport({ ratio: 1 })
        }
        if (AXE_AT.has(label)) await axeCheck(page, `receitas-resumo-${theme}-${label}`)

        await sections.getByRole('link', { name: 'Vencimentos' }).click()
        const slips = page.getByRole('list', { name: /^Vencimentos de .+ em \d{4}$/ })
        await expect(slips.getByRole('button').first()).toBeVisible()
        await fits(page, `${label} vencimentos`)
        if (AXE_AT.has(label)) await axeCheck(page, `receitas-vencimentos-${theme}-${label}`)

        await sections.getByRole('link', { name: 'Outras receitas' }).click()
        await expect(page.getByRole('region', { name: 'Por categoria' })).toBeVisible()
        await fits(page, `${label} outras receitas`)
        if (AXE_AT.has(label)) await axeCheck(page, `receitas-outras-${theme}-${label}`)
      }
    })
  }

  // regression: the header's columns are sized in ch like the rows', so its font (size and weight) must be the rows'
  test('the column headers line up with the rows (Vencimentos, Outras receitas, Despesas)', async ({ page, workspace }) => {
    await page.setViewportSize({ width: 1280, height: 650 })
    for (const hash of ['#receitas/vencimentos', '#receitas/outras', '#despesas']) {
      await page.goto(`/?ws=${workspace.id}${hash}`)
      await expect(page.locator('.dash-desp__rows button').first()).toBeVisible()
      const ends = await page.evaluate(() => ({
        head: [...document.querySelectorAll('.dash-desp__cols > span')].map((e) => Math.round(e.getBoundingClientRect().right)),
        row: [...document.querySelector('.dash-desp__rows button')!.children].map((e) => Math.round(e.getBoundingClientRect().right)),
      }))
      expect(ends.row, hash).toEqual(ends.head)
    }
  })

  test('a month opens the payslip panel; an other income opens its editor; Esc gives the focus back', async ({ page, workspace }) => {
    await page.setViewportSize({ width: 1280, height: 650 })
    await page.goto(`/?ws=${workspace.id}#receitas/vencimentos`)
    const row = page.getByRole('list', { name: /^Vencimentos de / }).getByRole('button').first()
    await row.click()
    const panel = page.getByRole('dialog', { name: / · \S+ de \d{4}$/ })
    await expect(panel).toBeVisible()
    await expect(panel.getByRole('button', { name: 'Editar vencimento' })).toBeVisible()
    await expect(panel.getByText(/IRS|Bruto|Segurança Social/)).toHaveCount(0)  // net salary only (#225)
    expect((await overflow(page)).height).toBeLessThanOrEqual((await overflow(page)).inner)
    await page.keyboard.press('Escape')
    await expect(panel).toHaveCount(0)
    await expect(row).toBeFocused()

    await page.goto(`/?ws=${workspace.id}#receitas/outras`)
    const other = page.getByRole('list', { name: /^Outras receitas de \d{4}$/ }).getByRole('button').first()
    await other.click()
    const editor = page.getByRole('dialog')
    await expect(editor.getByRole('button', { name: 'Guardar' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(other).toBeFocused()
  })
})
