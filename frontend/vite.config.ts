/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// API_PROXY_TARGET: where /api goes. Default is the local backend; docker-compose.yml points it
// at the backend container. VITE_USE_POLLING=1 helps when file events don't reach a container.
const apiTarget = process.env.API_PROXY_TARGET ?? 'http://127.0.0.1:8765'

export default defineConfig({
  plugins: [react()],
  build: {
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
