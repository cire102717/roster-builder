import type { Locator, Page } from '@playwright/test'
import { deployedClub, expect, PAGES, test } from './deployment.ts'
import { TAB_STOPS } from './tab-stops.ts'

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

test('at 1440×900, the board header row and at least five hitters show on the first screen without scrolling', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await page.waitForLoadState('networkidle')
  const board = page.getByRole('table', { name: /^Hitters, \d{4} projection$/ })
  const headerBox = await board.locator('thead').boundingBox()
  expect(headerBox).not.toBeNull()
  expect(headerBox!.y).toBeGreaterThanOrEqual(0)
  expect(headerBox!.y + headerBox!.height).toBeLessThanOrEqual(900)

  const fifthHitterBox = await board.locator('tbody tr').nth(4).boundingBox()
  const scrollBox = await board.evaluate((table) => {
    const { bottom } = table.parentElement!.getBoundingClientRect()
    return { bottom }
  })
  expect(fifthHitterBox).not.toBeNull()
  expect(fifthHitterBox!.y + fifthHitterBox!.height).toBeLessThanOrEqual(Math.min(900, scrollBox.bottom + 1))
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

test('on a 1280×800 laptop, the filters take at most two lines', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await page.waitForLoadState('networkidle')

  expect(await linesOf(page.getByRole('group', { name: 'Filters' }))).toBeLessThanOrEqual(2)
})

/** How many lines the controls in `group` take: each control, label and legend that shows starts a
 * new line when it starts below the bottom of every one on the line before. */
function linesOf(group: Locator) {
  return group.evaluate((root) => {
    const boxes = [...root.querySelectorAll('label, legend, input, select, button')]
      .filter((element) => element.checkVisibility() && !element.classList.contains('sr-only'))
      .map((element) => element.getBoundingClientRect())
      .sort((a, b) => a.top - b.top)
    let lines = 0
    let bottom = -Infinity
    for (const box of boxes) {
      // Within a pixel, for rounding.
      if (box.top >= bottom - 1) lines += 1
      bottom = box.top >= bottom - 1 ? box.bottom : Math.max(bottom, box.bottom)
    }
    return lines
  })
}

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

test('on a 1280×800 laptop, pinning, sorting and filtering leave the page where it is, and Compare the shortlist opens at the top', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await page.waitForLoadState('networkidle')
  const board = page.getByRole('table', { name: /^Hitters, \d{4} projection$/ })
  // Scrolled down so the hitters pinned below (which start below the first screen) are in view,
  // with the filters still on screen above them, so clicking them doesn't scroll the page.
  await page.evaluate((top) => window.scrollTo(0, top - 300), await pageTop(board.locator('thead')))
  const scrolled = await scrollY(page)
  expect(scrolled).toBeGreaterThan(0)
  const rows = board.getByRole('row')
  // The hitters pinned below start below the first screen.
  for (const row of [rows.nth(10), rows.nth(11)]) expect(await pageTop(row)).toBeGreaterThan(800)

  // Each change is checked once the board is drawn after it: the router would scroll the page
  // after drawing it, not as soon as the link changes.
  // A pin by mouse.
  const mousePin = rows.nth(10).getByRole('button', { name: /^Pin / })
  await mousePin.click()
  await expect(mousePin).toHaveAttribute('aria-pressed', 'true')
  expect(await scrollY(page)).toBe(scrolled)

  // A pin by keyboard: a hitter's name clicked, which puts them on the player card and makes their
  // row's pin a Tab stop, then Tab to that pin, and Space.
  await rows.nth(11).getByRole('rowheader').getByRole('button').click()
  await page.keyboard.press('Tab')
  const keyboardPin = rows.nth(11).getByRole('button', { name: /^Pin / })
  await expect(keyboardPin).toBeFocused()
  await page.keyboard.press('Space')
  await expect(keyboardPin).toHaveAttribute('aria-pressed', 'true')
  expect(await scrollY(page)).toBe(scrolled)
  await expect(keyboardPin).toBeFocused()
  await expect(keyboardPin).toBeInViewport()

  // A sort.
  await board.getByRole('button', { name: 'Hitter', exact: true }).click()
  await expect(board.getByRole('columnheader', { name: 'Hitter', exact: true })).toHaveAttribute('aria-sort', 'ascending')
  expect(await scrollY(page)).toBe(scrolled)

  // A list, on the board's title bar.
  const showing = page.getByRole('status').filter({ hasText: /^Showing / })
  const shownBefore = (await showing.textContent())!
  await page.getByRole('radio', { name: /^All hitters \(/ }).check()
  await expect(showing).not.toHaveText(shownBefore)
  expect(await scrollY(page)).toBe(scrolled)

  // Another page opens at the top. The Compare the shortlist after the board, further down the
  // page than the first, which shows only while it has focus.
  await page.getByRole('link', { name: 'Compare the shortlist' }).last().focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { level: 1, name: 'Comparison' })).toBeVisible()
  await expect.poll(() => scrollY(page)).toBe(0)
})

