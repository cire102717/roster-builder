import type { Locator } from '@playwright/test'
import { deployedClub, expect, PAGES, test } from './deployment.ts'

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

test('the frame names the club the deployment is for', async ({ page }) => {
  await page.goto('/')

  await expect(page.getByRole('banner').getByText(deployedClub().name, { exact: true })).toBeVisible()
})

test('the board lists hitters', async ({ page }) => {
  await page.goto('/')

  const board = page.getByRole('table', { name: /^Hitters, \d{4} projection$/ })
  await expect(board.getByRole('rowheader').first()).toBeVisible()
})

test('on a 1280×800 laptop, the board shows the value columns without scrolling sideways, in both views', async ({ page }) => {
  // Surplus value and break-even salary come right after Projected WAR (approx.) in both views,
  // where a laptop shows them.
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  // Choosing the season shown takes the app to have loaded.
  await page.waitForLoadState('networkidle')
  const valueColumnsIn = (view: string) => {
    const board = page.getByRole('table', { name: new RegExp(`^Hitters, \\d{4} ${view}$`) })
    return [
      board.getByRole('columnheader', { name: 'Surplus value' }),
      board.getByRole('columnheader', { name: /^Break-even salary/ }),
    ]
  }
  const shown = { scrolled: 0, clearOfHitterColumn: true, clearOfRightEdge: true }

  for (const header of valueColumnsIn('projection')) expect(await sidewaysPlace(header)).toEqual(shown)

  await page.getByRole('radio', { name: /^\d{4} season$/ }).check()

  for (const header of valueColumnsIn('season')) expect(await sidewaysPlace(header)).toEqual(shown)
})

/** How far the board is scrolled sideways, and whether `header` lies wholly in the part of the
 * board that shows: right of the pinned Hitter column, which is the header row's first cell, and
 * left of the board's right edge. The board is the table's parent, which scrolls it. */
function sidewaysPlace(header: Locator) {
  return header.evaluate((cell) => {
    const board = cell.closest('table')!.parentElement!
    const boardBox = board.getBoundingClientRect()
    const hitterColumn = cell.parentElement!.firstElementChild!.getBoundingClientRect()
    const { left, right } = cell.getBoundingClientRect()
    return {
      scrolled: board.scrollLeft,
      // Each within a pixel, for rounding. The board's visible area starts inside its border.
      clearOfHitterColumn: left >= hitterColumn.right - 1,
      clearOfRightEdge: right <= boardBox.left + board.clientLeft + board.clientWidth + 1,
    }
  })
}
