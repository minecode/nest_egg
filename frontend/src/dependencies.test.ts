/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// Runtime dependencies ship to every user and run with the workbook open, under the CSP in vercel.json.
// A new one is reviewed first: no network or third-party script (CLAUDE.md, "Nada de rede"; P0-9) and
// no script injection, which Trusted Types blocks (#251: Vercel Web Analytics and Speed Insights
// injected a <script> on render, so the app showed its error screen). Then add it here.
// (a variable path: Vite rewrites a literal `new URL('…', import.meta.url)` into a served asset URL)
const up = '../package.json'
const pkg = JSON.parse(readFileSync(new URL(up, import.meta.url), 'utf8')) as { dependencies: Record<string, string> }

const REVIEWED = ['@tanstack/react-query', 'react', 'react-dom', 'recharts']

describe('runtime dependencies', () => {
  it('are only the reviewed ones', () => {
    expect(Object.keys(pkg.dependencies).sort()).toEqual(REVIEWED)
  })
})
