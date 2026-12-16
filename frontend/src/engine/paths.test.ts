import { describe, expect, it } from 'vitest'
import { engineBaseURL, engineFilePath } from './paths'

describe('engine paths (worker and preload links agree, same origin only)', () => {
  it('builds the engine folder and file paths from the base', () => {
    expect(engineBaseURL('/', 'https://app.test').href).toBe('https://app.test/engine/')
    expect(engineBaseURL('/sub/', 'https://app.test').href).toBe('https://app.test/sub/engine/')
    expect(engineFilePath('/', 'pyodide-1/pyodide.asm.wasm')).toBe('/engine/pyodide-1/pyodide.asm.wasm')
    expect(engineFilePath('/sub/', 'engine-1.zip')).toBe('/sub/engine/engine-1.zip')
  })

  it.each(['//cdn.example/', 'https://cdn.example/', './', '', 'sub/', '/sub'])('refuses the base %j', (base) => {
    expect(() => engineFilePath(base, 'x.zip')).toThrow(/same-origin path/)
    expect(() => engineBaseURL(base, 'https://app.test')).toThrow(/same-origin path/)
  })

  it.each(['https://cdn.example/x.zip', '//cdn.example/x.zip', '/etc/x', '../x.zip', 'a/../../x', 'a\\b', '', 'data:x'])(
    'refuses the manifest name %j', (name) => {
      expect(() => engineFilePath('/', name)).toThrow(/relative name/)
    })
})
