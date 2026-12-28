/**
 * Dialogs and side panels on a phone (#283, docs/design/telemovel/telemovel.md §4–§5, ADR-0011), at 320 and 390 px
 * with touch:
 * - forms and content are full screen, confirmations a bottom sheet; side panels full screen under the top bar;
 * - nothing runs past the window and nothing scrolls sideways; the body scrolls, the main action stays in view;
 * - «Fechar» is a 44 px target; opening does not open the keyboard (the focus is on the title, D7);
 * - Esc closes and gives the focus back to the opener.
 * The keyboard itself (iPhone, Android) is checked on real phones (#296). Synthetic data only.
 */
import type { Locator, Page } from '@playwright/test'
import { addEntriesThisMonth } from '../fixtures/layout'
import { API_URL } from '../fixtures/paths'
import { expect, test } from '../fixtures/test'

const WIDTHS = [320, 390] as const

test.use({ hasTouch: true })

async function open(page: Page, ws: string, route: string) {
  await page.goto(`/?ws=${ws}#${route}`)
  await page.reload()
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(page.locator('main [aria-busy="true"]')).toHaveCount(0)
  await page.evaluate(() => document.fonts.ready)
}

type Fit = { box: { left: number; top: number; right: number; bottom: number }; vw: number; vh: number; sideways: string[] }

/** Where the surface is, and every element inside it that scrolls sideways or runs past the window. */
async function fit(surface: Locator): Promise<Fit> {
  return surface.evaluate((el) => {
    const r = el.getBoundingClientRect()
    const sideways: string[] = []
    for (const e of [el, ...el.querySelectorAll('*')]) {
      const s = getComputedStyle(e)
      const b = e.getBoundingClientRect()
      // «hidden» counts too: a side panel's body clips what does not fit, and it can never be reached
      if (b.width > 1 && !e.closest('.sr-only') && e.scrollWidth > e.clientWidth + 1 && ['auto', 'scroll', 'hidden'].includes(s.overflowX)) sideways.push(`scrolls sideways: ${e.className}`)
      if (b.width > 1 && b.height > 1 && !e.closest('.sr-only') && (b.left < -1 || b.right > innerWidth + 1)) {
        sideways.push(`past the window (${Math.round(b.left)}–${Math.round(b.right)}): ${e.tagName.toLowerCase()}.${e.className}`)
      }
    }
    return { box: { left: r.left, top: r.top, right: r.right, bottom: r.bottom }, vw: innerWidth, vh: innerHeight, sideways: sideways.slice(0, 5) }
  })
}

async function inView(page: Page, target: Locator, what: string) {
  const b = (await target.boundingBox())!
  const vh = await page.evaluate(() => innerHeight)
  expect(b.y, `${what}: top in view`).toBeGreaterThanOrEqual(-1)
  expect(b.y + b.height, `${what}: bottom in view`).toBeLessThanOrEqual(vh + 1)
}

async function closeTarget(surface: Locator) {
  const b = (await surface.getByRole('button', { name: 'Fechar' }).first().boundingBox())!
  expect(b.width, '«Fechar» width').toBeGreaterThanOrEqual(43.5)
  expect(b.height, '«Fechar» height').toBeGreaterThanOrEqual(43.5)
}

/** Buttons and fields shorter than the touch size. */
const small = (surface: Locator) => surface.locator('button, label.button, select, input:not([type=checkbox]):not([type=radio])').evaluateAll((els) => els
  .map((e) => ({ h: e.getBoundingClientRect().height, name: e.getAttribute('aria-label') ?? e.textContent ?? '' }))
  .filter((x) => x.h > 1 && x.h < 43.5).map((x) => `${Math.round(x.h)} px: ${x.name.slice(0, 30)}`))

