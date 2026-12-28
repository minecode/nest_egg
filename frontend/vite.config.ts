/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import { existsSync, readFileSync } from 'node:fs'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import { assertSameOriginBase, engineFilePath } from './src/engine/paths.ts'

// API_PROXY_TARGET: where /api goes. Default is the local backend; docker-compose.yml points it
// at the backend container. VITE_USE_POLLING=1 helps when file events don't reach a container.
const apiTarget = process.env.API_PROXY_TARGET ?? 'http://127.0.0.1:8765'

// Preload the app font (src/styles/fonts.css), so the text does not paint first in the fallback and
// then swap. Build only: the hashed file name exists only in the bundle (in dev the font loads normally).
// Same origin, so CSP needs only font-src 'self'; `crossorigin` is required for font preloads.
function preloadAppFont(): Plugin {
  let base = '/'
  return {
    name: 'pdm-preload-app-font',
    apply: 'build',
    configResolved(config) { base = config.base },
    transformIndexHtml(_html, ctx) {
      const font = Object.values(ctx.bundle ?? {}).find((f) => /plus-jakarta-sans-pt-.*\.woff2$/.test(f.fileName))
      if (!font) throw new Error('preloadAppFont: the Plus Jakarta Sans woff2 is not in the bundle')
      return [{ tag: 'link', injectTo: 'head', attrs: { rel: 'preload', as: 'font', type: 'font/woff2', crossorigin: '', href: `${base}${font.fileName}` } }]
    },
  }
}

// Worker mode (VITE_ENGINE=worker, `npm run build:worker` / `dev:worker`): start downloading the engine's
// biggest files while the HTML is parsed, before any JS runs (FE-3). The engine worker fetches them
// itself a moment later and gets them from the HTTP cache. Same origin only, <link> tags (no inline
// script, strict CSP); `as="fetch"` + `crossorigin` match the worker's own fetch() so the cache is shared.
// The names come from public/engine/manifest.json (`npm run engine`), the file the worker reads.
function preloadEngine(): Plugin {
  let base = '/'
  let worker = false
  return {
    name: 'pdm-preload-engine',
    configResolved(config) {
      base = config.base
      assertSameOriginBase(base)  // fail the build, not the worker at runtime
      worker = loadEnv(config.mode, process.cwd(), 'VITE_').VITE_ENGINE === 'worker' || process.env.VITE_ENGINE === 'worker'
    },
    transformIndexHtml() {
      if (!worker) return []
      const manifestPath = 'public/engine/manifest.json'
      if (!existsSync(manifestPath)) throw new Error('preloadEngine: run `npm run engine` first (public/engine/manifest.json is missing)')
      const m = JSON.parse(readFileSync(manifestPath, 'utf8')) as { pyodide: string; engine: string }
      // same rules as the worker (src/engine/paths.ts): a same-origin base, names inside engine/
      const files = [`${m.pyodide}pyodide.asm.wasm`, `${m.pyodide}python_stdlib.zip`, m.engine]
      return files.map((f) => ({ tag: 'link', injectTo: 'head' as const, attrs: { rel: 'preload', as: 'fetch', crossorigin: '', href: engineFilePath(base, f) } }))
    },
  }
}

// What each chunk is made of, for scripts/bundle/check.mjs: when the boot JS is over budget it lists the largest modules
// (#351). Sizes before minification, so only to compare. Next to the manifest, which has the chunk graph.
function chunkModules(): Plugin {
  return {
    name: 'pdm-chunk-modules',
    apply: 'build',
    generateBundle(_options, bundle) {
      const chunks = Object.values(bundle).flatMap((c) => (c.type === 'chunk'
        ? [[c.fileName, Object.entries(c.modules).map(([id, m]) => [id.replace(/^.*\/(?=node_modules\/|src\/)/, ''), m.renderedLength])]] : []))
      this.emitFile({ type: 'asset', fileName: '.vite/chunk-modules.json', source: JSON.stringify(Object.fromEntries(chunks)) })
    },
  }
}

export default defineConfig({
  plugins: [react(), preloadAppFont(), preloadEngine(), chunkModules()],
  build: {
    // scripts/bundle/check.mjs reads the chunk graph from .vite/manifest.json (initial JS budget, FE-3)
    manifest: true,
    rolldownOptions: {
      output: {
        // Recharts (and what only it uses) is the chunk behind ChartFrame: name it, so the budget check
        // and a reader of dist/ can find it
        chunkFileNames: (chunk) => (chunk.facadeModuleId?.includes('/node_modules/recharts/') ? 'assets/recharts-[hash].js' : 'assets/[name]-[hash].js'),
      },
    },
    // The design tokens use light-dark() (src/styles/tokens.css). With an older target Lightning CSS
    // rewrites it into a --lightningcss-light/dark polyfill that only tracks color-scheme rules it can
    // see. These are the first versions with native light-dark(); the app targets desktop Chrome/Edge.
    cssTarget: ['chrome123', 'edge123', 'firefox120', 'safari17.5'],
  },
  server: {
    port: 5180,
    strictPort: true,
    proxy: { '/api': apiTarget },
    watch: process.env.VITE_USE_POLLING ? { usePolling: true, interval: 300 } : undefined,
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
  },
})
