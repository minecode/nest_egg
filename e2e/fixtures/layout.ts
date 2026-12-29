/**
 * The layout check of phones and tablets (#286, docs/design/telemovel/telemovel.md §12), shared by the specs:
 * what does not fit in the window, or is too small to read or to touch, on the page (or in a dialog) as it is now.
 */
import type { Locator, Page } from '@playwright/test'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { API_URL, REPO_DIR } from './paths'
import { expect } from './test'

type RouteTable = {
  PAGES: string[]
  SUBS: Record<string, [string, string][] | undefined>
  DETAILS: Record<string, Record<string, string> | undefined>
}
// the app's own table of routes: a page added there is checked without touching the specs (the path is not a literal,
// so `tsc -p .` does not take the whole frontend in)
const { PAGES, SUBS, DETAILS } = (await import(pathToFileURL(join(REPO_DIR, 'frontend/src/routing.ts')).href)) as RouteTable

/** Every address of the app: the pages, their sections and their detail pages. */
export const ROUTES = PAGES.flatMap((p) => [
  ...(SUBS[p]?.map(([s]) => `${p}/${s}`) ?? [p]),
  ...Object.keys(DETAILS[p] ?? {}).map((s) => `${p}/${s}`),
])

/** Touch: 44 px (telemovel.md §9); mouse: 24 px (WCAG 2.5.8). */
export const TOUCH = 44
export const MOUSE = 24

/** Opens a page from scratch and waits for its data. */
export async function open(page: Page, ws: string, route: string) {
  await page.goto(`/?ws=${ws}#${route}`)
  await page.reload()
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await settled(page)
}

/** An expense and an other income with no description in the current month, whatever today is: rows to open and to
 *  edit, and entries «Por completar». The synthetic workbook ends in December 2026: from January on, the month and the
 *  year on screen have nothing in them. */
export async function addEntriesThisMonth(page: Page, ws: string) {
  const { today } = (await (await page.request.get(`${API_URL}/api/w/${ws}/meta`)).json()) as { today: string }
  const [year, month] = today.split('-').map(Number)
  for (const [path, data] of [['expenses', { category: 'Supermercados', amount: 12.5 }], ['income/other', { amount: 40 }]] as const) {
    const res = await page.request.post(`${API_URL}/api/w/${ws}/${path}`, { data: { year, month, ...data } })
    expect(res.ok(), `add to ${path}: HTTP ${res.status()}`).toBeTruthy()
  }
}

/** The data is there: nothing busy, no «A carregar…», no list of options still to come; the fonts too. */
export async function settled(page: Page) {
  await expect(page.locator('main :is([aria-busy="true"], .chart-frame__placeholder, select:not(:has(option)))')).toHaveCount(0)
  await expect(page.locator('main').getByText('A carregar…')).toHaveCount(0)
  await page.evaluate(() => document.fonts.ready)
}

/**
 * The problems found inside `root`, each as a line of text (the first 12):
 * - the document, or a box in it, scrolls sideways (the list of sections may, and what `scrolls` names);
 * - something runs past the window;
 * - a target smaller than `target` on either side (a link inside a sentence is exempt);
 * - a text that runs out of its own link or button, over what is next to it (#359);
 * - text under 12 px; on touch, a field under 16 px (Safari zooms in when it gets the focus);
 * - a chart without a height.
 */
