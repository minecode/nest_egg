/**
 * Redesign M2: the dev-only component gallery (/__galeria, frontend/src/gallery/).
 * - dev: it renders, passes axe in both themes, and the primitives behave with the keyboard in a real
 *   browser (native <dialog> focus trap and return, useConfirm, popover, tabs, segmented control).
 *   It also measures the thousands separator with Plus Jakarta Sans (design review of M1).
 * - prod: the built app has no gallery; /__galeria shows the app.
 * - Opt-in review screenshots (light, dark, reduced motion, an open dialog) when PDM_SHOTS_DIR is set,
 *   like visual-shots.spec.ts. Everything on the page is invented data.
 */
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { expect, test } from '../fixtures/test'

const OUT = process.env.PDM_SHOTS_DIR

/** Entry fades (dialog, empty state) run even with reduced motion; axe must not read a half-faded colour. */
async function settled(page: Page) {
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity))
}

async function openGallery(page: Page, theme: 'light' | 'dark' = 'light', motion: 'reduced' | 'full' = 'reduced') {
  await page.addInitScript(([t, m]) => {
    localStorage.setItem('financial-tool:theme', t)
    localStorage.setItem('financial-tool:motion', m)
  }, [theme, motion] as const)
  await page.goto('/__galeria')
  await expect(page.getByRole('heading', { level: 1, name: 'Galeria de componentes' })).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  await settled(page)
}

