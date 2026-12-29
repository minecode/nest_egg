/**
 * Every page, and the main dialogs and panels, from a small phone to a small laptop (#286, MOB-7; telemovel.md §12),
 * in both themes. The rules are in fixtures/layout.ts. It runs in CI, on the built app.
 * What each surface does beyond fitting (focus, keyboard, saving) is in the other specs. Synthetic data only.
 */
import type { Locator, Page } from '@playwright/test'
import { addEntriesThisMonth, layoutProblems, MOUSE, open, outsideWindow, ROUTES, settled, TOUCH } from '../fixtures/layout'
import { API_URL } from '../fixtures/paths'
import { STATEMENT_SAMPLE } from '../fixtures/statement'
import { expect, test } from '../fixtures/test'

const PHONES = [[320, 640], [360, 760], [390, 760], [600, 900]] as const
const SIZES = {
  touch: [...PHONES, [768, 1024], [844, 390]] as const,
  mouse: [[1024, 768]] as const,
}
/** From 768 px Contas keeps the year's grid, which slides in its own frame (telemovel.md §7.5). */
const scrolls = (width: number) => (width >= 768 ? '.table-wrap:has(> .acc-grid)' : '')

/** The page's own check in the light and in the dark theme («Sistema»: the app follows the browser). */
async function inBothThemes(page: Page, check: () => Promise<string[]>): Promise<string[]> {
  const found: string[] = []
  for (const theme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: theme })
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
    found.push(...(await check()).map((p) => `${theme}: ${p}`))
  }
  return found
}

type Surface = { name: string; route: string; open: (page: Page, ws: string) => Promise<Locator> }

const dialog = (page: Page, name?: string | RegExp) => page.getByRole('dialog', name ? { name } : {})
async function openFund(page: Page, ws: string) {
  const res = await page.request.put(`${API_URL}/api/w/${ws}/emergency-fund`, { data: { target: { kind: 'months', value: 6 }, source: { kind: 'savings' } } })
  expect(res.ok(), `set the emergency fund: HTTP ${res.status()}`).toBeTruthy()
  await open(page, ws, 'planear/autonomia')
  await page.getByRole('region', { name: 'Fundo de emergência' }).getByRole('button', { name: 'Editar fundo' }).click()
  return dialog(page, 'Editar fundo de emergência')
}
const SURFACES: Surface[] = [
  ...['Despesa', 'Vencimento', 'Outra receita', 'Acontecimento'].map((kind): Surface => ({
    name: `«Adicionar» › ${kind}`, route: 'dashboard/geral', open: async (page) => {
      await page.locator('main .page-action').first().click()
      await dialog(page, 'Adicionar').getByRole('radio', { name: kind }).click()
      return dialog(page, 'Adicionar')
    },
  })),
  { name: '«Por completar»', route: 'dashboard/geral', open: async (page) => {
    await page.locator('.topbar-rec-count').click()
    return dialog(page, 'Por completar')
  } },
  { name: '«Disponível agora»', route: 'dashboard/geral', open: async (page) => {
    await page.getByRole('button', { name: 'Ver últimos meses' }).click()
    return dialog(page, 'Disponível agora')
  } },
  { name: 'the month so far', route: 'dashboard/geral', open: async (page) => {
    await page.getByRole('button', { name: 'Ver categorias e últimas despesas' }).click()
    return dialog(page, /até agora$/)
  } },
  { name: 'a month of the year', route: 'dashboard/ano', open: async (page) => {
    await page.getByRole('button', { name: /^Ver janeiro de \d{4}$/ }).click()
    return dialog(page, /^Janeiro de \d{4}$/)
  } },
  { name: 'a category in a month', route: 'despesas/tabela', open: async (page) => {
    await page.getByRole('list', { name: /^Categorias de / }).getByRole('button').first().click()
    return dialog(page, / · \S+ de \d{4}$/)
  } },
  { name: 'a payslip', route: 'receitas/vencimentos', open: async (page) => {
    await page.getByRole('list', { name: /^Vencimentos de / }).getByRole('button').first().click()
    return dialog(page, / · \S+ de \d{4}$/)
  } },
  { name: 'an other income', route: 'receitas/outras', open: async (page) => {
    await page.getByRole('list', { name: /^Outras receitas de \d{4}$/ }).getByRole('button').first().click()
    return dialog(page)
  } },
  { name: 'the folder', route: 'dashboard/geral', open: async (page) => {
    await page.locator('.topbar .storage-pill').click()
    return page.locator('.storage-popover:popover-open')
  } },
  { name: '«Pastas»', route: 'dashboard/geral', open: async (page) => {
    await page.locator('.topbar .storage-pill').click()
    await page.getByRole('button', { name: 'Mudar de pasta' }).click()
    await page.getByRole('button', { name: 'Gerir pastas' }).click()
    return dialog(page, 'Pastas')
  } },
  { name: 'the emergency fund', route: 'planear/autonomia', open: openFund },
  { name: 'a confirmation', route: 'planear/autonomia', open: async (page, ws) => {
    await (await openFund(page, ws)).getByRole('button', { name: 'Remover fundo' }).click()
    return page.getByRole('alertdialog')
  } },
]

