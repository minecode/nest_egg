/**
 * Always-on guards attached to every test's browser context:
 *  - network allow-list: every request must be same-origin static, or same-origin /api in dev mode.
 *    Anything else (a CDN, analytics, fonts from Google, a data-carrying beacon) fails the test.
 *  - CSP violations (securitypolicyviolation events), recorded in the page.
 *  - uncaught page errors.
 * Only the origin and path are ever reported: never query strings, bodies or headers, which could
 * carry (synthetic, but still) financial values.
 */
import type { BrowserContext, Page, Request } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { REPO_DIR } from './paths'

export type Mode = 'dev' | 'prod' | 'worker'

export type NetworkViolation = { url: string; method: string; reason: string }

const ALWAYS_OK_SCHEMES = ['data:', 'blob:', 'about:']

function redact(url: string): string {
  try {
    const u = new URL(url)
    return `${u.origin}${u.pathname}`
  } catch {
    return url.slice(0, 80)
  }
}

export function classify(req: { url(): string; method(): string; postDataBuffer(): Buffer | null }, origin: string, mode: Mode): string | null {
  const url = req.url()
  if (ALWAYS_OK_SCHEMES.some((s) => url.startsWith(s))) return null
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return 'unparsable URL'
  }
  if (u.origin !== origin) return 'third-party origin'
  const isApi = u.pathname === '/api' || u.pathname.startsWith('/api/')
  if (isApi) return mode === 'worker' ? 'API request in worker mode (there is no server)' : null
  // static assets: only reads, no payload
  if (req.method() !== 'GET' && req.method() !== 'HEAD') return `non-GET ${req.method()} to a static path`
  if (req.postDataBuffer()?.length) return 'static request with a body'
  return null
}

export class Guards {
  readonly network: NetworkViolation[] = []
  readonly websockets: string[] = []
  readonly pageErrors: string[] = []
  readonly requests: string[] = []

  constructor(private readonly origin: string, private readonly mode: Mode) {}

  attach(context: BrowserContext) {
    context.on('request', (req: Request) => {
      this.requests.push(`${req.method()} ${redact(req.url())}`)
      const reason = classify(req, this.origin, this.mode)
      if (reason) this.network.push({ url: redact(req.url()), method: req.method(), reason })
    })
    context.on('page', (p) => this.attachPage(p))
  }

  attachPage(page: Page) {
    page.on('pageerror', (e) => this.pageErrors.push(`${e.name}: ${e.message.slice(0, 200)}`))
    page.on('websocket', (ws) => {
      const u = new URL(ws.url())
      const sameHost = u.host === new URL(this.origin).host
      // Vite's HMR socket is the only websocket allowed, and only in dev mode
      if (!(this.mode === 'dev' && sameHost)) this.network.push({ url: redact(ws.url()), method: 'WS', reason: 'websocket' })
      this.websockets.push(redact(ws.url()))
    })
  }
}

/** Init script: records CSP violations in window.__cspViolations (before any app script runs). */
export function installCspListener() {
  const list: { directive: string; blocked: string; source: string; sample: string }[] = []
  ;(window as unknown as { __cspViolations: typeof list }).__cspViolations = list
  document.addEventListener('securitypolicyviolation', (e) => {
    list.push({
      directive: e.effectiveDirective,
      blocked: e.blockedURI.split('?')[0],
      source: `${(e.sourceFile || '').split('?')[0]}:${e.lineNumber}`,
      sample: (e.sample || '').slice(0, 40),
    })
  })
}

export async function cspViolations(page: Page) {
  return page.evaluate(() => (window as unknown as { __cspViolations?: unknown[] }).__cspViolations ?? [])
}

/**
 * The policy the deploy serves: the `Content-Security-Policy` header of the catch-all rule in
 * vercel.json, its single source (#242). Applied by the e2e suite to the built app's responses.
 * Besides the target of fundacao-frontend.md §3.6 it allows what the engine worker needs:
 * 'wasm-unsafe-eval' for Pyodide, worker-src 'self' and the `engine-worker` Trusted Types policy.
 */
export const TARGET_CSP: string = (() => {
  type Rule = { source: string; headers: { key: string; value: string }[] }
  const { headers } = JSON.parse(readFileSync(join(REPO_DIR, 'vercel.json'), 'utf8')) as { headers: Rule[] }
  const csp = headers.find((r) => r.source === '/(.*)')?.headers.find((h) => h.key === 'Content-Security-Policy')?.value
  if (!csp) throw new Error('vercel.json: no Content-Security-Policy header on the "/(.*)" rule')
  return csp
})()