for (const width of [360, 390]) {
  test(`on a ${width}px phone, the page doesn't scroll sideways, and the needs guide scrolls within its own box with room for its names`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/')
    await page.waitForLoadState('networkidle')

    // The board and the guide scroll within their own boxes, so the page is no wider than the
    // screen.
    expect.soft(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)

    // The column of names keeps 15rem, the width it's laid out for on a phone, rather than being
    // squeezed to a word a line beside the figures.
    const guide = page.getByRole('table', { name: /^Positional needs, by / })
    const names = guide.getByRole('columnheader', { name: 'Free agents & in trade talks' })
    expect.soft((await names.boundingBox())!.width).toBeGreaterThanOrEqual(15 * 16)

    expect.soft(await sidewaysScroll(guide)).toEqual({ captionFits: true, scrolls: true, positionHeld: true })
  })

  test(`on a ${width}px phone, every filter and the board's title bar fit the screen, and each position button is at least 32px tall`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/')
    await page.waitForLoadState('networkidle')
    // With All hitters, Position offers the most choices.
    await page.getByRole('radio', { name: /^All hitters \(/ }).check()
    await expect(page.getByRole('radio', { name: /^At a need \(/ })).toBeAttached()

    // Each within a pixel, for rounding.
    const pastTheEdge = await page.evaluate((screenWidth) => {
      const controls = [...document.querySelectorAll('main label, main legend, main input, main select, main button, main a')]
      return controls
        .filter((element) => element.checkVisibility() && !element.classList.contains('sr-only'))
        // The board and the needs guide scroll sideways within their own boxes.
        .filter((element) => !element.closest('table'))
        .filter((element) => {
          const { left, right } = element.getBoundingClientRect()
          return left < -1 || right > screenWidth + 1
        })
        .map((element) => element.textContent?.trim() || element.getAttribute('aria-label'))
    }, width)
    expect.soft(pastTheEdge).toEqual([])

    const heights = await page
      .getByRole('group', { name: 'Position' })
      .locator('label')
      .evaluateAll((labels) => labels.map((label) => label.getBoundingClientRect().height))
    expect.soft(Math.min(...heights)).toBeGreaterThanOrEqual(32)
  })

  for (const { path } of PAGES) {
    test(`on a ${width}px phone, ${path} isn't wider than the screen`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 })
      await page.goto(path)
      await page.waitForLoadState('networkidle')

      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    })
  }

  test(`on a ${width}px phone, both methodology tables scroll within their own box with their first column held and prose left-aligned`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/methodology')
    await page.waitForLoadState('networkidle')

    const assumptions = page.getByRole('table', { name: 'Default assumptions' })
    const worked = page.getByRole('table', { name: 'Worked example: a hitter under team control through 2031' })

    expect.soft(await sidewaysScroll(assumptions)).toEqual({ captionFits: true, scrolls: true, positionHeld: true })
    expect.soft(await sidewaysScroll(worked)).toEqual({ captionFits: true, scrolls: true, positionHeld: true })

    expect.soft((await assumptions.getByRole('columnheader', { name: 'Source' }).boundingBox())!.width).toBeGreaterThanOrEqual(
      14 * 16,
    )
    expect.soft((await assumptions.getByRole('columnheader', { name: 'Why' }).boundingBox())!.width).toBeGreaterThanOrEqual(
      20 * 16,
    )
    expect.soft((await worked.getByRole('columnheader', { name: 'Salary' }).boundingBox())!.width).toBeGreaterThanOrEqual(
      9 * 16,
    )
    if (width === 390) {
      // WSH ~1,486px, DET ~1,546px on Public Sans (down from 3,426px when Why was squeezed).
      expect.soft((await assumptions.boundingBox())!.height).toBeLessThanOrEqual(1650)
    }

    expect.soft(await proseAlignments(assumptions)).toEqual({ source: 'left', why: 'left' })
  })
}

