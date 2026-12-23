/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { ENGINE_WORKER_POLICY } from './client'

// The CSP the deploy serves lives in vercel.json (#242). The e2e suite does not run the worker engine,
// so these checks keep the policy from blocking it: a CSP that names no `engine-worker` Trusted Types
// policy stops the worker from starting, and the app never gets its engine.
// (a variable path: Vite rewrites a literal `new URL('…', import.meta.url)` into a served asset URL)
const up = '../../../vercel.json'
type Rule = { source: string; headers: { key: string; value: string }[] }
const rules = (JSON.parse(readFileSync(new URL(up, import.meta.url), 'utf8')) as { headers: Rule[] }).headers
const csp = rules.find((r) => r.source === '/(.*)')?.headers.find((h) => h.key === 'Content-Security-Policy')?.value ?? ''
const directive = (name: string) =>
  csp.split(';').map((d) => d.trim().split(/\s+/)).find(([n]) => n === name)?.slice(1) ?? []

describe('CSP served on every path (vercel.json)', () => {
  it('exists on the catch-all rule', () => {
    expect(csp).not.toBe('')
  })

  it('enforces Trusted Types and allows only the engine worker policy', () => {
    expect(directive('require-trusted-types-for')).toEqual(["'script'"])
    expect(directive('trusted-types')).toEqual([ENGINE_WORKER_POLICY])
  })

  it('lets Pyodide compile WebAssembly, and nothing else evaluates code', () => {
    expect(directive('script-src')).toEqual(["'self'", "'wasm-unsafe-eval'"])
  })

  it('keeps every fetch, worker and resource on the same origin', () => {
    for (const name of ['default-src', 'connect-src', 'worker-src', 'style-src', 'font-src']) expect(directive(name), name).toEqual(["'self'"])
    expect(directive('img-src')).toEqual(["'self'", 'data:'])
    for (const name of ['object-src', 'base-uri', 'form-action', 'frame-ancestors']) expect(directive(name), name).toEqual(["'none'"])
  })
})
