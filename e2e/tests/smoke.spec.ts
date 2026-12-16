import { expect, test } from '../fixtures/test'

test.describe('app shell', () => {
  test('loads the synthetic workspace with no errors and no third-party requests', async ({ page, workspace, guards }) => {
    await page.goto(`/?ws=${workspace.id}`)
    await expect(page.getByRole('heading', { level: 1, name: /Visão geral/ })).toBeVisible()
    await expect(page.getByRole('navigation').first()).toBeVisible()
    // the dashboard actually read the workbook (the synthetic book has years 2025–2027)
    await expect(page.getByText('Não foi possível ligar ao backend')).toHaveCount(0)
    await page.waitForLoadState('networkidle')
    expect(guards.requests.length).toBeGreaterThan(0)
  })
})