/** Forms that open in the page itself. */
const FORMS: Surface[] = [
  { name: 'editing an expense', route: 'despesas/tabela', open: async (page) => {
    await page.getByRole('list', { name: /^Categorias de / }).getByRole('button', { name: /^Supermercados/ }).click()
    await dialog(page).getByRole('button', { name: 'Editar' }).first().click()
    return dialog(page)
  } },
  { name: 'the other amounts of a payslip', route: 'receitas/vencimentos', open: async (page) => {
    await page.getByRole('list', { name: /^Vencimentos de / }).getByRole('button').first().click()
    await dialog(page).getByRole('button', { name: /^(Editar outros valores|Adicionar outro valor)$/ }).click()
    return dialog(page)
  } },
  { name: 'the opening balance of the main account', route: 'definicoes/contas', open: async (page) => {
    await page.getByRole('button', { name: 'Editar o saldo inicial da conta principal' }).click()
    return dialog(page, 'Saldo inicial da conta principal')
  } },
  { name: 'the form of an account', route: 'definicoes/contas', open: async (page) => {
    await page.getByRole('button', { name: '+ Conta' }).click()
    return page.locator('body')
  } },
  { name: 'the form of a goal', route: 'planear/objetivos', open: async (page) => {
    await page.getByRole('main').getByRole('button', { name: 'Adicionar objetivo' }).first().click()
    await expect(page.getByRole('button', { name: 'Guardar objetivo' })).toBeVisible()
    return page.locator('body')
  } },
  { name: '«Importar extrato», read', route: 'extrato', open: async (page) => {
    await page.route((url) => url.pathname.endsWith('/statement'), (r) => r.fulfill({ json: STATEMENT_SAMPLE }))
    await page.getByRole('radio', { name: 'Mensal' }).check()
    await page.getByLabel('Ano do extrato').selectOption('2026')
    await page.getByLabel('Mês do extrato').selectOption('11')
    await page.getByLabel('Extrato do banco (PDF)').setInputFiles({ name: 'extrato.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF') })
    await page.getByRole('button', { name: 'Ler extrato' }).click()
    // the list has every movement; the two folded lists under it open too
    await page.getByText('Não registados (2)').click()
    await page.getByText(/^Registadas, mas não aparecem neste extrato/).click()
    return page.locator('body')
  } },
]

/** Open and still: a dialog fading in has not its final place yet. */
const still = (surface: Locator) => surface.evaluate((el) => Promise.all(el.getAnimations({ subtree: true })
  .filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime ?? Infinity)).map((a) => a.finished.catch(() => undefined))).then(() => undefined))

function checks(size: readonly [number, number], target: number) {
  const [width, height] = size
  const options = { target, scrolls: scrolls(width) }

  test(`every page fits at ${width} × ${height}, in both themes`, async ({ page, workspace }) => {
    test.setTimeout(180_000)
    await page.setViewportSize({ width, height })
    const found: string[] = []
    for (const route of ROUTES) {
      await open(page, workspace.id, route)
      found.push(...(await inBothThemes(page, () => layoutProblems(page.locator('body'), options))).map((p) => `#${route}: ${p}`))
    }
    expect(found).toEqual([])
  })

  test(`the dialogs, panels and forms fit at ${width} × ${height}, in both themes`, async ({ page, workspace }) => {
    test.setTimeout(180_000)
    await page.setViewportSize({ width, height })
    await addEntriesThisMonth(page, workspace.id)
    const found: string[] = []
    for (const s of [...SURFACES, ...FORMS]) {
      await open(page, workspace.id, s.route)
      const surface = await s.open(page, workspace.id)
      await expect(surface, s.name).toBeVisible()
      await settled(page)
      await still(surface)
      const own = SURFACES.includes(s)
      found.push(...(await inBothThemes(page, async () => [
        ...(own ? await outsideWindow(surface) : []), ...(await layoutProblems(surface, options)),
      ])).map((p) => `${s.name}: ${p}`))
    }
    expect(found).toEqual([])
  })
}

test.use({ actionTimeout: 10_000 }) // a dialog that does not open fails here, not at the test's time limit
test.beforeEach(async ({ page }) => {
  // «Animações: Reduzidas» (§12): what is measured is the page at rest
  await page.addInitScript(() => localStorage.setItem('financial-tool:motion', 'reduced'))
})