test.describe('phones (#283): dialogs and side panels', () => {
  for (const w of WIDTHS) {
    test(`«Adicionar» is full screen at ${w} px: every kind fits, the button stays in view, Esc gives the focus back`, async ({ page, workspace }) => {
      await page.setViewportSize({ width: w, height: 700 })
      await open(page, workspace.id, 'dashboard')
      const opener = page.locator('main .page-action').first()
      await opener.click()
      const dialog = page.getByRole('dialog', { name: 'Adicionar' })
      await expect(dialog).toBeVisible()
      // D7: the title has the focus, no field (no keyboard)
      await expect(dialog.getByRole('heading', { name: 'Adicionar' })).toBeFocused()
      await page.waitForTimeout(400) // the enter transition
      const f = await fit(dialog)
      expect(f.box, 'full screen').toEqual({ left: 0, top: 0, right: f.vw, bottom: f.vh })
      expect(f.sideways).toEqual([])
      await closeTarget(dialog)
      // the kinds in a 2 × 2 grid
      const kinds = dialog.getByRole('radiogroup').first().getByRole('radio')
      await expect(kinds).toHaveCount(4)
      const tops = new Set<number>()
      for (const k of await kinds.all()) {
        const b = (await k.boundingBox())!
        expect(b.height, 'kind height').toBeGreaterThanOrEqual(43.5)
        tops.add(Math.round(b.y))
      }
      expect(tops.size, 'two rows of kinds').toBe(2)
      for (const kind of ['Despesa', 'Vencimento', 'Outra receita', 'Acontecimento']) {
        await dialog.getByRole('radio', { name: kind }).click()
        const submit = dialog.locator('.form-actions button[type=submit]').first()
        await expect(submit).toBeVisible()
        await inView(page, submit, `${kind}: the main action`)
        expect((await fit(dialog)).sideways, kind).toEqual([])
        expect(await small(dialog), `${kind}: touch targets`).toEqual([])
        // the fields have 16 px text (no zoom on focus in Safari)
        const sizes = await dialog.locator('input:not([type=checkbox]):not([type=radio]), select').evaluateAll((els) => els.map((e) => getComputedStyle(e).fontSize))
        expect(new Set(sizes), `${kind}: field text size`).toEqual(new Set(['16px']))
      }
      await page.keyboard.press('Escape')
      await expect(dialog).toBeHidden()
      await expect(opener).toBeFocused()
    })
  }

  test('the emergency fund: full screen with the remove button on its own row; the confirmation is a bottom sheet', async ({ page, request, workspace }) => {
    const res = await request.put(`${API_URL}/api/w/${workspace.id}/emergency-fund`, { data: { target: { kind: 'months', value: 6 }, source: { kind: 'savings' } } })
    expect(res.ok(), `set the emergency fund: HTTP ${res.status()}`).toBeTruthy()
    await page.setViewportSize({ width: 360, height: 700 })
    await open(page, workspace.id, 'planear/autonomia')
    await page.getByRole('region', { name: 'Fundo de emergência' }).getByRole('button', { name: 'Editar fundo' }).click()
    const dialog = page.getByRole('dialog', { name: 'Editar fundo de emergência' })
    await expect(dialog).toBeVisible()
    await page.waitForTimeout(400)
    const f = await fit(dialog)
    expect(f.box, 'full screen').toEqual({ left: 0, top: 0, right: f.vw, bottom: f.vh })
    expect(f.sideways).toEqual([])
    const save = dialog.getByRole('button', { name: 'Guardar fundo' })
    const cancel = dialog.getByRole('button', { name: 'Cancelar' })
    const remove = dialog.getByRole('button', { name: 'Remover fundo' })
    await inView(page, save, 'Guardar fundo')
    const [s, c, r] = [(await save.boundingBox())!, (await cancel.boundingBox())!, (await remove.boundingBox())!]
    // Cancelar and the main action in equal halves, the main one on the right; «Remover fundo» above, on the left
    expect(Math.abs(s.width - c.width), 'equal halves').toBeLessThanOrEqual(1)
    expect(s.x, 'main action on the right').toBeGreaterThan(c.x)
    expect(r.y + r.height, 'remove above').toBeLessThanOrEqual(c.y)
    for (const b of [s, c, r]) expect(b.height, 'button height').toBeGreaterThanOrEqual(43.5)
    // the value ends before its suffix («meses»): the input's room for it is wider than the word
    const clash = await dialog.locator('.ui-number').first().evaluate((n) => {
      const input = n.querySelector('input')!
      const text = n.querySelector('.ui-number__suffix')!
      const contentEnd = input.getBoundingClientRect().right - parseFloat(getComputedStyle(input).paddingInlineEnd)
      const range = document.createRange()
      range.selectNodeContents(text)
      return contentEnd - range.getBoundingClientRect().left
    })
    expect(clash, 'the value runs under the suffix').toBeLessThanOrEqual(0)

    await remove.click()
    const sheet = page.getByRole('alertdialog', { name: 'Remover o fundo de emergência?' })
    await expect(sheet).toBeVisible()
    await expect(sheet.getByRole('button', { name: 'Cancelar' })).toBeFocused()
    await page.waitForTimeout(400)
    const g = await fit(sheet)
    expect(g.box.left, 'sheet: full width').toBeCloseTo(0, 0)
    expect(g.box.right, 'sheet: full width').toBeCloseTo(g.vw, 0)
    expect(g.box.bottom, 'sheet: at the bottom').toBeCloseTo(g.vh, 0)
    expect(g.box.top, 'sheet: the context above stays in view').toBeGreaterThan(0)
    expect(g.sideways).toEqual([])
    await page.keyboard.press('Escape')
    await expect(sheet).toBeHidden()
    await expect(remove).toBeFocused()
  })

  for (const w of WIDTHS) {
    test(`side panels at ${w} px: full screen under the top bar, which stays usable; Esc gives the focus back`, async ({ page, workspace }) => {
      await page.setViewportSize({ width: w, height: 700 })
      await addEntriesThisMonth(page, workspace.id)
      await open(page, workspace.id, 'dashboard')
      const topbar = (await page.locator('.topbar').boundingBox())!

      const more = page.getByRole('region', { name: 'Disponível agora' }).getByRole('button', { name: 'Ver últimos meses' })
      await more.click()
      let panel = page.getByRole('dialog', { name: 'Disponível agora' })
      await expect(panel).toBeVisible()
      await expect(panel.getByRole('button', { name: 'Fechar' })).toBeFocused()
      await page.waitForTimeout(400)
      let f = await fit(panel)
      expect(f.box.left, 'from the left edge').toBeCloseTo(0, 0)
      expect(f.box.right, 'to the right edge').toBeCloseTo(f.vw, 0)
      expect(f.box.top, 'under the top bar').toBeCloseTo(topbar.y + topbar.height, 0)
      expect(f.box.bottom, 'to the bottom').toBeCloseTo(f.vh, 0)
      expect(f.sideways).toEqual([])
      await closeTarget(panel)
      // over the bottom bar
      const covered = await page.evaluate(() => {
        const nav = document.querySelector('.bottomnav')!.getBoundingClientRect()
        return document.elementFromPoint(nav.left + nav.width / 2, nav.top + nav.height / 2)?.closest('.ui-side-panel') != null
      })
      expect(covered, 'the panel covers the bottom bar').toBe(true)
      await expect(page.locator('.topbar')).not.toHaveAttribute('inert')
      await page.keyboard.press('Escape')
      await expect(panel).toBeHidden()
      await expect(more).toBeFocused()

      // «Por completar», from the top bar
      const counter = page.locator('.topbar-rec-count')
      await counter.click()
      panel = page.getByRole('dialog', { name: 'Por completar' })
      await expect(panel).toBeVisible()
      await page.waitForTimeout(400)
      f = await fit(panel)
      expect(f.box.right, 'Por completar: to the right edge').toBeCloseTo(f.vw, 0)
      expect(f.sideways, 'Por completar').toEqual([])
      await page.keyboard.press('Escape')
      await expect(counter).toBeFocused()
    })
  }

  for (const w of WIDTHS) {
    test(`the panels with tables and expenses at ${w} px: every column readable, 44 px targets`, async ({ page, workspace }) => {
      await page.setViewportSize({ width: w, height: 700 })
      await open(page, workspace.id, 'dashboard')
      await page.getByRole('button', { name: 'Ver categorias e últimas despesas' }).click()
      const month = page.getByRole('dialog', { name: /até agora$/ })
      await expect(month.getByRole('columnheader', { name: 'Diferença' }).first()).toBeVisible()
      await page.waitForTimeout(400)
      expect((await fit(month)).sideways, 'the month').toEqual([])
      expect(await small(month), 'the month: touch targets').toEqual([])
      await page.keyboard.press('Escape')

      await addEntriesThisMonth(page, workspace.id)
      await open(page, workspace.id, 'despesas')
      // in the month on screen (the current one), whatever today is
      await page.getByRole('list', { name: /^Categorias de / }).getByRole('button', { name: /^Supermercados, / }).click()
      const category = page.getByRole('dialog', { name: /^Supermercados · / })
      await expect(category.getByRole('button', { name: 'Editar' }).first()).toBeVisible()
      await page.waitForTimeout(400)
      expect((await fit(category)).sideways, 'a category').toEqual([])
      expect(await small(category), 'a category: touch targets').toEqual([])
      // not dimmed until hovered: there is no hover on touch
      await expect(category.locator('.actions').first()).toHaveCSS('opacity', '1')
      await category.getByRole('button', { name: 'Editar' }).first().click()
      expect((await fit(category)).sideways, 'editing an expense').toEqual([])
      expect(await small(category), 'editing an expense: touch targets').toEqual([])
    })
  }

  test('«Pastas» is full screen; with reduced motion the dialogs only fade, quickly', async ({ page, workspace }) => {
    await page.addInitScript(() => localStorage.setItem('financial-tool:motion', 'reduced'))
    await page.setViewportSize({ width: 320, height: 700 })
    await open(page, workspace.id, 'dashboard')
    await page.locator('.topbar .storage-pill').click()
    await page.getByRole('button', { name: 'Mudar de pasta' }).click()
    await page.getByRole('button', { name: 'Gerir pastas' }).click()
    const dialog = page.getByRole('dialog', { name: 'Pastas' })
    await expect(dialog).toBeVisible()
    const motion = await dialog.evaluate((el) => ({
      duration: getComputedStyle(el).transitionDuration,
      fade: getComputedStyle(document.documentElement).getPropertyValue('--motion-duration-fade').trim(),
      scale: getComputedStyle(document.documentElement).getPropertyValue('--motion-scale').trim(),
    }))
    expect(motion.scale, 'no movement').toBe('0')
    expect(parseFloat(motion.duration) * (motion.duration.endsWith('ms') ? 1 : 1000), 'the short fade').toBe(parseFloat(motion.fade) * (motion.fade.endsWith('ms') ? 1 : 1000))
    await page.waitForTimeout(300)
    const f = await fit(dialog)
    expect(f.box, 'full screen').toEqual({ left: 0, top: 0, right: f.vw, bottom: f.vh })
    expect(f.sideways).toEqual([])
    expect(await small(dialog), 'touch targets').toEqual([])
  })

  test('768 px: the side panel stays on the right, inside the window', async ({ page, workspace }) => {
    await page.setViewportSize({ width: 768, height: 900 })
    await open(page, workspace.id, 'dashboard')
    await page.getByRole('region', { name: 'Disponível agora' }).getByRole('button', { name: 'Ver últimos meses' }).click()
    const panel = page.getByRole('dialog', { name: 'Disponível agora' })
    await expect(panel).toBeVisible()
    await page.waitForTimeout(400)
    const f = await fit(panel)
    expect(f.box.left, 'not full width').toBeGreaterThan(0)
    expect(f.box.right, 'inside the window').toBeLessThanOrEqual(f.vw - 15)
    expect(f.sideways).toEqual([])
  })
})
