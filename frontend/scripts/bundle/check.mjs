// Checks the production build (after `vite build`): the dev-only gallery of UI primitives (/__galeria,
// src/gallery/) must not ship. main.tsx imports it behind `import.meta.env.DEV`, which a build replaces
// with false; if that guard breaks, its chunk or its text would land in dist/.
// Usage: node scripts/bundle/check.mjs [distDir]   (default: dist)
import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const dist = resolve(process.argv[2] ?? 'dist')
const MARKERS = ['Galeria de componentes', '__galeria', 'gallery__']

const files = (readdirSync(dist, { recursive: true })).map(String).filter((f) => /\.(js|css|html)$/.test(f))
if (!files.length) {
  console.error(`check-bundle: no built files in ${dist}`)
  process.exit(1)
}
const found = []
for (const f of files) {
  if (/gallery/i.test(f)) found.push(`${f}: file name`)
  const text = readFileSync(join(dist, f), 'utf8')
  for (const m of MARKERS) if (text.includes(m)) found.push(`${f}: contains "${m}"`)
}
if (found.length) {
  console.error('check-bundle: the dev gallery leaked into the production build:\n  ' + found.join('\n  '))
  process.exit(1)
}
console.log(`check-bundle: ok (${files.length} files, no dev gallery)`)
