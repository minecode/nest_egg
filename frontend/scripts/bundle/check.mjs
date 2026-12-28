// Checks the production build (after `vite build`). Fails (exit 1) when:
//  1. the dev-only gallery of UI primitives (/__galeria, src/gallery/) ships: main.tsx/AppRoot.tsx import it
//     behind `import.meta.env.DEV`, which a build replaces with false; if that guard breaks, its chunk
//     or its text would land in dist/;
//  2. the boot JS is over budget (FE-3): the entry chunk of index.html, every chunk it imports
//     statically, and every chunk the entry imports dynamically (main.tsx requests appBoot at once) with
//     their static imports: all that the browser fetches before the first screen. It must stay under
//     300 kB minified (kB = 1000 bytes, as Vite reports). The shell (AppShell, fetched after the folder
//     layer) is printed for the record;
//  3. Recharts reaches the boot JS: it must stay in its own lazy chunk, behind ChartFrame;
//  4. the build points at another origin: dist/**/*.html|js|css (the copied Pyodide in engine/ aside)
//     are scanned with the URL rules of src/noNetwork.test.ts (scripts/network/urlRules.mjs).
// The chunk graph comes from dist/.vite/manifest.json (build.manifest in vite.config.ts).
// Usage: node scripts/bundle/check.mjs [distDir]   (default: dist)
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { URL_ALLOW, URL_RULES } from '../network/urlRules.mjs'

export const INITIAL_JS_BUDGET = 300_000

const dist = resolve(process.argv[2] ?? 'dist')

/** The largest modules of these chunks, before minification (vite.config.ts chunkModules): where to look first. */
function largest(chunkFiles, kb) {
  const path = join(dist, '.vite', 'chunk-modules.json')
  if (!existsSync(path)) return ''
  const all = JSON.parse(readFileSync(path, 'utf8'))
  const modules = chunkFiles.flatMap((f) => all[f] ?? []).sort((a, b) => b[1] - a[1]).slice(0, 15)
  return ':\n  the largest modules, before minification\n' + modules.map(([id, n]) => `  ${kb(n).padStart(10)}  ${id}`).join('\n')
}
const MARKERS = ['Galeria de componentes', '__galeria', 'gallery__']
const problems = []

// ---------------------------------------------------------------- 1. no dev gallery
const files = (readdirSync(dist, { recursive: true })).map(String).filter((f) => /\.(js|css|html)$/.test(f) && !f.startsWith('engine/'))
if (!files.length) {
  console.error(`check-bundle: no built files in ${dist}`)
  process.exit(1)
}
const leaked = []
for (const f of files) {
  if (/gallery/i.test(f)) leaked.push(`${f}: file name`)
  const text = readFileSync(join(dist, f), 'utf8')
  for (const m of MARKERS) if (text.includes(m)) leaked.push(`${f}: contains "${m}"`)
}
if (leaked.length) problems.push('the dev gallery leaked into the production build:\n  ' + leaked.join('\n  '))

// ---------------------------------------------------------------- 2 and 3. initial JS
const manifestPath = join(dist, '.vite', 'manifest.json')
if (!existsSync(manifestPath)) {
  problems.push(`no ${manifestPath}: build.manifest must be on (vite.config.ts)`)
} else {
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  const entry = manifest['index.html']
  if (!entry) problems.push('the manifest has no index.html entry')
  else {
    const kb = (n) => `${(n / 1000).toFixed(2)} kB`
    const sizeOf = (file) => statSync(join(dist, file)).size
    // a chunk and everything it imports statically
    const closure = (key, into) => {
      const chunk = manifest[key]
      if (!chunk || into.has(chunk.file)) return into
      into.set(chunk.file, sizeOf(chunk.file))
      for (const dep of chunk.imports ?? []) closure(dep, into)
      return into
    }
    const boot = closure('index.html', new Map())
    // the entry's dynamic imports run at startup (main.tsx): counted, with their static imports
    for (const k of entry.dynamicImports ?? []) closure(k, boot)
    const total = [...boot.values()].reduce((a, b) => a + b, 0)
    console.log('check-bundle: boot JS (entry + its static imports + what the entry imports dynamically, with theirs):')
    for (const [f, n] of boot) console.log(`  ${kb(n).padStart(10)}  ${f}`)
    console.log(`  ${kb(total).padStart(10)}  total (budget ${kb(INITIAL_JS_BUDGET)})`)
    if (total >= INITIAL_JS_BUDGET) problems.push(`boot JS is ${kb(total)}, over the ${kb(INITIAL_JS_BUDGET)} budget (FE-3)${largest([...boot.keys()], kb)}`)

    const recharts = Object.entries(manifest).filter(([k]) => k.includes('node_modules/recharts/'))
    if (!recharts.length) problems.push('no Recharts chunk in the manifest: is Recharts still loaded lazily (chartKit.ts loadRecharts)?')
    for (const [, c] of recharts) {
      if (boot.has(c.file)) problems.push(`Recharts (${c.file}) is in the boot JS: it must stay behind ChartFrame's lazy import`)
    }
    // for the record: the shell, which the dev harness (no folder screen) needs for its first screen
    const shellKey = Object.keys(manifest).find((k) => k.endsWith('src/AppShell.tsx'))
    if (shellKey) {
      const shell = closure(shellKey, new Map())
      const extra = [...shell].filter(([f]) => !boot.has(f)).reduce((a, [, n]) => a + n, 0)
      console.log(`  (then the shell, ${manifest[shellKey].file} with its imports: +${kb(extra)}, ${kb(total + extra)} with the boot JS)`)
    }
  }
}

// ---------------------------------------------------------------- 4. no other origin in the build
// Links inside library error messages: text shown to developers, never requested by the app.
const DIST_URL_ALLOW = [
  /^https:\/\/react\.dev\/errors\//,               // React's minified error messages
  /^https:\/\/redux(?:-toolkit)?\.js\.org\/Errors/, // Redux (inside Recharts) error messages
  /^https:\/\/bit\.ly\/3cXEKWf$/,                   // Immer (inside Recharts) error message link
]
const external = []
for (const f of files) {
  const text = readFileSync(join(dist, f), 'utf8')
  for (const { name, re } of URL_RULES) {
    for (const m of text.matchAll(re)) {
      if (name === 'external URL' && [...URL_ALLOW, ...DIST_URL_ALLOW].some((a) => a.test(m[0]))) continue
      external.push(`${f}: ${name}: ${m[0].slice(0, 80)}`)
    }
  }
}
if (external.length) problems.push('the build points at another origin (scripts/network/urlRules.mjs):\n  ' + external.join('\n  '))

if (problems.length) {
  console.error('check-bundle: FAILED\n- ' + problems.join('\n- '))
  process.exit(1)
}
console.log(`check-bundle: ok (${files.length} files, no dev gallery, boot JS within budget, Recharts lazy, no other origin)`)