export const layoutProblems = (root: Locator, { target, scrolls = '' }: { target: number; scrolls?: string }) => root.evaluate((rootEl, o) => {
  const out: string[] = []
  const vw = document.documentElement.clientWidth
  const label = (e: Element) => `${e.tagName.toLowerCase()}.${[...e.classList].slice(0, 2).join('.')} «${(e.getAttribute('aria-label') ?? e.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 30)}»`
  const size = (r: DOMRect) => `${Math.round(r.width)}×${Math.round(r.height)}`
  const clipped = (e: Element) => !!e.closest('.sr-only, [hidden]') || [e, e.parentElement].some((x) => x && getComputedStyle(x).clipPath.includes('inset(50%)'))
  const shown = (e: Element) => {
    if (e.matches('.skip-link')) return false // above the window until the keyboard reaches it: never a touch target
    const r = e.getBoundingClientRect()
    return r.width > 1 && r.height > 1 && getComputedStyle(e).visibility !== 'hidden' && !clipped(e)
  }
  const ownText = (e: Element) => [...e.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim())
  /** A link (or a button that reads as one) with other words around it in the same block of text (WCAG 2.5.8). */
  const inSentence = (e: Element) => {
    if (!e.matches('a, .link, .dash-link')) return false
    let block = e.parentElement!
    while (getComputedStyle(block).display === 'inline') block = block.parentElement!
    return !/flex|grid/.test(getComputedStyle(block).display) && block.textContent!.trim().length > e.textContent!.trim().length
  }
  /** How far the words of a link or button run out of it. A box in it that clips (an ellipsis) cuts them on purpose. */
  const textOut = (e: Element) => {
    const box = e.getBoundingClientRect()
    const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT)
    let out = 0
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (!n.textContent!.trim() || !shown(n.parentElement!)) continue
      let clips = false
      for (let x = n.parentElement!; !clips; x = x.parentElement!) {
        clips = getComputedStyle(x).overflowX !== 'visible'
        if (x === e) break
      }
      if (clips) continue
      const range = document.createRange()
      range.selectNodeContents(n)
      const t = range.getBoundingClientRect()
      out = Math.max(out, box.left - t.left, t.right - box.right)
    }
    return Math.round(out)
  }
  const mayScroll = ['.subnav', o.scrolls].filter(Boolean).join(', ')

  if (document.scrollingElement!.scrollWidth > vw) out.push(`the page scrolls sideways: ${document.scrollingElement!.scrollWidth} > ${vw}`)
  for (const e of [rootEl, ...rootEl.querySelectorAll('*')]) {
    if (!shown(e)) continue
    const r = e.getBoundingClientRect(), s = getComputedStyle(e)
    if (!e.closest(mayScroll)) {
      if (r.left < -1 || r.right > vw + 1) out.push(`past the window (${Math.round(r.left)}–${Math.round(r.right)}): ${label(e)}`)
      if (['auto', 'scroll'].includes(s.overflowX) && e.scrollWidth > e.clientWidth + 1) out.push(`scrolls sideways (${e.scrollWidth} > ${e.clientWidth}): ${label(e)}`)
    }
    if (parseFloat(s.fontSize) < 12 && ownText(e)) out.push(`text ${s.fontSize}: ${label(e)}`)
  }
  for (const e of rootEl.querySelectorAll('button, a[href], select, textarea, summary, input:not([type=hidden])')) {
    if (!shown(e)) continue
    const field = e.matches('select, textarea, input:not([type=checkbox], [type=radio], [type=color], [type=range], [type=file])')
    if (field && o.target > 24 && parseFloat(getComputedStyle(e).fontSize) < 16) out.push(`field text ${getComputedStyle(e).fontSize}: ${label(e)}`)
    if (e.matches('button, a') && textOut(e) > 1) out.push(`text runs ${textOut(e)} px out of ${label(e)}`)
    if (inSentence(e)) continue
    // the label of a checkbox, a radio, a colour or a file is part of its target
    const t = e.matches('[type=checkbox], [type=radio], [type=color], [type=file]') ? e.closest('label') ?? e : e
    const r = t.getBoundingClientRect()
    if (r.width < o.target - 0.5 || r.height < o.target - 0.5) out.push(`target ${size(r)}: ${label(t)}`)
  }
  for (const e of rootEl.querySelectorAll('.chart-frame__plot:not([hidden])')) {
    // stacked cards: 120 px; in the desktop grid, which never scrolls, a chart takes what is left
    if (shown(e) && e.getBoundingClientRect().height < (o.target > 24 ? 120 : 60)) out.push(`chart ${size(e.getBoundingClientRect())}`)
  }
  return [...new Set(out)].slice(0, 12)
}, { target, scrolls })

/** A dialog, a panel or a popover: larger than the window, or partly outside it. */
export const outsideWindow = (surface: Locator) => surface.evaluate((el) => {
  const r = el.getBoundingClientRect()
  return r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1
    ? [`larger than the window: ${Math.round(r.left)},${Math.round(r.top)}–${Math.round(r.right)},${Math.round(r.bottom)} in ${innerWidth}×${innerHeight}`] : []
})
