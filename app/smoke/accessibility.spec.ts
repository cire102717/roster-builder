import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { expect, test } from './deployment.ts'

// WCAG 2.1 levels A and AA. AA includes text contrast of at least 4.5:1 (1.4.3).
const WCAG_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']

// Pages held to WCAG AA. /design shows every color pair in use, so axe measures each one
// as the browser renders it.
const ACCESSIBLE_PAGES = ['/', '/methodology', '/sources', '/design']

for (const path of ACCESSIBLE_PAGES) {
  test(`${path} meets WCAG AA, contrast included`, async ({ page }) => {
    await page.goto(path)

    const results = await new AxeBuilder({ page }).withTags(WCAG_AA).analyze()

    const found = (rules: typeof results.violations) =>
      rules.flatMap((rule) => rule.nodes.map((node) => `${rule.id}: ${node.target.join(' ')}`))
    expect(found(results.violations)).toEqual([])
    // axe reports contrast it can't measure, such as text over an image, as incomplete
    // rather than failing. Contrast has to be proven, so that fails here.
    expect(found(results.incomplete.filter((rule) => rule.id === 'color-contrast'))).toEqual([])
  })

  test(`${path} can be used entirely by keyboard`, async ({ page }) => {
    await page.goto(path)
    // Everything Tab can reach. A tabindex of -1 takes an element out of the order, as it
    // does the board's hitters but the one on the player card. Of a group of radio buttons,
    // Tab reaches only the checked one.
    const controls = await page
      .locator(
        [
          'a[href]',
          'button:not([disabled])',
          'input:not([disabled]):not([type="radio"])',
          'input[type="radio"]:checked:not([disabled])',
          'select:not([disabled])',
          'textarea:not([disabled])',
          '[tabindex]',
        ]
          .map((selector) => `${selector}:not([tabindex="-1"])`)
          .join(', '),
      )
      .evaluateAll((elements) => elements.map((element) => element.outerHTML))

    // Tab visits every control in the order the page reads, each with a visible focus
    // state, and nothing else.
    const visited = []
    for (const _ of controls) {
      await page.keyboard.press('Tab')
      visited.push(await focused(page))
    }

    expect(visited).toEqual(controls.map((control) => ({ control, focusVisible: true })))
  })
}

test('the methodology page leads back to the board by keyboard', async ({ page }) => {
  await page.goto('/methodology')
  // The site navigation comes first.
  await page.keyboard.press('Tab')
  expect((await focused(page)).control).toContain('Board')

  await page.keyboard.press('Enter')

  await expect(page.getByRole('heading', { level: 1, name: 'Acquisition board' })).toBeVisible()
})

test("the board's Skip to hitters link shows only while it has focus, and leads to the hitter on the player card", async ({
  page,
}) => {
  // #54: it takes the keyboard from the filters past the column headers.
  await page.goto('/')
  await page.waitForLoadState('networkidle')
  const skip = page.getByRole('link', { name: 'Skip to hitters' })
  const width = async () => (await skip.boundingBox())?.width ?? 0
  // Hidden, it's a single pixel, so screen readers still find it.
  expect(await width()).toBeLessThanOrEqual(1)

  // With no filter set, the position filter's choice is the last filter Tab reaches.
  await page.getByRole('group', { name: 'Position' }).getByRole('radio', { checked: true }).focus()
  await page.keyboard.press('Tab')

  expect(await focused(page)).toEqual({ control: expect.stringContaining('Skip to hitters'), focusVisible: true })
  expect(await width()).toBeGreaterThan(1)

  const link = page.url()
  await page.keyboard.press('Enter')

  await expect(page.locator('tbody [aria-current="true"]')).toBeFocused()
  // Focus moves without the link to the board changing, so Back still leaves it.
  expect(page.url()).toBe(link)
})

// The header's height depends on the font, which differs by platform, and on any spacing
// the reader adds to text. WCAG 1.4.12 sets the spacing a page must withstand.
const TEXT_SPACING = [
  '* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; }',
  'p { margin-bottom: 2em !important; }',
].join(' ')

