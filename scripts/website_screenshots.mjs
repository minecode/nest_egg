// Regenerates the app screenshots of the promotional site (website/assets/screens/*.webp) from the
// in-browser demo: the synthetic workbook of backend/pyodide/make_demo.mjs, never real data.
//   node scripts/website_screenshots.mjs                      builds the worker app and serves it on :15299
//   node scripts/website_screenshots.mjs --url http://127.0.0.1:PORT/   uses a worker build already served
// Each scene is shot in light and dark, at 2x, then saved as WebP at 1x and 2x, in up to three crops:
//   wide    the app in a 1440px window (only the hero, on screens wider than 1024px)
//   medium  the app in a 1024px window: the tour on tablets and computers, the hero up to 1024px
//   narrow  one card, a few hundred px wide, so the text stays readable on phones (up to 640px)
// The sizes it prints are the width and height attributes of the <img>/<source> elements in
// website/index.html and website/pt/index.html: it checks both pages and fails if they differ.
// The two goals are added in the demo by this script (the demo keeps nothing). The demo strip
// («Estás a ver dados de exemplo») is hidden: the «Dados de exemplo» indicator stays in the top bar.
// Needs the e2e Playwright (cd e2e && npm ci), frontend/node_modules, backend/.venv and the Pyodide wheels
// (cd backend/pyodide && npm ci && ./fetch_wheels.sh). Offline once those are in place.
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '../e2e/node_modules/playwright/index.mjs'

