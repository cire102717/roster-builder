/** The Brief (#199): whether the deployment shows Briefs, its citation chips, and its one printed page. The /design
 * page shows the longest Brief there can be, so the chips and the page are checked whether or not Briefs are on. */

import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { Page } from '@playwright/test'
import { BRIEFS_FILE } from '../scripts/club-choice.ts'
import { deployedClub, expect, test } from './deployment.ts'

const UNAVAILABLE = 'Briefs are unavailable on this site.'

test('Briefs are all on, or all off, and off for a club that has none', async ({ page }) => {
  await page.goto('/brief/0')
  await page.waitForLoadState('networkidle')
  const off = await page.getByText(UNAVAILABLE).isVisible()

  const file = new URL(`../../data/clubs/${deployedClub().abbreviation}/${BRIEFS_FILE}`, import.meta.url)
  if (!existsSync(fileURLToPath(file))) expect(off).toBe(true)

  await page.goto('/methodology')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(page.getByRole('region', { name: 'How Briefs are grounded' })).toHaveCount(off ? 0 : 1)
  if (off) {
    await page.goto('/')
    await expect(page.getByRole('region', { name: 'Player card' })).toBeVisible()
    await expect(page.getByRole('link', { name: /^Open Brief/ })).toHaveCount(0)
  }
})

const specimen = (page: Page) => page.getByRole('article', { name: 'Longest Brief' })

test('a citation chip opens its fact by pointer, beside it, and a click elsewhere closes it', async ({ page }) => {
  await page.goto('/design')
  await page.waitForLoadState('networkidle')
  const chip = specimen(page).getByRole('button', { name: /^Fact 2:/ }).first()
  const fact = specimen(page).locator('[popover]:popover-open')
  await expect(fact).toHaveCount(0)

  await chip.click()

  await expect(fact).toBeVisible()
  await expect(fact).toContainText('Source:')
  const [chipBox, factBox] = [(await chip.boundingBox())!, (await fact.boundingBox())!]
  expect(Math.abs(factBox.y - (chipBox.y + chipBox.height))).toBeLessThan(factBox.height + chipBox.height + 16)

  await page.getByRole('heading', { level: 2, name: 'Brief' }).click()
  await expect(fact).toHaveCount(0)
})

test('a citation chip opens its fact by keyboard, leads to its source, and Escape goes back to the chip', async ({
  page,
}) => {
  await page.goto('/design')
  await page.waitForLoadState('networkidle')
  // The second fact rests on a report, so it has a link.
  const chip = specimen(page).getByRole('button', { name: /^Fact 2:/ }).first()
  const fact = specimen(page).locator('[popover]:popover-open')
  for (const key of ['Enter', 'Space']) {
    await chip.focus()
    await page.keyboard.press(key)
    await expect(fact).toBeVisible()

    await page.keyboard.press('Tab')
    await expect(fact.getByRole('link')).toBeFocused()

    await page.keyboard.press('Escape')
    await expect(fact).toHaveCount(0)
    await expect(chip).toBeFocused()
  }
})

test('on a phone, an open fact stays within the screen', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await page.goto('/design')
  await page.waitForLoadState('networkidle')
  const chips = await specimen(page).getByRole('button').all()
  for (const chip of chips.slice(0, 9)) {
    await chip.click()
    const box = (await specimen(page).locator('[popover]:popover-open').boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(360)
    await page.keyboard.press('Escape')
  }
})

for (const format of ['Letter', 'A4'] as const) {
  test(`the longest Brief prints on one upright ${format} page, with its facts and the frame`, async ({ page }) => {
    await page.goto('/design')
    await page.waitForLoadState('networkidle')
    // As the Brief's own page has it: alone in the frame, under the same print styles.
    await specimen(page).evaluate((brief) => {
      const main = brief.closest('main')!
      main.replaceChildren(...brief.childNodes)
      main.className = 'print-brief'
    })

    await page.emulateMedia({ media: 'print' })
    await expect(page.getByRole('button')).toHaveCount(0)
    await expect(page.getByRole('main').getByText(/^\[24\] /)).toBeVisible()
    await expect(page.getByRole('contentinfo').getByText(/^Data built/)).toBeVisible()
    const pdf = await page.pdf({ format, preferCSSPageSize: true })
    // Chromium writes each page's size as its MediaBox, in plain text.
    const pages = [...pdf.toString('latin1').matchAll(/\/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)\s*\]/g)]
    expect(pages).toHaveLength(1)
    expect(Number(pages[0]![1])).toBeLessThan(Number(pages[0]![2]))
  })
}
