import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { expect, test } from './deployment.ts'

// WCAG 2.1 levels A and AA. AA includes text contrast of at least 4.5:1 (1.4.3).
const WCAG_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']

// Pages held to WCAG AA so far. The board joins them with #17. /design shows every color
// pair in use, so axe measures each one as the browser renders it.
const ACCESSIBLE_PAGES = ['/methodology', '/design']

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
    // Everything Tab can reach: a tabindex of -1 takes an element out of the order.
    const controls = await page
      .locator(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), ' +
          'textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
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