const repo = join(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(repo, 'website', 'assets', 'screens')
const PAD = 14 // app background kept around a crop, in CSS px
const QUALITY = 0.86

/** One crop: `vw` is the app window width; the crop is the union of the `sels` boxes. `bar` keeps the
 *  app's top bar (the hero). `width` lays the first selector out at that width first (a card as it looks
 *  in a narrower window, readable on a phone). `until` ends the crop above that element, `maxHeight`
 *  after that many px: the rest of a long card is left out. `from` leaves the first selectors out of the
 *  crop (they are only laid out with `width`). `select` clicks that element first. `pad` replaces PAD. */
const SCENES = [
  { name: 'overview', hash: 'dashboard', crops: {
    wide: { vw: 1440, sels: ['.dash-geral__disp', '.dash-geral__auto'], bar: true },
    // 1280, not 1024: at 1024 the overview cards cut their own labels short
    medium: { vw: 1280, sels: ['.dash-geral__disp', '.dash-geral__auto'], bar: true },
    narrow: { vw: 1280, sels: ['.dash-geral__nw'] } } },
  { name: 'year', hash: 'dashboard/ano', crops: {
    medium: { vw: 1024, sels: ['.dash-ano__income', '.dash-ano__chart'] },
    narrow: { vw: 1024, sels: ['.dash-ano__chart'], width: 560 } } },
  { name: 'spending', hash: 'despesas', crops: {
    medium: { vw: 1100, sels: ['.dash-desp__table', '.dash-desp__largest'] }, // at 1024 the table's title is cut short
    // the table without its title row, which is cut short at this width: the column names, then the first group
    narrow: { vw: 1024, sels: ['.dash-desp__table', '.dash-desp__table .dash-desp__list'], from: 1, width: 620, maxHeight: 200, pad: 6 } } },
  // The card's own header (title and «Desde o início | 2026») wraps when the card is narrow: the phone crop starts below it.
  { name: 'accounts', hash: 'contas', crops: {
    medium: { vw: 1024, sels: ['main section.card:nth-of-type(3)'] },
    narrow: { vw: 1024, sels: ['main section.card:nth-of-type(3)', 'main section.card:nth-of-type(3) .acc-pick', 'main section.card:nth-of-type(3) .chart-frame'], from: 1, width: 560 } } },
  // The second goal is selected, so the first card shows without the selection. The «Chegas lá» figure is
  // left out: its «a projeção não chega lá» reads as a contradiction next to the date above it.
  { name: 'goals', hash: 'planear', select: '.goals > .goal:nth-child(2)', crops: {
    medium: { vw: 1024, sels: ['.goals', '.goal-detail'], until: '.goal-figures > div:nth-child(5)' },
    narrow: { vw: 1024, sels: ['.goals > .goal:first-child'], pad: 10 } } }, // less than the gap: no sliver of the next card
]
const GOALS = [
  { name: 'Entrada da casa', value: '30000', metric: 'poupanca', year: '2028' },
  { name: 'Carteira de investimento', value: '12000', metric: 'investimento', year: '2029' },
]

const arg = (flag) => { const i = process.argv.indexOf(flag); return i > 0 ? process.argv[i + 1] : undefined }
let url = arg('--url')
let server
let tmp
if (!url) {
  tmp = mkdtempSync(join(tmpdir(), 'site-screens-'))
  const frontend = join(repo, 'frontend')
  const vite = join(frontend, 'node_modules', '.bin', 'vite')
  const run = (cmd, args, env = {}) => {
    const r = spawnSync(cmd, args, { cwd: frontend, stdio: 'inherit', env: { ...process.env, ...env } })
    if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed`)
  }
  run('npm', ['run', '--silent', 'engine'])
  run(vite, ['build', '--outDir', join(tmp, 'dist'), '--emptyOutDir', '--logLevel', 'warn'], { VITE_ENGINE: 'worker' })
  const port = 15299
  server = spawn(vite, ['preview', '--outDir', join(tmp, 'dist'), '--port', String(port), '--strictPort', '--host', '127.0.0.1', '--bypass-lock'], { cwd: frontend, stdio: 'ignore' })
  url = `http://127.0.0.1:${port}/`
  for (let i = 0; ; i++) {
    try { if ((await fetch(url)).ok) break } catch { /* not up yet */ }
    if (i > 100) throw new Error('vite preview did not start')
    await new Promise((r) => setTimeout(r, 300))
  }
}

const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, reducedMotion: 'reduce', colorScheme: 'light' })
  const encoder = await browser.newPage()
  await page.goto(new URL('?demo#planear/objetivos/novo', url).href)
  await page.getByLabel('Nome').waitFor({ timeout: 120_000 })
  for (const [i, g] of GOALS.entries()) {
    if (i > 0) await page.getByRole('button', { name: 'Adicionar objetivo' }).first().click()
    await page.getByLabel('Nome').fill(g.name)
    await page.getByLabel('Valor objetivo (€)').fill(g.value)
    await page.getByLabel('Medido em').selectOption(g.metric)
    await page.getByRole('spinbutton', { name: 'Ano' }).fill(g.year)
    await page.getByRole('button', { name: 'Guardar objetivo' }).click()
    await page.getByText(g.name, { exact: true }).first().waitFor()
  }
  await page.addStyleTag({ content: '.storage-demo { display: none !important }' })
  rmSync(outDir, { recursive: true, force: true })
  mkdirSync(outDir, { recursive: true })

  const sizes = []
  const dims = new Map()
  for (const vw of [...new Set(SCENES.flatMap((sc) => Object.values(sc.crops).map((c) => c.vw)))]) {
    await page.setViewportSize({ width: vw, height: 900 })
    for (const scene of SCENES) {
      const crops = Object.entries(scene.crops).filter(([, c]) => c.vw === vw)
      if (!crops.length) continue
      await page.evaluate((h) => { location.hash = h }, scene.hash)
      await page.locator(crops[0][1].sels[0]).first().waitFor()
      if (scene.select) await page.locator(scene.select).click()
      await page.mouse.move(0, 0) // no hover or tooltip left over
      await page.evaluate(() => document.fonts.ready)
      await page.waitForTimeout(1200) // charts settle
      for (const scheme of ['light', 'dark']) {
        await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' })
        for (const [variant, crop] of crops) {
          const style = crop.width && await page.addStyleTag({ content: `${crop.sels[0]} { width: ${crop.width}px; justify-self: start; }` })
          await page.waitForTimeout(style ? 800 : 400)
          const clip = await page.evaluate(({ sels, from = 0, bar, until, maxHeight, pad }) => {
            const boxes = sels.slice(from).flatMap((s) => [...document.querySelectorAll(s)]).map((el) => el.getBoundingClientRect())
            const x0 = Math.min(...boxes.map((b) => b.left)), y0 = Math.min(...boxes.map((b) => b.top))
            const x1 = Math.max(...boxes.map((b) => b.right))
            let y1 = Math.max(...boxes.map((b) => b.bottom)) + pad
            if (until) y1 = document.querySelector(until).getBoundingClientRect().top - 2
            if (maxHeight) y1 = Math.min(y1, y0 - pad + maxHeight)
            const sy = window.scrollY
            if (bar) return { x: 0, y: sy, width: document.documentElement.clientWidth, height: Math.round(y1) }
            return { x: Math.round(x0 - pad), y: Math.round(y0 + sy - pad), width: Math.round(x1 - x0 + 2 * pad), height: Math.round(y1 - y0 + pad) }
          }, { pad: PAD, ...crop })
          const png = await page.screenshot({ clip, fullPage: true, animations: 'disabled' })
          if (style) await style.evaluate((el) => el.remove())
          const base = `${scene.name}-${variant}-${scheme}`
          const files = await encoder.evaluate(async ({ b64, w, q }) => {
            const bmp = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob())
            const out = []
            for (const width of [w, w * 2]) {
              const height = Math.round((bmp.height * width) / bmp.width)
              const c = new OffscreenCanvas(width, height)
              const ctx = c.getContext('2d')
              ctx.imageSmoothingQuality = 'high'
              ctx.drawImage(bmp, 0, 0, width, height)
              const blob = await c.convertToBlob({ type: 'image/webp', quality: q })
              const bytes = new Uint8Array(await blob.arrayBuffer())
              let s = ''
              for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
              out.push({ width, height, b64: btoa(s) })
            }
            return out
          }, { b64: png.toString('base64'), w: clip.width, q: QUALITY })
          files.forEach((f, i) => writeFileSync(join(outDir, `${base}@${i + 1}x.webp`), Buffer.from(f.b64, 'base64')))
          dims.set(base, files.map((f) => [f.width, f.height]))
          sizes.push(`${base}: ${files[0].width}×${files[0].height} (${files.map((f) => `${Math.round(f.b64.length * 0.75 / 1024)} kB`).join(', ')})`)
        }
      }
    }
  }
  console.log(sizes.join('\n'))
  checkPages(dims)
} finally {
  await browser.close()
  server?.kill()
  if (tmp) rmSync(tmp, { recursive: true, force: true })
}

