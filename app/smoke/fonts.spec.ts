import type { Locator, Page } from '@playwright/test'
import { TYPEFACE } from '../src/design/type-scale.ts'
import { expect, originOf, PAGES, test } from './deployment.ts'

// Two regulars since 2022, so the comparison table renders: Juan Soto and Aaron Judge.
const TWO_HITTERS = '665742,592450'
const TWO_COMPARED = `/compare?shortlist=${TWO_HITTERS}&compare=${TWO_HITTERS}`

for (const { path } of PAGES) {
  test(`${path} loads ${TYPEFACE.name} from the deployment's own origin and never asks another origin for a font`, async ({
    page,
    baseURL,
  }) => {
    const origin = originOf(baseURL)
    const foreignFontRequests: string[] = []
    const fontResponses: Array<{ url: string; status: number }> = []

    page.on('request', (request) => {
      const url = new URL(request.url())
      const isFont =
        request.resourceType() === 'font' ||
        /\.(?:woff2?|ttf|otf)(?:$|\?)/i.test(url.pathname) ||
        /fonts\.(?:googleapis|gstatic)\.com|typekit\.net/i.test(url.hostname)
      if (isFont && url.origin !== origin) foreignFontRequests.push(request.url())
    })
    page.on('response', (response) => {
      if (response.request().resourceType() === 'font') {
        fontResponses.push({ url: response.url(), status: response.status() })
      }
    })

    await page.goto(path)
    await page.waitForLoadState('networkidle')
    await page.evaluate(() => document.fonts.ready)

    expect(foreignFontRequests).toEqual([])
    expect(fontResponses.length).toBeGreaterThan(0)
    for (const { url, status } of fontResponses) {
      expect(new URL(url).origin, url).toBe(origin)
      expect(status, url).toBe(200)
    }

    const loadedWeights = await loadedWeightsOf(page, TYPEFACE.name)
    expect(loadedWeights).toContain('400')
    expect(loadedWeights).toContain('600')
    if (path === '/design') {
      expect(loadedWeights).toEqual(expect.arrayContaining(TYPEFACE.weights.map(({ weight }) => String(weight))))
    }
  })
}

test(`the board's title, a board cell, the player card and the comparison render in ${TYPEFACE.name}`, async ({
  page,
}) => {
  await page.goto('/')
  await page.waitForLoadState('networkidle')
  await page.evaluate(() => document.fonts.ready)

  const title = page.getByRole('heading', { level: 1, name: 'Acquisition board' })
  const boardCell = page.getByRole('table', { name: /^Hitters, / }).locator('tbody td').nth(2)
  const cardHeading = page.getByRole('region', { name: 'Player card' }).getByRole('heading', { level: 2 })
  const cardCell = page.getByRole('region', { name: 'Player card' }).locator('tbody td').first()

  for (const element of [title, boardCell, cardHeading, cardCell]) {
    expect(await firstFontFamily(element)).toBe(TYPEFACE.name)
  }

  await page.goto(TWO_COMPARED)
  await page.waitForLoadState('networkidle')
  await page.evaluate(() => document.fonts.ready)

  const comparisonTitle = page.getByRole('heading', { level: 1, name: 'Comparison' })
  const comparisonCell = page.getByRole('table', { name: /^\d{4} projection$/ }).locator('tbody td').first()
  for (const element of [comparisonTitle, comparisonCell]) {
    expect(await firstFontFamily(element)).toBe(TYPEFACE.name)
  }
})

test("numbers in the board, player card and comparison tables use tabular figures, on screen and printed", async ({
  page,
}) => {
  await page.goto('/')
  await page.waitForLoadState('networkidle')
  await page.evaluate(() => document.fonts.ready)

  const boardCell = page.getByRole('table', { name: /^Hitters, / }).locator('tbody td').nth(2)
  const card = page.getByRole('region', { name: 'Player card' })
  const valueTable = card.getByRole('region', { name: 'Value by season' }).getByRole('table')
  const cardSeasonHeader = valueTable.locator('tbody th[scope="row"]').first()
  const cardCell = valueTable.locator('tbody td').first()

  for (const media of ['screen', 'print'] as const) {
    await page.emulateMedia({ media })
    for (const cell of [boardCell, cardSeasonHeader, cardCell]) {
      expect(await fontVariantNumeric(cell), media).toContain('tabular-nums')
    }
  }
  await page.emulateMedia({ media: 'screen' })

  // Verify the loaded typeface actually sets narrow and wide digits to the same width in a table cell.
  const widths = await boardCell.evaluate((cell) => {
    const measure = (digits: string) => {
      const probe = document.createElement('span')
      probe.textContent = digits
      probe.style.display = 'inline-block'
      cell.append(probe)
      const { width } = probe.getBoundingClientRect()
      probe.remove()
      return width
    }
    return { ones: measure('111111'), eights: measure('888888') }
  })
  expect(widths.ones).toBeCloseTo(widths.eights, 2)

  await page.goto(TWO_COMPARED)
  await page.waitForLoadState('networkidle')
  const comparisonCell = page.getByRole('table', { name: /^\d{4} projection$/ }).locator('tbody td').first()
  for (const media of ['screen', 'print'] as const) {
    await page.emulateMedia({ media })
    expect(await fontVariantNumeric(comparisonCell), media).toContain('tabular-nums')
  }
})

test("the font's license text ships beside its files", async ({ request }) => {
  const response = await request.get(`/fonts/${TYPEFACE.licenseFile}`)
  expect(response.status()).toBe(200)
  const text = await response.text()
  expect(text).toContain('SIL OPEN FONT LICENSE Version 1.1')
  expect(text).toContain(TYPEFACE.name)
})

/** The weights of `family` the browser actually loaded on `page`. */
function loadedWeightsOf(page: Page, family: string): Promise<string[]> {
  return page.evaluate(
    (name) =>
      [...document.fonts]
        .filter((face) => face.family.replace(/^['"]|['"]$/g, '') === name && face.status === 'loaded')
        .map((face) => face.weight),
    family,
  )
}

/** The first font family in `element`'s computed font stack, unquoted. */
function firstFontFamily(element: Locator): Promise<string> {
  return element.evaluate((el) => getComputedStyle(el).fontFamily.split(',')[0]!.trim().replace(/^['"]|['"]$/g, ''))
}

/** `element`'s computed `font-variant-numeric`. */
function fontVariantNumeric(element: Locator): Promise<string> {
  return element.evaluate((el) => getComputedStyle(el).fontVariantNumeric)
}