test.describe('component gallery (dev)', () => {
  test.skip(({ mode }) => mode !== 'dev', 'the gallery exists only in the dev server')

  for (const theme of ['light', 'dark'] as const) {
    test(`renders and passes axe in the ${theme} theme`, async ({ page, axeCheck }) => {
      await openGallery(page, theme)
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      await axeCheck(page, `gallery ${theme}`)
      await page.getByRole('button', { name: 'Abrir diálogo' }).click()
      await expect(page.getByRole('dialog', { name: 'Adicionar despesa' })).toBeVisible()
      await settled(page)
      await axeCheck(page, `gallery ${theme}, dialog open`)
    })
  }

  test('dialog: focus goes in, Tab stays inside, Esc closes and focus returns', async ({ page }) => {
    await openGallery(page)
    const opener = page.getByRole('button', { name: 'Abrir diálogo' })
    await opener.click()
    const dialog = page.getByRole('dialog', { name: 'Adicionar despesa' })
    await expect(dialog).toBeVisible()
    await expect(dialog.getByRole('textbox', { name: 'Valor (€)' })).toBeFocused()
    // the rest of the page is inert while the modal is open: Tab cycles through the dialog and, like
    // any native modal <dialog>, may pass through the browser's own UI (focus on <body>), never the page
    const seen = new Set<string>()
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Tab')
      const where = await page.evaluate(() => {
        const a = document.activeElement
        if (!a || a === document.body) return 'browser'
        return a.closest('dialog[open]') ? `dialog:${a.getAttribute('aria-label') ?? a.textContent?.trim() ?? a.tagName}` : `page:${a.tagName}`
      })
      expect(where).not.toMatch(/^page:/)
      seen.add(where)
    }
    expect([...seen].filter((w) => w.startsWith('dialog:')).length).toBeGreaterThanOrEqual(3)
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expect(opener).toBeFocused()
  })

  test('a toast shown over a modal dialog can be reached and closed (it is not left in the inert page)', async ({ page, axeCheck }) => {
    await openGallery(page)
    await page.getByRole('button', { name: 'Abrir diálogo' }).click()
    const dialog = page.getByRole('dialog', { name: 'Adicionar despesa' })
    await dialog.getByRole('button', { name: 'Mostrar aviso' }).click()
    const toast = page.getByRole('status').filter({ hasText: 'Ficheiro lido outra vez.' })
    await expect(toast).toBeVisible()
    expect(await toast.evaluate((el) => !!el.closest('dialog[open]'))).toBe(true)
    await settled(page)
    await axeCheck(page, 'gallery, toast over a dialog')
    // keyboard: the toast's own button is focusable from inside the modal
    const close = toast.getByRole('button', { name: 'Fechar' })
    await close.focus()
    await expect(close).toBeFocused()
    await close.click()
    await expect(toast).toBeHidden()
    await expect(dialog).toBeVisible()
    // after the dialog closes, new toasts appear in the page again
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await page.getByRole('button', { name: 'Informação' }).click()
    await expect(page.getByRole('status').filter({ hasText: 'Ficheiro lido outra vez.' })).toBeVisible()
  })

  test('Esc on a tooltip inside a dialog hides the tooltip; the next Esc closes the dialog', async ({ page }) => {
    await openGallery(page)
    await page.getByRole('button', { name: 'Abrir diálogo' }).click()
    const dialog = page.getByRole('dialog', { name: 'Adicionar despesa' })
    const trigger = dialog.getByRole('button', { name: 'Ler outra vez' })
    await trigger.focus()
    const tip = page.getByRole('tooltip', { name: 'Volta a ler o ficheiro de dados da pasta.' })
    await expect(tip).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(tip).toBeHidden()
    await expect(dialog).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
  })

  test('the backdrop closes the dialog only for a click that starts on it', async ({ page }) => {
    await openGallery(page)
    await page.getByRole('button', { name: 'Abrir diálogo' }).click()
    const dialog = page.getByRole('dialog', { name: 'Adicionar despesa' })
    await expect(dialog).toBeVisible()
    await settled(page)
    const box = (await dialog.boundingBox())!
    // pressed inside the dialog, released on the backdrop (a text selection dragged out): stays open
    await page.mouse.move(box.x + box.width / 2, box.y + 20)
    await page.mouse.down()
    await page.mouse.move(10, 10)
    await page.mouse.up()
    await expect(dialog).toBeVisible()
    // a click on the backdrop closes it
    await page.mouse.click(10, 10)
    await expect(dialog).toBeHidden()
  })

  test('useConfirm: Cancelar first, the answer closes it and focus returns', async ({ page }) => {
    await openGallery(page)
    const opener = page.getByRole('button', { name: 'Confirmar apagar' })
    await opener.click()
    const question = page.getByRole('alertdialog', { name: 'Apagar o objetivo «Férias»?' })
    await expect(question).toBeVisible()
    await expect(question.getByRole('button', { name: 'Cancelar' })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(question).toBeHidden()
    await expect(opener).toBeFocused()
    await opener.click()
    await question.getByRole('button', { name: 'Apagar objetivo' }).click()
    await expect(question).toBeHidden()
    await expect(opener).toBeFocused()
  })

  test('popover opens from its button, Esc closes it and focus returns', async ({ page }) => {
    await openGallery(page)
    const trigger = page.getByRole('button', { name: 'Estado da pasta' })
    await trigger.focus()
    await page.keyboard.press('Enter')
    const pop = page.getByRole('dialog', { name: 'Guardado agora mesmo' })
    await expect(pop).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(pop).toBeHidden()
    await expect(trigger).toBeFocused()
  })

  test('tabs and the segmented control move with the arrow keys', async ({ page }) => {
    await openGallery(page)
    const tabs = page.getByRole('tablist', { name: 'Resumo do ano' })
    await tabs.getByRole('tab', { name: 'Despesas' }).focus()
    await page.keyboard.press('ArrowRight')
    await expect(tabs.getByRole('tab', { name: 'Receitas' })).toBeFocused()
    await expect(tabs.getByRole('tab', { name: 'Receitas' })).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByRole('tabpanel', { name: 'Receitas' })).toBeVisible()
    await page.keyboard.press('End')
    await expect(tabs.getByRole('tab', { name: 'Contas' })).toBeFocused()

    const period = page.getByRole('radiogroup', { name: 'Período' })
    await period.getByRole('radio', { name: 'Mês' }).focus()
    await page.keyboard.press('ArrowRight')
    await expect(period.getByRole('radio', { name: 'Ano' })).toBeFocused()
    await expect(period.getByRole('radio', { name: 'Ano' })).toBeChecked()
  })

  test('thousands separator widths with Plus Jakarta Sans (review data, logged)', async ({ page }) => {
    await openGallery(page)
    const widths = await page.evaluate(() => {
      const probe = (text: string, cls: string) => {
        const s = document.createElement('span')
        s.className = cls
        s.textContent = text
        document.querySelector('main')!.append(s)
        const w = s.getBoundingClientRect().width
        s.remove()
        return w
      }
      const out: Record<string, Record<string, number>> = {}
      for (const cls of ['ui-money', 'ui-money ui-money--kpi']) {
        out[cls] = {
          digit: probe('0', cls),
          nbsp: probe(' ', cls),
          nnbsp: probe(' ', cls),
          thin: probe(' ', cls),
        }
      }
      return out
    })
    test.info().annotations.push({ type: 'separator widths (px)', description: JSON.stringify(widths) })
    for (const w of Object.values(widths)) {
      // every candidate renders (no tofu/zero width) and stays narrower than a digit
      for (const k of ['nbsp', 'nnbsp', 'thin'] as const) {
        expect(w[k]).toBeGreaterThan(0)
        expect(w[k]).toBeLessThan(w.digit)
      }
    }
  })
})