/** The pages must name every picture with its real sizes: `X@1x.webp 1404w, X@2x.webp 2808w` and,
 *  on the same <source> or <img>, width="1404" height="928". Fails (exit 1) on any difference. */
function checkPages(dims) {
  const problems = []
  for (const rel of ['website/index.html', 'website/pt/index.html']) {
    const html = readFileSync(join(repo, rel), 'utf8')
    const tags = html.match(/<(source|img)\b[^>]*\/assets\/screens\/[^>]*>/g) ?? []
    const used = new Set()
    for (const tag of tags) {
      const refs = [...tag.matchAll(/\/assets\/screens\/([a-z]+-(?:wide|medium|narrow)-(?:light|dark))@(\d)x\.webp(?: (\d+)w)?/g)]
      for (const [, base, x, w] of refs) {
        used.add(base)
        const d = dims.get(base)
        if (!d) { problems.push(`${rel}: ${base} is not generated`); continue }
        if (w && Number(w) !== d[x - 1][0]) problems.push(`${rel}: ${base}@${x}x is ${d[x - 1][0]}w, not ${w}w`)
      }
      const [, base] = refs[0]
      const wh = [/ width="(\d+)"/.exec(tag)?.[1], / height="(\d+)"/.exec(tag)?.[1]].map(Number)
      const d = dims.get(base)
      if (d && (wh[0] !== d[0][0] || wh[1] !== d[0][1])) problems.push(`${rel}: ${base} needs width="${d[0][0]}" height="${d[0][1]}"`)
    }
    for (const base of dims.keys()) if (!used.has(base)) problems.push(`${rel}: ${base} is not used`)
  }
  if (problems.length) { console.error(problems.join('\n')); process.exitCode = 1 } else console.log('website/index.html and website/pt/index.html match the pictures.')
}
