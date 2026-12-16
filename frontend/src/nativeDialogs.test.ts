/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// Regression guard for FE-7 / DW-2 (voz.md §6, CLAUDE.md «Design e UX»): no native confirm(), alert()
// or prompt(). They block the page, ignore the theme and the «Animações» setting, and cannot be read
// as part of the app. Confirmations go through useConfirm() (primitives/confirmContext.ts), bound to
// a name that is not `confirm` (`const ask = useConfirm()`), so any `confirm` identifier left in the
// code can only be the browser's: the check does not depend on what else the file declares.
const SRC = dirname(fileURLToPath(import.meta.url))

const stripComments = (code: string) => code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')
const stripStrings = (code: string) => code.replace(/'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\$]|\\.|\$(?!\{))*`/g, '""')

/** The native dialogs `code` uses: bare or through window/globalThis/self, by name or by key. */
export function nativeDialogs(code: string): string[] {
  const src = stripComments(code)
  const bare = stripStrings(src)
  return [
    // bare names, except object keys (`{ alert: … }`, `, confirm: …`)
    ...bare.matchAll(/(?<![.\w$])(?<!(?:^|[{,])\s*)(?:alert|prompt|confirm)(?![\w$])|(?<![.\w$])(?<=(?:^|[{,])\s*)(?:alert|prompt|confirm)(?![\w$])(?!\s*:)/gm),
    ...bare.matchAll(/\b(?:window|globalThis|self)\s*\??\.\s*(?:alert|prompt|confirm)\b/g),
    ...src.matchAll(/\[\s*(['"`])(?:alert|prompt|confirm)\1\s*\]/g),
  ].map((m) => m[0].trim())
}

const sources = (readdirSync(SRC, { recursive: true }) as string[])
  .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f) && !f.startsWith('test'))
  .map((f) => ({ f, code: readFileSync(join(SRC, f), 'utf8') }))

describe('no native dialogs', () => {
  it('scans the app sources', () => {
    expect(sources.length).toBeGreaterThan(40)
  })

  it('no source uses confirm, alert or prompt (useConfirm is bound to another name)', () => {
    const bad = sources.flatMap(({ f, code }) => nativeDialogs(code).map((m) => `${f}: ${m}`))
    expect(bad).toEqual([])
  })

  it('the check itself: catches every form, also next to a component that uses the hook', () => {
    const page = `
      function A() { const ask = useConfirm(); return <button onClick={() => ask(opts)}>x</button> }
      function B() { return <button onClick={() => { if (confirm('Apagar?')) go() }}>y</button> }`
    expect(nativeDialogs(page)).toEqual(['confirm'])
    for (const code of ['window.confirm("x")', 'globalThis.alert(1)', 'self.prompt()', 'alert`x`', 'const c = confirm; c()', "window['confirm']('x')", 'window?.confirm("x")', 'const o = { alert }', 'f(a, confirm)', 'ok ? alert : prompt'])
      expect(nativeDialogs(code), code).not.toEqual([])
  })

  it('the check itself: words in text, comments and other names are fine', () => {
    for (const code of ["const msg = 'confirm the alert'", '// confirm() here', '/* alert() */', 'confirmLabel: "Apagar"', 'opts.confirm', 'const promptText = 1', 'const ask = useConfirm()', "const icons = { alert: 'M12' }", "const t = { info: 1,\n  alert: 2 }"])
      expect(nativeDialogs(code), code).toEqual([])
  })
})
