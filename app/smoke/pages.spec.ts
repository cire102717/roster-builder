import type { Locator } from '@playwright/test'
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

test('on a 1280×800 laptop, the board shows wOBA without scrolling sideways, in both views', async ({ page }) => {
  // wOBA is the board's one rate, and the stat the backtest scores Marcel on (#55).
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  // Choosing the season shown takes the app to have loaded.
  await page.waitForLoadState('networkidle')
  const projection = page.getByRole('table', { name: /^Hitters, \d{4} projection$/ })
  expect(await sidewaysPlace(projection.getByRole('columnheader', { name: 'wOBA' }))).toEqual({
    scrolled: 0,
    clearOfPinnedColumn: true,
    clearOfRightEdge: true,
  })

  await page.getByRole('radio', { name: /^\d{4} season$/ }).check()

  const season = page.getByRole('table', { name: /^Hitters, \d{4} season$/ })
  expect(await sidewaysPlace(season.getByRole('columnheader', { name: 'wOBA' }))).toEqual({
    scrolled: 0,
    clearOfPinnedColumn: true,
    clearOfRightEdge: true,
  })
})

/** How far the board is scrolled sideways, and whether `header` lies wholly in the part of the
 * board that shows: right of the pinned Hitter column, and left of the board's right edge. */
function sidewaysPlace(header: Locator) {
  return header.evaluate((cell) => {
    const board = cell.closest('table')!.parentElement!
    const shown = board.getBoundingClientRect()
    const pinned = cell.closest('tr')!.querySelector('th')!.getBoundingClientRect()
    const { left, right } = cell.getBoundingClientRect()
    return {
      scrolled: board.scrollLeft,
      // Within a pixel, for rounding.
      clearOfPinnedColumn: left >= pinned.right - 1,
      clearOfRightEdge: right <= shown.left + board.clientWidth + 1,
    }
  })
}
