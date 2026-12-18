/**
 * Top bar and page organisation (#173, closes #175; docs/design/redesign/barra-topo.md): what only a real
 * browser can check.
 * - The five pages in order, with aria-current and the sliding pill on the current one; Definições as a gear.
 * - Below --breakpoint-compact (1100 px) the pages are icons only: each keeps its name (visually hidden
 *   text), shows a tooltip on hover and on focus, and Esc hides it. No horizontal overflow at any width.
 * - Old addresses redirect in place (no extra history entry).
 * - The storage indicator stays visible after scrolling (#175), in the dev harness and in worker mode.
 * - The folder popover (people, «Mudar de pasta»), the theme only in Definições › Aparência, the add buttons.
 * - axe in both themes at 768, 1024 and 1280 px.
 * Synthetic data only: the harness workbook, and in worker mode the demo («dados de exemplo»).
 */
import type { Locator, Page } from '@playwright/test'
import { expect, test } from '../fixtures/test'

const PAGES = ['Visão geral', 'Despesas', 'Receitas', 'Contas', 'Planear']

const nav = (page: Page) => page.getByRole('navigation', { name: 'Páginas' })
const bar = (page: Page) => page.getByRole('banner')

/** The rendered width of an element's box (a visually hidden label is 1 px wide). */
const width = (l: Locator) => l.evaluate((el) => el.getBoundingClientRect().width)

async function noHorizontalOverflow(page: Page) {
  const o = await page.evaluate(() => {
    const top = document.querySelector('header.topbar')!
    return { doc: document.documentElement.scrollWidth - innerWidth, bar: top.scrollWidth - top.clientWidth }
  })
  expect(o).toEqual({ doc: 0, bar: 0 })
}

/** The pill sits under the current link (same left edge and width, within a pixel). */
async function pillUnder(page: Page, label: string) {
  const link = nav(page).getByRole('link', { name: label })
  await expect.poll(async () => {
    const [p, l] = await Promise.all([page.locator('.topnav-pill').boundingBox(), link.boundingBox()])
    return p && l ? Math.abs(p.x - l.x) < 1.5 && Math.abs(p.width - l.width) < 1.5 : false
  }).toBe(true)
}

test('five pages in order, aria-current and the pill follow the page; Definições is the gear', async ({ page, workspace }) => {
  await page.goto(`/?ws=${workspace.id}#dashboard`)
  const links = nav(page).getByRole('link')
  await expect(links).toHaveText(PAGES)
  await expect(nav(page).getByRole('link', { name: 'Visão geral' })).toHaveAttribute('aria-current', 'page')
  await pillUnder(page, 'Visão geral')

  await nav(page).getByRole('link', { name: 'Contas' }).click()
  await expect(page.getByRole('heading', { level: 1, name: /Contas/ })).toBeVisible()
  await expect(nav(page).getByRole('link', { name: 'Contas' })).toHaveAttribute('aria-current', 'page')
  await expect(nav(page).locator('[aria-current]')).toHaveCount(1)
  await pillUnder(page, 'Contas')

  const gear = bar(page).getByRole('link', { name: 'Definições' })
  await gear.click()
  await expect(page.getByRole('heading', { level: 1, name: /Definições/ })).toBeVisible()
  await expect(gear).toHaveAttribute('aria-current', 'page')
  await expect(nav(page).locator('[aria-current]')).toHaveCount(0)
  await expect(page.locator('.topnav-pill')).not.toHaveAttribute('data-on', /.*/) // no current page: no pill
})

test('with «Animações» reduced the pill jumps (no transition)', async ({ page, workspace }) => {
  await page.addInitScript(() => localStorage.setItem('financial-tool:motion', 'reduced'))
  await page.goto(`/?ws=${workspace.id}#dashboard`)
  await nav(page).getByRole('link', { name: 'Receitas' }).click()
  await pillUnder(page, 'Receitas')
  const t = await page.locator('.topnav-pill').evaluate((el) => getComputedStyle(el).transitionDuration)
  expect(t.split(',').every((d) => parseFloat(d) === 0)).toBe(true)
})