test('on a 390px phone, the worked example scroll box is a focusable Tab stop that arrow keys scroll, and Default assumptions is not', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 800 })
  await page.goto('/methodology')
  await page.waitForLoadState('networkidle')

  const worked = page.getByRole('table', { name: 'Worked example: a hitter under team control through 2031' })
  const workedBox = page.getByRole('region', { name: 'Worked example: a hitter under team control through 2031' })
  await expect(workedBox).toBeVisible()
  await expect(workedBox).toHaveAttribute('tabindex', '0')

  // Default assumptions holds citation links, so its scroll box stays out of Tab order and adds no region.
  const assumptions = page.getByRole('table', { name: 'Default assumptions' })
  expect(
    await assumptions.evaluate((table) => ({
      tabIndex: table.parentElement!.getAttribute('tabindex'),
      role: table.parentElement!.getAttribute('role'),
    })),
  ).toEqual({ tabIndex: null, role: null })

  // Tab visits the worked example's box with a visible focus ring, and ArrowRight scrolls it.
  const stops = page.locator(TAB_STOPS)
  const workedStopIndex = await stops.evaluateAll((elements) =>
    elements.findIndex((el) => el.getAttribute('role') === 'region'),
  )
  expect(workedStopIndex).toBeGreaterThanOrEqual(0)

  for (let i = 0; i <= workedStopIndex; i++) await page.keyboard.press('Tab')

  const focusState = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null
    if (!el) return null
    const style = getComputedStyle(el)
    return {
      role: el.getAttribute('role'),
      focusVisible: el.matches(':focus-visible') && style.outlineStyle !== 'none' && style.outlineWidth !== '0px',
    }
  })
  expect(focusState).toEqual({ role: 'region', focusVisible: true })

  await page.keyboard.press('ArrowRight')
  await expect
    .poll(() => worked.evaluate((table) => table.parentElement!.scrollLeft))
    .toBeGreaterThan(0)
})

for (const viewport of [
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
]) {
  test(`at ${viewport.width}×${viewport.height}, neither methodology table scrolls, the worked example box isn't a Tab stop, and prose is left-aligned`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport)
    await page.goto('/methodology')
    await page.waitForLoadState('networkidle')

    const assumptions = page.getByRole('table', { name: 'Default assumptions' })
    const worked = page.getByRole('table', { name: 'Worked example: a hitter under team control through 2031' })

    for (const table of [assumptions, worked]) {
      expect(
        await table.evaluate((el) => {
          const box = el.parentElement!
          return {
            overflows: box.scrollWidth > box.clientWidth + 1,
            tabIndex: box.getAttribute('tabindex'),
            role: box.getAttribute('role'),
          }
        }),
      ).toEqual({ overflows: false, tabIndex: null, role: null })
    }
    expect(await proseAlignments(assumptions)).toEqual({ source: 'left', why: 'left' })
  })
}