test.describe('touch', () => {
  test.use({ hasTouch: true, isMobile: true })
  for (const size of SIZES.touch) checks(size, TOUCH)

  test('Tab never leaves the focus under the top bar or the bottom bar, on any page (390 px, WCAG 2.4.11)', async ({ page, workspace }) => {
    test.setTimeout(180_000)
    await page.setViewportSize({ width: 390, height: 640 })
    const covered: string[] = []
    for (const route of ROUTES) {
      await open(page, workspace.id, route)
      let stops = 0
      for (; stops < 250; stops++) {
        await page.keyboard.press('Tab')
        const at = await page.evaluate(() => {
          const el = document.activeElement
          if (!el || el === document.body) return 'end'
          if (el.closest('.topbar, .bottomnav')) return null
          // entirely hidden: what shows at the middle of its visible part is one of the bars
          const r = el.getBoundingClientRect()
          const y = Math.min(Math.max(r.top + r.height / 2, 0), innerHeight - 1)
          const x = Math.min(Math.max(r.left + r.width / 2, 0), innerWidth - 1)
          const top = document.elementFromPoint(x, y)
          return r.bottom <= 0 || r.top >= innerHeight || (top && !el.contains(top) && top.closest('.topbar, .bottomnav'))
            ? `${el.tagName.toLowerCase()} «${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 24)}»` : null
        })
        if (at === 'end') break
        if (at) covered.push(`#${route}: ${at}`)
      }
      expect(stops, `#${route}: Tab reached the page`).toBeGreaterThan(5)
      expect(stops, `#${route}: Tab went through the whole page`).toBeLessThan(250)
    }
    expect(covered).toEqual([])
  })

  test('the check finds each problem it is there for', async ({ page, workspace }) => {
    await page.setViewportSize({ width: 390, height: 760 })
    await open(page, workspace.id, 'dashboard/geral')
    // built with the DOM, not from markup: the target CSP refuses innerHTML and inline styles
    type Node = { tag: string; css?: string; text?: string; label?: string; children?: (Node | string)[] }
    const put = (node: Node) => page.evaluate((n) => {
      const build = ({ tag, css = '', text, label, children = [] }: Node): HTMLElement => {
        const e = document.createElement(tag)
        e.style.cssText = css
        if (text) e.textContent = text
        if (label) e.setAttribute('aria-label', label)
        if (e instanceof HTMLAnchorElement) e.href = '#dashboard'
        e.append(...children.map((c) => (typeof c === 'string' ? c : build(c))))
        return e
      }
      document.querySelector('#fault')?.remove()
      const box = build({ tag: 'div', children: [n] })
      box.id = 'fault'
      document.querySelector('main')!.append(box)
    }, node)
    const found = async (node: Node) => {
      await put(node)
      return layoutProblems(page.locator('#fault'), { target: TOUCH })
    }
    const big = 'min-width:44px;min-height:44px'
    expect(await found({ tag: 'button', css: big, text: 'Certo' })).toEqual([])
    expect(await found({ tag: 'p', children: ['Uma frase com ', { tag: 'a', text: 'uma ligação' }, '.'] })).toEqual([])
    expect(await found({ tag: 'div', css: 'width:500px;height:20px', text: 'x' })).toEqual([
      expect.stringMatching(/^the page scrolls sideways: \d+ > 390$/), expect.stringMatching(/^past the window .* div\. «x»$/)])
    expect(await found({ tag: 'div', css: 'width:100px;overflow-x:auto', children: [{ tag: 'div', css: 'width:200px;height:20px', text: 'x' }] }))
      .toEqual(['scrolls sideways (200 > 100): div. «x»'])
    expect(await found({ tag: 'button', css: 'min-width:0;min-height:0;width:30px;height:44px;padding:0', text: 'x' })).toEqual(['target 30×44: button. «x»'])
    expect(await found({ tag: 'a', css: 'display:inline-block;width:80px;height:20px', text: 'Sozinha' })).toEqual(['target 80×20: a. «Sozinha»'])
    // the text of a link that shrank runs over the next one (#359); cut by an ellipsis, it does not
    const narrow = 'display:inline-block;width:60px;height:44px;white-space:nowrap'
    expect(await found({ tag: 'a', css: narrow, text: 'Contas e poupança' })).toEqual([expect.stringMatching(/^text runs \d+ px out of a\. «Contas e poupança»$/)])
    expect(await found({ tag: 'a', css: `${narrow};overflow:hidden;text-overflow:ellipsis`, text: 'Contas e poupança' })).toEqual([])
    expect(await found({ tag: 'p', css: 'font-size:11px', text: 'Letra pequena' })).toEqual(['text 11px: p. «Letra pequena»'])
    expect(await found({ tag: 'input', css: `font-size:14px;${big}`, label: 'Campo' })).toEqual(['field text 14px: input. «Campo»'])
    await put({ tag: 'div', css: 'position:fixed;inset:0 0 auto 0;height:900px' })
    expect(await outsideWindow(page.locator('#fault > div'))).toEqual([expect.stringMatching(/^larger than the window/)])
  })
})

test.describe('mouse', () => {
  for (const size of SIZES.mouse) checks(size, MOUSE)
})
