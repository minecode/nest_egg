// Regenerates the promotional site's raster images from website/assets/site.css and the logo:
// the social preview images (assets/og-en.png, assets/og-pt.png, 1200×630), the touch icon
// (assets/apple-touch-icon.png, 180×180) and favicon.ico (32×32 PNG inside an ICO).
// Run when the headline, the privacy sentence or the logo change:
//   node scripts/website_images.mjs
// Uses the Playwright installed for e2e (cd e2e && npm ci). Offline: only local files are loaded.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { chromium } from '../e2e/node_modules/playwright/index.mjs'

const repo = join(dirname(fileURLToPath(import.meta.url)), '..')
const site = join(repo, 'website')
const css = pathToFileURL(join(site, 'assets', 'site.css')).href

const COPY = {
  en: {
    title: 'Know where your money goes. Keep your numbers to yourself.',
    promise: "Your financial data is stored in the folder you choose and is not sent to Nest Egg's servers.",
  },
  pt: {
    title: 'Percebe para onde vai o teu dinheiro. Os números ficam contigo.',
    promise: 'Os teus dados financeiros ficam guardados na pasta que escolheres e não são enviados para os servidores do Nest Egg.',
  },
}

const logo = (size, rx) => `<svg width="${size}" height="${size}" viewBox="0 0 32 32">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" class="logo-start"/><stop offset="1" class="logo-end"/></linearGradient></defs>
  <rect width="32" height="32" rx="${rx}" fill="url(#g)"/>
  <g class="logo-coins"><rect x="7" y="19" width="5" height="6" rx="2.5" opacity=".55"/><rect x="13.5" y="14" width="5" height="11" rx="2.5" opacity=".8"/><rect x="20" y="9" width="5" height="16" rx="2.5"/><circle cx="22.5" cy="6.2" r="1.6"/></g>
</svg>`

const page = (lang, body, extraCss = '') => `<!DOCTYPE html><html lang="${lang}"><head><meta charset="utf-8">
<link rel="stylesheet" href="${css}"><style>html,body{margin:0;color-scheme:light}svg{display:block}${extraCss}</style></head><body>${body}</body></html>`

const OG_CSS = `
.card{box-sizing:border-box;width:1200px;height:630px;padding:88px 96px;display:flex;flex-direction:column;justify-content:space-between;
  background:linear-gradient(135deg,var(--color-hero-start),var(--color-hero-end));color:var(--color-on-hero)}
.top{display:flex;align-items:center;gap:24px;font-weight:800;font-size:44px;letter-spacing:-0.02em}
h1{font-size:68px;line-height:1.08;max-width:15em}
p{font-size:28px;color:var(--color-on-hero-muted);max-width:30em}`

const tmp = mkdtempSync(join(tmpdir(), 'site-images-'))
const browser = await chromium.launch()
async function shot(html, width, height, dest, transparent = false) {
  const file = join(tmp, 'page.html')
  writeFileSync(file, html)
  const p = await browser.newPage({ viewport: { width, height }, colorScheme: 'light' })
  await p.goto(pathToFileURL(file).href)
  await p.evaluate(() => document.fonts.ready)
  await p.screenshot({ path: dest, omitBackground: transparent })
  await p.close()
}

try {
  for (const [lang, c] of Object.entries(COPY)) {
    const body = `<div class="card"><div class="top">${logo(84, 10)}Nest Egg</div><h1>${c.title}</h1><p>${c.promise}</p></div>`
    await shot(page(lang, body, OG_CSS), 1200, 630, join(site, 'assets', `og-${lang}.png`))
  }
  // iOS rounds the touch icon itself: a full-bleed square
  await shot(page('en', logo(180, 0)), 180, 180, join(site, 'assets', 'apple-touch-icon.png'))
  const png32 = join(tmp, 'icon32.png')
  await shot(page('en', logo(32, 9)), 32, 32, png32, true)
  const png = readFileSync(png32)
  const header = Buffer.alloc(22)
  header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(1, 4)  // ICO, one image
  header.writeUInt8(32, 6); header.writeUInt8(32, 7)                                   // 32×32
  header.writeUInt16LE(1, 10); header.writeUInt16LE(32, 12)                            // planes, bits per pixel
  header.writeUInt32LE(png.length, 14); header.writeUInt32LE(22, 18)                   // size, offset
  writeFileSync(join(site, 'favicon.ico'), Buffer.concat([header, png]))
} finally {
  await browser.close()
  rmSync(tmp, { recursive: true, force: true })
}
console.log('website images written: assets/og-en.png, assets/og-pt.png, assets/apple-touch-icon.png, favicon.ico')