test('the Tab order starts with the skip link, then brand, pages, «Despesas e receitas», folder, Definições, then the page head', async ({ page, workspace }) => {
  await page.goto(`/?ws=${workspace.id}#despesas`)
  await expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible()
  await expect(bar(page).getByRole('button', { name: /: Guardado$/ })).toBeVisible()
  await expect(bar(page).getByRole('button', { name: /^Por completar · / })).toBeVisible()
  const names: string[] = []
  for (let i = 0; i < 18; i++) {
    await page.keyboard.press('Tab')
    names.push(await page.evaluate(() => {
      const el = document.activeElement as HTMLElement
      // the visible name, without what is hidden from assistive tech (the action's other labels, #193)
      const copy = el.cloneNode(true) as HTMLElement
      copy.querySelectorAll('[aria-hidden]').forEach((n) => n.remove())
      return el.getAttribute('aria-label') ?? (copy.textContent ?? '').trim()
    }))
  }
  expect(names.slice(0, 7)).toEqual(['Saltar para o conteúdo', 'Pé-de-meia, Visão geral', ...PAGES])
  // #193: the counter and «Importar extrato» before the folder; then the header: left (sections), centre
  // (the year), right (action, Desfazer, «Ler o ficheiro outra vez»)
  expect(names[7]).toMatch(/^Por completar · \d+: /)
  expect(names[8]).toBe('Importar extrato')
  expect(names[9]).toMatch(/: Guardado$/)
  expect(names.slice(10, 18)).toEqual(['Definições', 'Mês a mês', 'Por categoria', 'Ano anterior', 'Ano seguinte', 'Adicionar despesa', 'Desfazer', 'Ler o ficheiro outra vez'])
})

test('the skip link moves the focus to the main region and keeps the route', async ({ page, workspace }) => {
  await page.goto(`/?ws=${workspace.id}#contas`)
  await expect(page.getByRole('heading', { level: 1, name: /Contas/ })).toBeVisible()
  await page.keyboard.press('Tab')
  const skip = page.getByRole('link', { name: 'Saltar para o conteúdo' })
  await expect(skip).toBeFocused()
  await expect(skip).toBeInViewport()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('main')).toBeFocused()
  expect(new URL(page.url()).hash).toBe('#contas')
})

