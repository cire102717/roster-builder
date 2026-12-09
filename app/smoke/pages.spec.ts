import { expect, PAGES, test } from './deployment.ts'

for (const { path, heading } of PAGES) {
  test(`${path} loads without errors`, async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text())
    })

    const response = await page.goto(path)

    expect(response?.status()).toBe(200)
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible()
    await page.waitForLoadState('networkidle')
    expect(errors).toEqual([])
  })
}

test('the board lists hitters', async ({ page }) => {
  await page.goto('/')

  const board = page.getByRole('table', { name: /^Hitters, \d{4} projection$/ })
  await expect(board.getByRole('rowheader').first()).toBeVisible()
})
