/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// The worker runs only in a browser (Pyodide); these guards keep its network rules from regressing.
// The end-to-end proof (no request leaves the origin, base and PDF packages included) is the
// headless-Chrome run described in the Phase 2 report and the e2e worker project.
// (a variable path: Vite rewrites a literal `new URL('…', import.meta.url)` into a served asset URL)
const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
const src = read('./worker.ts')

describe('engine worker: same-origin only', () => {
  it('points Pyodide packages at our own copy, never its CDN default', () => {
    expect(src).toMatch(/loadPyodide\(\{[^}]*\bindexURL\b[^}]*\bpackageBaseUrl: indexURL\b/)
  })

  it('refuses any asset URL from another origin', () => {
    expect(src).toMatch(/if \(url\.origin !== scope\.location\.origin\) throw/)
    expect(src.match(/\bfetch\(/g)).toHaveLength(1)
  })
})