for (const w of [768, 1024] as const) {
  test(`at ${w} px the pages are icons only, with their names and visible tooltips`, async ({ page, workspace }) => {
    await page.setViewportSize({ width: w, height: 800 })
    await page.goto(`/?ws=${workspace.id}#dashboard`)
    for (const name of PAGES) {
      const link = nav(page).getByRole('link', { name, exact: true }) // the name is the hidden text, not aria-label
      await expect(link).toBeVisible()
      expect(await link.getAttribute('aria-label')).toBeNull()
      expect(await width(link.locator('.topnav-label'))).toBeLessThanOrEqual(1)
      await expect(link.locator('svg')).toBeVisible()
    }
    await noHorizontalOverflow(page)
    // the indicator: the folder's name from 900 px; below, its state icon only (barra-topo.md §2 point 3,
    // decision 29), the name and state staying in its accessible name and popover
    const pillName = bar(page).locator('.storage-name')
    if (w >= 900) expect(await width(pillName)).toBeGreaterThan(10)
    else expect(await width(pillName)).toBeLessThanOrEqual(1) // visually hidden, still in the name
    await expect(bar(page).locator('.storage-pill')).toHaveAccessibleName(new RegExp(`^${await pillName.textContent()}: Guardado$`))
    // below 900 px a visible tooltip says what the icon stands for: the same text as the name (#193 review)
    const storagePill = bar(page).locator('.storage-pill')
    const pillText = `${await pillName.textContent()}: Guardado`
    await storagePill.hover()
    if (w < 900) {
      await expect(page.locator('.ui-tooltip:popover-open')).toHaveText(pillText)
      const [tb, pb] = [await page.locator('.ui-tooltip:popover-open').boundingBox(), await storagePill.boundingBox()]
      expect(tb!.y).toBeGreaterThan(pb!.y + pb!.height - 1) // below the bar item
      await page.mouse.move(w / 2, 600)
      await expect(page.locator('.ui-tooltip:popover-open')).toHaveCount(0)
      await storagePill.focus()
      await expect(page.locator('.ui-tooltip:popover-open')).toHaveText(pillText)
      await page.keyboard.press('Escape')
      await expect(page.locator('.ui-tooltip:popover-open')).toHaveCount(0)
      await storagePill.blur()
    } else {
      await page.waitForTimeout(450) // past the tooltip delay: the name is on screen, no tooltip repeats it
      await expect(page.locator('.ui-tooltip:popover-open')).toHaveCount(0) // not even open (it would take an Esc)
    }
    await page.mouse.move(w / 2, 600)

    // hover: the tooltip shows the name, below the icon
    const contas = nav(page).getByRole('link', { name: 'Contas' })
    await contas.hover()
    const tip = page.locator('.ui-tooltip:popover-open')
    await expect(tip).toHaveText('Contas')
    const [tb, lb] = [await tip.boundingBox(), await contas.boundingBox()]
    expect(tb!.y).toBeGreaterThan(lb!.y + lb!.height - 1)
    await page.mouse.move(w / 2, 600)
    await expect(tip).toHaveCount(0)

    // keyboard focus shows it at once; Esc hides it
    await nav(page).getByRole('link', { name: 'Planear' }).focus()
    await expect(page.locator('.ui-tooltip:popover-open')).toHaveText('Planear')
    await page.keyboard.press('Escape')
    await expect(page.locator('.ui-tooltip:popover-open')).toHaveCount(0)

    // the current page: filled pill + aria-current
    await nav(page).getByRole('link', { name: 'Planear' }).press('Enter')
    await expect(nav(page).getByRole('link', { name: 'Planear' })).toHaveAttribute('aria-current', 'page')
    await pillUnder(page, 'Planear')
  })
}

test('at 1280 px the labels show and no tooltip repeats them', async ({ page, workspace }) => {
  await page.goto(`/?ws=${workspace.id}#dashboard`)
  const contas = nav(page).getByRole('link', { name: 'Contas' })
  expect(await width(contas.locator('.topnav-label'))).toBeGreaterThan(20)
  await contas.hover()
  await page.waitForTimeout(450) // past the tooltip delay (300 ms)
  await expect(page.locator('.ui-tooltip:popover-open')).not.toBeVisible()
  await noHorizontalOverflow(page)
  await expect(bar(page).getByText('Pé-de-meia', { exact: true })).toBeVisible() // product name from 1280 px
})

