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
}

for (const width of [390, 1440]) {
  for (const withTextSpacing of [false, true]) {
    test(`sort focus stays clear of the pinned hitter column at ${width}px (text spacing: ${withTextSpacing})`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 })
      await page.goto('/')
      await page.waitForLoadState('networkidle')
      if (withTextSpacing) await page.addStyleTag({ content: TEXT_SPACING })
      const headers = page.locator('main table thead button')
      const count = await headers.count()
      expect(count).toBeGreaterThan(2)
      await headers.first().focus()
      const hidden = []
      for (const key of ['Tab', 'Shift+Tab']) {
        for (let step = 1; step < count; step++) {
          const index = key === 'Tab' ? step : count - 1 - step
          const header = headers.nth(index)
          await page.keyboard.press(key)
          await expect(header).toBeFocused()
          const visible = await header.evaluate((button) => new Promise<boolean>((resolve) => {
            requestAnimationFrame(() => requestAnimationFrame(() => {
              const rect = button.getBoundingClientRect()
              const y = rect.top + rect.height / 2
              resolve([0.15, 0.5, 0.85].some((x) => {
                const top = document.elementFromPoint(rect.left + rect.width * x, y)
                return top !== null && button.contains(top)
              }))
            }))
          }))
          if (!visible) hidden.push(`${key}: ${await header.innerText()}`)
        }
      }
      expect(hidden).toEqual([])
    })
  }
}

test('keeps the focused sort button visible when the board narrows', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  await page.waitForLoadState('networkidle')
  const sortButton = page.locator('main table thead button').nth(4)
  await sortButton.focus()
  await expect(sortButton).toBeFocused()

  await page.setViewportSize({ width: 390, height: 900 })
  await expect(sortButton).toBeFocused()
  await expect.poll(async () => sortButton.evaluate((button) => {
    const box = button.getBoundingClientRect()
    return [0.15, 0.5, 0.85].some((part) => button.contains(
      document.elementFromPoint(box.left + box.width * part, box.top + box.height / 2),
    ))
  })).toBe(true)
})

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
