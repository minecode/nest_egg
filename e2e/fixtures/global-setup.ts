import { request } from '@playwright/test'
import { API_URL } from './paths'

/** Refuse to run against a backend that is not the suite's own synthetic one. */
export default async function globalSetup() {
  const ctx = await request.newContext()
  try {
    const res = await ctx.get(`${API_URL}/api/workspaces`).catch(() => null)
    if (!res) return // no backend for the selected projects (worker mode)
    const { workspaces } = (await res.json()) as { workspaces: { name: string }[] }
    const foreign = workspaces.filter((w) => !w.name.startsWith('E2E'))
    if (foreign.length) {
      throw new Error(`The backend at ${API_URL} has ${foreign.length} workspace(s) not created by the e2e suite. ` +
        'Refusing to run: it may be serving real data.')
    }
  } finally {
    await ctx.dispose()
  }
}