test('old addresses redirect in place: #despesas/extrato, #objetivos, ?add=extrato', async ({ page, workspace }) => {
  await page.goto(`/?ws=${workspace.id}#dashboard`)
  await expect(page.getByRole('heading', { level: 1, name: /Visão geral/ })).toBeVisible()
  const before = await page.evaluate(() => history.length)
  await page.evaluate(() => { location.hash = '#despesas/extrato' })
  await expect(page.getByRole('heading', { level: 1, name: /Importar extrato/ })).toBeVisible()
  await expect.poll(() => new URL(page.url()).hash).toBe('#extrato')
  expect(await page.evaluate(() => history.length)).toBe(before + 1) // the hash change itself, nothing more
  // a detail page outside the bar: no current page, no sections, no year (the statement has its own period)
  await expect(nav(page).locator('[aria-current]')).toHaveCount(0)
  await expect(page.getByRole('navigation', { name: /^Secções de/ })).toHaveCount(0)
  await expect(page.getByRole('group', { name: 'Ano' })).toHaveCount(0)
  await page.goBack()
  await expect(page.getByRole('heading', { level: 1, name: /Visão geral/ })).toBeVisible()

  await page.goto(`/?ws=${workspace.id}#objetivos`)
  await expect(page.getByRole('heading', { level: 1, name: /Planear/ })).toBeVisible()
  expect(new URL(page.url()).hash).toBe('#planear')
  await expect(page.getByRole('navigation', { name: 'Secções de Planear' }).getByRole('link', { name: 'Objetivos' })).toHaveAttribute('aria-current', 'page')

  await page.goto(`/?ws=${workspace.id}&add=extrato`)
  await expect(page.getByRole('heading', { level: 1, name: /Importar extrato/ })).toBeVisible()
  expect(new URL(page.url()).hash).toBe('#extrato')
  // read once: the add parameter leaves the address (a reload does not reopen it), the rest stays
  await expect.poll(() => new URL(page.url()).searchParams.has('add')).toBe(false)
  expect(new URL(page.url()).searchParams.get('ws')).toBe(workspace.id)
  // opened directly: the way back is Visão geral
  const back = page.getByRole('link', { name: 'Voltar à Visão geral' })
  await expect(back).toBeVisible()
  await expect(back).toHaveAttribute('href', '#dashboard')
})

