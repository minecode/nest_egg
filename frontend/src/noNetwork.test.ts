/// <reference types="node" />
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// Guard for the product promise: no financial data leaves the browser (CLAUDE.md, "Nada de rede").
// Static scan of the app's own code (src/ without tests, index.html, public/ without the copied
// Pyodide) for anything that can open a connection or point at another origin.

// (a variable path: Vite rewrites a literal `new URL('…', import.meta.url)` into a served asset URL)
const up = '..'
const ROOT = fileURLToPath(new URL(up, import.meta.url))
const rel = (abs: string) => relative(ROOT, abs).split(sep).join('/')

const TEXT = /\.(?:[cm]?[jt]sx?|css|html|json|svg|txt|md|webmanifest)$/

// `code: true` rules run on the source with whole-line comments blanked out (prose such as "the
// status text comes from fetch (…)" is not a call); URL rules run on the raw text, comments included.
type Rule = { name: string; re: RegExp; code?: boolean }
const RULES: Rule[] = [
  { name: 'fetch()', re: /\bfetch\s*\(/g, code: true },
  { name: 'XMLHttpRequest', re: /\bXMLHttpRequest\b/g, code: true },
  { name: 'WebSocket', re: /\bWebSocket\b/g, code: true },
  { name: 'EventSource', re: /\bEventSource\b/g, code: true },
  { name: 'navigator.sendBeacon', re: /\bsendBeacon\b/g, code: true },
  // import('https://…'), import(/* @vite-ignore */ '//cdn…'), import(`wss://…`)
  { name: 'import() of an absolute URL', code: true, re: /\bimport\s*\(\s*(?:\/\*[\s\S]*?\*\/\s*)?['"`](?:[a-z][a-z0-9+.-]*:)?\/\//gi },
  { name: 'external URL', re: /\b(?:https?|wss?|ftp):\/\/[^\s'"`)<>\]]+/gi },
  // protocol-relative references in markup and CSS: src="//cdn…", url(//cdn…)
  { name: 'protocol-relative URL', re: /(?:\b(?:src|href|action|srcset)\s*=\s*["']|\burl\(\s*["']?)\/\//gi },
]

// URLs that are identifiers, not requests: XML/SVG namespaces.
const URL_ALLOW = [/^http:\/\/www\.w3\.org\//]

/** Per-file exceptions. Each one says why it is safe; anything else is a failure. */
const FILE_EXCEPTIONS: Record<string, { rules: string[]; why: string; require?: (src: string) => string | null }> = {
  // Dev transport: talks to the local FastAPI harness through relative /api paths (Vite proxy).
  // The external-URL rule still applies to this file, so it cannot gain an absolute URL.
  'src/transport/fetch.ts': { rules: ['fetch()'], why: 'dev transport, relative /api only' },
  // Engine worker: fetches its own static files (public/engine/). Allowed only while its single
  // fetch call sits behind a same-origin check.
  'src/engine/worker.ts': {
    rules: ['fetch()'],
    why: 'engine assets, same-origin only',
    require: (src) => {
      const calls = [...src.matchAll(/\bfetch\s*\(/g)]
      if (calls.length !== 1) return `expected exactly one fetch() call site, found ${calls.length}`
      const check = /\borigin\s*!==?\s*(?:(?:scope|self|globalThis)\.)?location\.origin\b/.exec(src)
      if (!check) return 'fetch() without a same-origin check (`url.origin !== location.origin`)'
      if (check.index > calls[0].index) return 'the same-origin check must come before the fetch() call'
      return null
    },
  },
  // Font licence text: its URLs are references for humans, never loaded.
  'src/assets/fonts/OFL.txt': { rules: ['external URL'], why: 'licence text' },
}

function walk(dir: string, skip: (relPath: string) => boolean): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const abs = join(dir, name)
    const r = rel(abs)
    if (skip(r)) continue
    if (statSync(abs).isDirectory()) out.push(...walk(abs, skip))
    else if (TEXT.test(name)) out.push(abs)
  }
  return out
}

// Blanks comments that start a line (line comments, block comments, JSDoc) or follow code after
// whitespace, keeping offsets and newlines so line numbers stay right. Deliberately conservative:
// a block comment glued to code, as in the @vite-ignore hint inside import(…), is left alone.
function stripComments(src: string): string {
  const blank = (m: string) => m.replace(/[^\n]/g, ' ')
  return src
    .replace(/(^|\n)([ \t]*)\/\*[\s\S]*?\*\//g, (m) => blank(m))
    .replace(/(^|[ \t])\/\/[^\n]*/gm, (m) => blank(m))
}

const isTestCode = (r: string) =>
  r === 'src/test' || /\.test\.[jt]sx?$/.test(r) || r.endsWith('/__snapshots__')

function findViolations(path: string, src: string): string[] {
  const exc = FILE_EXCEPTIONS[path]
  const found: string[] = []
  const code = /\.(?:html|svg|txt|md|json|css)$/.test(path) ? src : stripComments(src)
  for (const { name, re, code: onCode } of RULES) {
    if (exc?.rules.includes(name)) continue
    for (const m of (onCode ? code : src).matchAll(re)) {
      if (name === 'external URL' && URL_ALLOW.some((a) => a.test(m[0]))) continue
      const line = src.slice(0, m.index).split('\n').length
      found.push(`${path}:${line} ${name}: ${m[0].slice(0, 80)}`)
    }
  }
  const problem = exc?.require?.(code)
  if (problem) found.push(`${path}: ${problem}`)
  return found
}

const files = [
  ...walk(join(ROOT, 'src'), isTestCode),
  join(ROOT, 'index.html'),
  // public/engine/ is the copied Pyodide distribution (built by `npm run engine`), not our code
  ...walk(join(ROOT, 'public'), (r) => r === 'public/engine'),
]

describe('no network: nothing leaves the browser', () => {
  it('scans the app code', () => {
    const scanned = files.map(rel)
    expect(scanned).toContain('index.html')
    expect(scanned).toContain('src/main.tsx')
    expect(scanned).toContain('src/transport/fetch.ts')
    expect(scanned.some((r) => r.startsWith('public/'))).toBe(true)
    expect(scanned.some((r) => r.startsWith('public/engine/') || r.startsWith('src/test/') || r.includes('.test.'))).toBe(false)
  })

  it('no network APIs or external URLs outside the explicit exceptions', () => {
    const violations = files.flatMap((f) => findViolations(rel(f), readFileSync(f, 'utf8')))
    expect(violations).toEqual([])
  })

  it('every exception still points at a real file', () => {
    // a stale exception would silently allow a new file at that path later
    const scanned = new Set(files.map(rel))
    const optional = new Set(['src/engine/worker.ts'])  // engine worker is optional in the dev build
    for (const path of Object.keys(FILE_EXCEPTIONS)) {
      if (!optional.has(path)) expect(scanned.has(path), path).toBe(true)
      else if (existsSync(join(ROOT, path))) expect(scanned.has(path), path).toBe(true)
    }
  })
})

describe('no network: the detector itself', () => {
  const flagged = (src: string, path = 'src/x.ts') => findViolations(path, src).length > 0
  it.each([
    "await fetch('/api/x')",
    'globalThis.fetch (u)',
    'new XMLHttpRequest()',
    "new WebSocket('ws://x')",
    "new EventSource('/s')",
    'navigator.sendBeacon(u, d)',
    "await import('https://cdn.example.com/m.js')",
    "await import(/* @vite-ignore */ '//cdn.example.com/m.js')",
    "const u = 'https://example.com/collect'",
    '<script src="//cdn.example.com/a.js"></script>',
    "background: url('//cdn.example.com/a.png')",
  ])('flags %s', (src) => expect(flagged(src)).toBe(true))

  it.each([
    "import('./motion')",
    'this.fetchImpl(url, init)',
    'typeof fetch',
    '<svg xmlns="http://www.w3.org/2000/svg">',
    "new URL('/engine/', location.origin)",
    '// the status text comes from fetch (the worker has none)',
    '/**\n * statusText comes from fetch (…)\n */',
  ])('allows %s', (src) => expect(flagged(src)).toBe(false))

  it('worker.ts: fetch() needs a same-origin check before it, and only one call site', () => {
    const p = 'src/engine/worker.ts'
    const guarded = "if (url.origin !== scope.location.origin) throw e\nconst r = await fetch(url)"
    expect(findViolations(p, guarded)).toEqual([])
    expect(findViolations(p, 'const r = await fetch(url)')).toHaveLength(1)
    expect(findViolations(p, 'await fetch(a)\nif (u.origin !== location.origin) throw e')).toHaveLength(1)
    expect(findViolations(p, `${guarded}\nawait fetch(other)`)).toHaveLength(1)
    // a check that only exists in a comment does not count
    expect(findViolations(p, '// url.origin !== location.origin\nawait fetch(url)')).toHaveLength(1)
  })

  it('fetch.ts keeps the URL rule', () => {
    expect(findViolations('src/transport/fetch.ts', "fetch('/api/x')")).toEqual([])
    expect(findViolations('src/transport/fetch.ts', "fetch('https://example.com/api')")).toHaveLength(1)
  })
})