test('the built app has no gallery: /__galeria shows the app', async ({ page, mode }) => {
  test.skip(mode !== 'prod', 'prod project only')
  await page.goto('/__galeria')
  await expect(page.locator('#root')).not.toBeEmpty()
  await expect(page.getByRole('heading', { name: 'Galeria de componentes' })).toHaveCount(0)
  expect(await page.locator('script[src]').evaluateAll((s) => s.map((e) => e.getAttribute('src')))).not.toContainEqual(
    expect.stringMatching(/[Gg]allery/),
  )
})

test.describe('gallery review shots', () => {
  test.skip(!OUT, 'set PDM_SHOTS_DIR to write review screenshots')
  test.skip(({ mode }) => mode !== 'dev', 'dev project only')

  for (const [theme, motion] of [['light', 'reduced'], ['dark', 'reduced'], ['light', 'full']] as const) {
    test(`gallery, ${theme} theme, ${motion} motion`, async ({ page }) => {
      await mkdir(OUT!, { recursive: true })
      await openGallery(page, theme, motion)
      await page.waitForTimeout(motion === 'full' ? 1500 : 200) // let the count-ups finish
      await page.mouse.move(0, 0)
      const base = join(OUT!, `galeria-${theme}-${motion}`)
      await page.screenshot({ path: `${base}-full.png`, fullPage: true, animations: 'disabled' })
      if (motion === 'reduced') {
        await page.getByRole('button', { name: 'Abrir diálogo' }).click()
        await expect(page.getByRole('dialog', { name: 'Adicionar despesa' })).toBeVisible()
        await settled(page)
        await page.screenshot({ path: `${base}-dialogo.png`, animations: 'disabled' })
        await page.keyboard.press('Escape')
        await page.getByRole('button', { name: 'Confirmar apagar' }).click()
        await expect(page.getByRole('alertdialog')).toBeVisible()
        await settled(page)
        await page.screenshot({ path: `${base}-confirmar.png`, animations: 'disabled' })
        await page.keyboard.press('Escape')
        await expect(page.getByRole('alertdialog')).toBeHidden()
        await page.getByRole('button', { name: 'Informação' }).click()
        await page.getByRole('button', { name: 'Sucesso com Desfazer' }).click()
        await expect(page.locator('.ui-toast__undo')).toBeVisible()
        await page.mouse.move(0, 0)
        await page.screenshot({ path: `${base}-avisos.png`, animations: 'disabled' })
      }
    })
  }
})