test('statements bring expenses and incomes: «Importar extrato» in the top bar (every page, #193) opens its page', async ({ page, workspace }) => {
  for (const [hash, title] of [['#despesas', 'Despesas'], ['#receitas', 'Receitas'], ['#contas', 'Contas']] as const) {
    await page.goto(`/?ws=${workspace.id}${hash}`)
    await expect(page.getByRole('heading', { level: 1, name: new RegExp(title) })).toBeVisible()
    await expect(page.getByRole('main').getByRole('link', { name: 'Importar extrato' })).toHaveCount(0)
    await bar(page).getByRole('link', { name: 'Importar extrato' }).click()
    const h1 = page.getByRole('heading', { level: 1, name: /Importar extrato/ })
    await expect(h1).toBeVisible()
    await expect(h1).toBeFocused()
    expect(new URL(page.url()).hash).toBe('#extrato')
    // «‹ {página}» (named «Voltar a …») before the title on the same row (one-row header), back to where it came from;
    // Desfazer and «Ler o ficheiro outra vez» stay, no year nor add; the import side is the current one
    const back = page.getByRole('main').getByRole('link', { name: `Voltar a ${title}` })
    await expect(back).toBeVisible()
    await expect(back).toHaveText(`‹ ${title}`)
    const [bb, hb] = [(await back.boundingBox())!, (await h1.boundingBox())!]
    expect(bb.x + bb.width).toBeLessThanOrEqual(hb.x)
    expect(Math.abs((bb.y + bb.height / 2) - (hb.y + hb.height / 2))).toBeLessThan(4)
    await expect(bar(page).getByRole('link', { name: 'Importar extrato' })).toHaveAttribute('aria-current', 'page')
    await expect(page.getByRole('group', { name: 'Ano' })).toHaveCount(0)
    await expect(page.getByRole('main').getByRole('button', { name: /^Adicionar/ })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Desfazer' })).toBeVisible()
    await expect(nav(page).locator('[aria-current]')).toHaveCount(0)
    await back.click()
    await expect(page.getByRole('heading', { level: 1, name: new RegExp(title) })).toBeVisible()
    expect(new URL(page.url()).hash).toBe(hash)
  }
})

test('Simular and Autonomia: reachable, «em preparação», an empty state without figures, year or action', async ({ page, workspace }) => {
  await page.goto(`/?ws=${workspace.id}#planear`)
  const sections = page.getByRole('navigation', { name: 'Secções de Planear' })
  await sections.getByRole('link', { name: 'Simular, em preparação' }).click()
  await expect(page.getByRole('heading', { level: 2, name: 'Simular uma despesa' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Ver a Análise' })).toHaveAttribute('href', '#dashboard/analise')
  await expect(page.getByRole('group', { name: 'Ano' })).toHaveCount(0)
  await expect(page.getByRole('main').getByRole('button', { name: /^Adicionar/ })).toHaveCount(0)
  await sections.getByRole('link', { name: 'Autonomia, em preparação' }).click()
  await expect(page.getByRole('heading', { level: 2, name: 'Quanto tempo dura o teu dinheiro' })).toBeVisible()
  await page.getByRole('link', { name: 'Ver as contas' }).click()
  await expect(page.getByRole('heading', { level: 1, name: /Contas/ })).toBeVisible()
})

test('explicit add buttons; on Visão geral the dialog offers every kind and links to the statement import', async ({ page, workspace }) => {
  const main = page.getByRole('main')
  await page.goto(`/?ws=${workspace.id}#receitas`)
  await expect(main.getByRole('button', { name: 'Adicionar receita', exact: true })).toBeVisible()
  await page.goto(`/?ws=${workspace.id}#despesas`)
  await expect(main.getByRole('button', { name: 'Adicionar despesa', exact: true })).toBeVisible()
  await page.goto(`/?ws=${workspace.id}#dashboard`)
  await main.getByRole('button', { name: 'Adicionar', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Adicionar' })
  await expect(dialog).toBeVisible()
  const kinds = dialog.getByRole('radiogroup').first().getByRole('radio')
  await expect(kinds).toHaveText(['Despesa', 'Vencimento', 'Outra receita', 'Acontecimento'])
  await expect(dialog.getByRole('radio', { name: 'Despesa' })).toHaveAttribute('aria-checked', 'true')
  await dialog.getByRole('link', { name: 'Importar extrato' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('heading', { level: 1, name: /Importar extrato/ })).toBeVisible()
  expect(new URL(page.url()).hash).toBe('#extrato')
})

test('the theme is only in Definições › Aparência', async ({ page, workspace }) => {
  await page.goto(`/?ws=${workspace.id}#dashboard`)
  await expect(page.getByRole('heading', { level: 1, name: /Visão geral/ })).toBeVisible()
  await expect(page.getByRole('radiogroup', { name: 'Tema' })).toHaveCount(0)
  await page.goto(`/?ws=${workspace.id}#definicoes/aparencia`)
  const theme = page.getByRole('main').getByRole('radiogroup', { name: 'Tema' })
  await theme.getByRole('radio', { name: 'Escuro' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await theme.getByRole('radio', { name: 'Claro' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
})

test('dev harness: the folder popover has the people and «Mudar de pasta» (folders, «Gerir pastas»)', async ({ page, workspace }) => {
  await page.goto(`/?ws=${workspace.id}#dashboard`)
  const pill = bar(page).getByRole('button', { name: /: Guardado$/ })
  await pill.click()
  const pop = page.getByRole('dialog').filter({ has: page.getByRole('button', { name: 'Mudar de pasta' }) })
  await expect(pop).toBeVisible()
  await expect(pop.locator('.storage-people')).not.toBeEmpty()
  const toggle = pop.getByRole('button', { name: 'Mudar de pasta' })
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await expect(pop.locator('[aria-current="true"]')).toContainText('Aberta')
  await pop.getByRole('button', { name: 'Gerir pastas' }).click()
  await expect(page.getByRole('dialog', { name: 'Pastas' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: 'Pastas' })).toHaveCount(0)
  // Esc closes the popover and the focus goes back to the indicator
  await pill.click()
  await expect(pop).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(pop).toBeHidden()
  await expect(pill).toBeFocused()
})

test('#175: the indicator stays in view after scrolling a long page (dev harness)', async ({ page, workspace }) => {
  await page.setViewportSize({ width: 1024, height: 600 })
  await page.goto(`/?ws=${workspace.id}#despesas`)
  await expect(page.getByRole('main').getByRole('button', { name: /, jan:/ }).first()).toBeVisible()
  const pill = bar(page).getByRole('button', { name: /: Guardado$/ })
  await expect(pill).toBeInViewport()
  await expect(bar(page)).not.toHaveAttribute('data-scrolled', /.*/)
  await page.mouse.wheel(0, 1500)
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(300)
  await expect(pill).toBeInViewport()
  await expect(bar(page)).toHaveAttribute('data-scrolled', /.*/)
  expect((await bar(page).boundingBox())!.y).toBe(0)
})

test.describe('worker mode (engine in the browser, demo data)', () => {
  test.skip(({ mode }) => mode !== 'dev', 'dev project only (the engine files come from public/engine)')

  test('#175: demo strip above the bar scrolls away; the indicator stays; no «Mudar de pasta» in the demo', async ({ page }) => {
    test.setTimeout(90_000)
    await page.setViewportSize({ width: 1024, height: 500 })
    await page.goto('/?engine=worker#despesas')
    await page.getByRole('button', { name: 'Experimentar com dados de exemplo' }).click({ timeout: 60_000 })
    await expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible({ timeout: 60_000 })
    const pill = bar(page).getByRole('button', { name: /Dados de exemplo/ })
    await expect(pill).toBeInViewport()
    const strip = page.getByText('Estás a ver dados de exemplo. Nada é guardado.')
    await expect(strip).toBeInViewport()
    const stripBox = (await strip.boundingBox())!
    expect(stripBox.y).toBeLessThan((await bar(page).boundingBox())!.y) // above the bar
    await expect(page.getByRole('main').getByRole('button', { name: /, jan:/ }).first()).toBeVisible()
    await page.mouse.wheel(0, 1500)
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(300)
    await expect(pill).toBeInViewport()
    await expect(strip).not.toBeInViewport()
    await pill.click()
    const pop = page.getByRole('dialog').filter({ has: page.getByRole('button', { name: 'Começar com os meus dados' }) })
    await expect(pop).toBeVisible()
    await expect(pop.getByRole('button', { name: 'Mudar de pasta' })).toHaveCount(0)
    await expect(pop).toContainText('Os teus dados financeiros ficam guardados na pasta que escolheres e não são enviados para os servidores do Pé-de-meia.')
  })
})

test.describe('worker mode: limited mode and an error in the bar', () => {
  test.skip(({ mode }) => mode !== 'dev', 'dev project only (the engine files come from public/engine)')

  test('limited mode: «Descarregar ficheiro» is in the bar, icon only with a tooltip below 2400 px, with text from 2400 px (#193)', async ({ page, syntheticXlsx }) => {
    test.setTimeout(90_000)
    await page.setViewportSize({ width: 1024, height: 700 })
    await page.goto('/?engine=worker&storage=limited#dashboard')
    await page.getByRole('button', { name: 'Continuar em modo limitado' }).click({ timeout: 60_000 })
    await page.getByLabel('Abrir ficheiro de dados').setInputFiles({ name: 'data.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: syntheticXlsx })
    await expect(page.getByRole('heading', { level: 1, name: /Visão geral/ })).toBeVisible({ timeout: 60_000 })
    const pill = bar(page).getByRole('button', { name: /Modo limitado/ })
    await expect(pill).toBeVisible()
    const download = bar(page).locator('.topbar-download')
    await expect(download).toBeVisible()
    // nothing to download yet: a secondary button (primary once there are changes)
    await expect(download).toHaveClass(/ui-button--secondary/)
    await expect(download).toHaveAccessibleName('Descarregar ficheiro')
    expect(await width(download.locator('.topbar-download-label'))).toBeLessThanOrEqual(1)
    await download.hover()
    await expect(page.locator('.ui-tooltip:popover-open')).toHaveText('Descarregar ficheiro')
    await noHorizontalOverflow(page)
    // no «Mudar de pasta» in limited mode: the state's own action takes the place
    await pill.click()
    const pop = page.getByRole('dialog').filter({ hasText: 'Modo limitado' })
    await expect(pop).toBeVisible()
    await expect(pop.getByRole('button', { name: 'Mudar de pasta' })).toHaveCount(0)
    // the download tooltip closes 120 ms after the pointer leaves; until then Esc closes it first (WCAG 1.4.13)
    await expect(page.locator('.ui-tooltip:popover-open')).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(pop).toBeHidden()

    await page.setViewportSize({ width: 1920, height: 900 })
    expect(await width(download.locator('.topbar-download-label'))).toBeLessThanOrEqual(1)
    await page.setViewportSize({ width: 2400, height: 900 })
    expect(await width(download.locator('.topbar-download-label'))).toBeGreaterThan(40)
    await noHorizontalOverflow(page)
    const saved = page.waitForEvent('download')
    await download.click()
    expect((await saved).suggestedFilename()).toBe('data.xlsx')
  })

  test('folder access lost: the indicator in the bar turns to the error state and is announced', async ({ page, folder, syntheticXlsx }) => {
    test.setTimeout(90_000)
    await page.goto('/?engine=worker#dashboard')
    await folder.writeFile('data.xlsx', syntheticXlsx)
    await page.getByRole('button', { name: 'Escolher pasta' }).click({ timeout: 60_000 })
    await expect(page.getByRole('heading', { level: 1, name: /Visão geral/ })).toBeVisible({ timeout: 60_000 })
    const pill = bar(page).getByRole('button', { name: /^Casa Teste: / })
    await expect(pill).toHaveAttribute('data-state', 'ready')
    await folder.configure({ permission: 'prompt' })
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await expect(pill).toHaveAttribute('data-state', 'lost')
    await expect(pill).toHaveAccessibleName(/Sem acesso à pasta/)
    await expect(pill).toBeInViewport()
    await expect(page.getByRole('alert').filter({ hasText: 'Sem acesso à pasta «Casa Teste».' })).toBeAttached()
    await pill.click()
    const pop = page.getByRole('dialog').filter({ has: page.getByRole('button', { name: 'Dar acesso outra vez' }) })
    await expect(pop).toBeVisible()
    // leaving a folder that may hold unsaved changes asks first: the popover closes, the real Confirm opens,
    // and «Cancelar» puts the focus back on the indicator (review P3-4)
    await pop.getByRole('button', { name: 'Escolher outra pasta' }).click()
    await expect(pop).toBeHidden()
    const confirm = page.getByRole('alertdialog').or(page.getByRole('dialog', { name: 'Mudar de pasta sem guardar?' }))
    await expect(confirm).toBeVisible()
    await expect(confirm).toContainText('Se mudares agora, perdes essas alterações.')
    await expect(confirm.getByRole('button', { name: 'Mudar e perder alterações' })).toBeVisible()
    await confirm.getByRole('button', { name: 'Cancelar' }).click()
    await expect(confirm).toBeHidden()
    await expect(pill).toBeFocused()
    await expect(pill).toHaveAttribute('data-state', 'lost') // nothing changed
  })
})

for (const theme of ['light', 'dark'] as const) {
  for (const w of [768, 1024, 1280] as const) {
    test(`axe: the top bar and a page at ${w} px (${theme})`, async ({ page, workspace, axeCheck }) => {
      await page.addInitScript((t) => localStorage.setItem('financial-tool:theme', t), theme)
      await page.setViewportSize({ width: w, height: 800 })
      await page.goto(`/?ws=${workspace.id}#despesas`)
      await expect(page.getByRole('heading', { level: 1, name: /Despesas/ })).toBeVisible()
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      await page.waitForLoadState('networkidle')
      await axeCheck(page, `topbar-${w}-${theme}`)
      // with the folder popover open
      await bar(page).getByRole('button', { name: /: Guardado$/ }).click()
      await expect(page.getByRole('dialog').filter({ has: page.getByRole('button', { name: 'Mudar de pasta' }) })).toBeVisible()
      await axeCheck(page, `topbar-${w}-${theme}-popover`)
    })
  }
}