/** Computed text-align of every Source and Why cell in the Default assumptions table. */
function proseAlignments(assumptions: Locator) {
  return assumptions.evaluate((table: HTMLTableElement) => {
    const rows = [...table.tBodies[0]!.rows]
    const unique = (index: number) => [...new Set(rows.map((row) => getComputedStyle(row.querySelectorAll('td')[index]!).textAlign))]
    const source = unique(1)
    const why = unique(2)
    return { source: source.length === 1 ? source[0] : source.join(','), why: why.length === 1 ? why[0] : why.join(',') }
  })
}

/** Whether `table`'s caption fits in its scroll box, whether it scrolls sideways in it, and
 * whether, scrolled all the way across, its first column is still at the box's left edge. The box
 * is the table's parent. */
function sidewaysScroll(table: Locator) {
  return table.evaluate((el: HTMLTableElement) => {
    const box = el.parentElement!
    const boxLeft = box.getBoundingClientRect().left + box.clientLeft
    const boxRight = boxLeft + box.clientWidth
    const caption = el.caption!.getBoundingClientRect()
    // Each within a pixel, for rounding.
    const captionFits = caption.left >= boxLeft - 1 && caption.right <= boxRight + 1
    box.scrollLeft = box.scrollWidth
    const firstColumn = el.querySelector('thead th')!.getBoundingClientRect()
    return { captionFits, scrolls: box.scrollLeft > 0, positionHeld: Math.abs(firstColumn.left - boxLeft) <= 1 }
  })
}

/** How far the page is scrolled down. */
function scrollY(page: Page) {
  return page.evaluate(() => window.scrollY)
}

/** How far down the page `element` starts, however far it's scrolled. */
function pageTop(element: Locator) {
  return element.evaluate((el) => el.getBoundingClientRect().top + window.scrollY)
}

for (const width of [360, 640, 768, 1024, 1280, 1440, 1920]) {
  test(`at ${width}px wide, the open assumptions panel's controls stay inside it and off each other`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/')
    await page.waitForLoadState('networkidle')
    await page.locator('summary', { hasText: 'Assumptions' }).click()
    const panel = page.getByRole('group', { name: 'Assumptions', exact: true })
    await expect(panel.getByRole('spinbutton')).not.toHaveCount(0)

    const problems = await panel.evaluate((element) => {
      const edge = element.getBoundingClientRect().right
      const parts = [...element.querySelectorAll('label, input, button, input ~ span')].map((part) => ({
        name: `${part.tagName} ${part.textContent || part.id}`,
        box: part.getBoundingClientRect(),
      }))
      return parts.flatMap(({ name, box }, index) => [
        ...(box.right > edge + 1 ? [`${name} passes the panel's edge`] : []),
        ...parts
          .slice(index + 1)
          .filter(
            (other) =>
              Math.min(box.right, other.box.right) - Math.max(box.left, other.box.left) > 1 &&
              Math.min(box.bottom, other.box.bottom) - Math.max(box.top, other.box.top) > 1,
          )
          .map((other) => `${name} overlaps ${other.name}`),
      ])
    })
    expect(problems).toEqual([])
  })
}

test("on a 1280×800 laptop, a flagged hitter's card says why without scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/?flagged=true')
  await page.waitForLoadState('networkidle')
  const flags = page.getByRole('region', { name: 'Player card' }).getByRole('region', { name: 'Upside flags' })
  await expect(flags).toBeInViewport({ ratio: 1 })
})

test('on a 1440×900 laptop, the open assumptions panel and the first hitters fit on one screen', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await page.waitForLoadState('networkidle')
  const summary = page.locator('summary', { hasText: 'Assumptions' })
  await summary.click()
  const fifth = page.getByRole('button', { name: /^Pin / }).nth(4)
  const top = (await summary.boundingBox())!.y
  const row = (await fifth.boundingBox())!
  expect(row.y + row.height - top).toBeLessThan(900)
})