for (const [spacing, css] of [
  ['the page sets', undefined],
  ['WCAG 1.4.12 allows', TEXT_SPACING],
] as const) {
  test(`moving through the board by keyboard never hides the focused hitter under the board's header, with the text spacing ${spacing}`, async ({
    page,
  }) => {
    // WCAG 2.2, 2.4.11: the header stays on screen as the board scrolls, so a hitter scrolled
    // into view by focus can land beneath it.
    await page.goto('/')
    // The arrow keys move through the hitters once the app has loaded. Before that, they only scroll.
    await page.waitForLoadState('networkidle')
    if (css) await page.addStyleTag({ content: css })
    await page.locator('tbody [aria-current="true"]').focus()
    for (let i = 0; i < 4; i++) await page.keyboard.press('PageDown')

    // Back up one hitter at a time, past where rows start to scroll in under the header.
    const hidden = []
    for (let step = 0; step < 40; step++) {
      await page.keyboard.press('ArrowUp')
      const { hitter, rowTop, headerBottom } = await page.evaluate(() => ({
        hitter: document.activeElement?.textContent,
        rowTop: document.activeElement!.closest('tr')!.getBoundingClientRect().top,
        headerBottom: document.querySelector('thead th[aria-sort]')!.getBoundingClientRect().bottom,
      }))
      if (rowTop < headerBottom - 1) hidden.push(hitter)
    }

    expect(hidden).toEqual([])
  })

  test(`moving through the board's column headers by keyboard never hides the focused one under the pinned Hitter column, with the text spacing ${spacing}`, async ({
    page,
  }) => {
    // WCAG 2.2, 2.4.11: the Hitter column stays on screen as the board scrolls sideways, so a
    // header scrolled into view by focus can land beneath it. As in the review that
    // found it, at 1440×900.
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/')
    await page.waitForLoadState('networkidle')
    if (css) await page.addStyleTag({ content: css })
    const headers = boardOf(page).locator('thead button')
    const count = await headers.count()

    // Back from the last header, which scrolls the board all the way across, to the first.
    await headers.last().focus()
    const hidden = []
    for (let step = 1; step < count; step++) {
      await page.keyboard.press('Shift+Tab')
      hidden.push(...(await hiddenFocus(page)))
    }
    // Then forward again, from the first, with the board scrolled all the way across.
    await boardOf(page).evaluate((table) => {
      table.parentElement!.scrollLeft = table.parentElement!.scrollWidth
    })
    for (let step = 1; step < count; step++) {
      await page.keyboard.press('Tab')
      hidden.push(...(await hiddenFocus(page)))
    }

    expect(hidden).toEqual([])
  })
}

test("clicking a column header that's half under the pinned Hitter column sorts by it", async ({ page }) => {
  // The board scrolls a header clear of the Hitter column when it takes focus from the keyboard,
  // but not from a click: moving it between the press and the release would lose the click.
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await page.waitForLoadState('networkidle')
  // Position comes right after the Hitter column, so the board can always scroll it under.
  const header = boardOf(page).getByRole('columnheader', { name: 'Position' })
  const { shareCovered, x, y, onItsName } = await header.evaluate((columnHeader) => {
    // The header row's first cell.
    const hitterHeader = columnHeader.parentElement!.firstElementChild!
    const { left, width } = columnHeader.getBoundingClientRect()
    columnHeader.closest('table')!.parentElement!.scrollLeft += left + width / 2 - hitterHeader.getBoundingClientRect().right
    // Just clear of the Hitter column, where the shown part of its name starts.
    const name = columnHeader.querySelector('button')!
    const { top, bottom } = name.getBoundingClientRect()
    const point = { x: hitterHeader.getBoundingClientRect().right + 2, y: (top + bottom) / 2 }
    return {
      shareCovered: (hitterHeader.getBoundingClientRect().right - columnHeader.getBoundingClientRect().left) / width,
      ...point,
      onItsName: document.elementFromPoint(point.x, point.y) === name,
    }
  })
  expect({ shareCovered: Math.round(shareCovered * 10) / 10, onItsName }).toEqual({ shareCovered: 0.5, onItsName: true })

  await page.mouse.click(x, y)

  // Position sorts C to DH on its first click.
  await expect(header).toHaveAttribute('aria-sort', 'ascending')
})

/** Where the focused column header is under the pinned Hitter column: its left edge, middle or
 * right edge, each named with the header, if the Hitter column is on top of it there. */
function hiddenFocus(page: Page) {
  return page.evaluate(() => {
    const button = document.activeElement!
    const columnHeader = button.closest('th')!
    // The header row's first cell.
    const hitterHeader = columnHeader.parentElement!.firstElementChild!
    if (columnHeader === hitterHeader) return []
    const { left, right, top, bottom } = button.getBoundingClientRect()
    const middle = (top + bottom) / 2
    const points = { 'left edge': left + 1, middle: (left + right) / 2, 'right edge': right - 1 }
    return Object.entries(points)
      .filter(([, x]) => document.elementFromPoint(x, middle)?.closest('th') === hitterHeader)
      .map(([point]) => `${columnHeader.textContent}, ${point}`)
  })
}

/** The board, whichever season it shows. */
function boardOf(page: Page) {
  return page.getByRole('table', { name: /^Hitters, / })
}

/** The focused element, and whether it shows a focus ring. */
function focused(page: Page) {
  return page.evaluate(() => {
    const element = document.activeElement
    if (!element || element === document.body) return { control: 'nothing', focusVisible: false }
    const style = getComputedStyle(element)
    return {
      control: element.outerHTML,
      focusVisible: element.matches(':focus-visible') && style.outlineStyle !== 'none' && style.outlineWidth !== '0px',
    }
  })
}
