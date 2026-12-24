import type { Locator, Page } from '@playwright/test'
import { AA_MINIMUM, contrastRatio } from '../src/design/tokens.ts'
import { deployedClub, expect, test } from './deployment.ts'

/**
 * The part of the paper a printout fills, in CSS pixels, 96 to the inch, inside the half-inch
 * margins the print stylesheet sets: the narrower and the shorter of US Letter (8.5 × 11 inches)
 * and A4 (210 × 297 mm) each way, so what fits fits both. The board prints across the page; the
 * player card and the comparison print on the paper as it's set, upright unless the reader turns
 * it.
 */
const PAPER = {
  // Letter's 11 inches across, and A4's 210 mm down, less the margins.
  across: { width: 960, height: 697 },
  // A4's 210 mm across, and Letter's 11 inches down, less the margins.
  upright: { width: 697, height: 960 },
}

/** Lays `page` out as the browser does to print it on `paper`. */
async function printOn(page: Page, paper: { width: number; height: number }) {
  await page.emulateMedia({ media: 'print' })
  await page.setViewportSize(paper)
}

test('printed, the board leaves out its controls and keeps where the club stands, the board and the player card', async ({
  page,
}) => {
  await page.goto('/')
  await page.waitForLoadState('networkidle')

  await printOn(page, PAPER.across)

  // Every control but the column headers and the hitters' names, which print as their text.
  expect(await printedControls(page)).toEqual([])
  await expect(page.getByRole('navigation', { name: 'Site' })).toBeHidden()
  // Found even while hidden, so a link that's gone doesn't pass as one that's hidden. Compare the
  // shortlist comes before the board and again after it.
  const compare = page.getByRole('link', { name: 'Compare the shortlist', includeHidden: true })
  await expect(compare).toHaveCount(2)
  const skip = page.getByRole('link', { name: 'Skip to hitters', includeHidden: true })
  await expect(skip).toHaveCount(1)
  for (const link of [...(await compare.all()), skip]) await expect(link).toBeHidden()
  await expect(page.getByRole('banner').getByText(deployedClub().name, { exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { level: 1, name: 'Acquisition board' })).toBeVisible()
  await expect(page.getByRole('region', { name: /^Where the .+ stand$/ })).toBeVisible()
  await expect(page.getByRole('status').getByText(/^Showing \d+ of \d+ targets, sorted by/)).toBeVisible()
  await expect(boardOf(page).getByRole('rowheader').first()).toBeVisible()
  await expect(page.getByRole('region', { name: 'Player card' })).toBeVisible()
  await expect(page.getByRole('contentinfo').getByText(/^Data built/)).toBeVisible()
})

test('printed, the board says which hitters it lists, which its filters showed on screen', async ({ page }) => {
  await page.goto('/?position=C&need=true')
  await page.waitForLoadState('networkidle')
  const listing = page.getByText('Listing the pool, filtered to: C; at a positional need.', { exact: true })
  // On screen, the filters say it.
  await expect(listing).toBeHidden()

  await printOn(page, PAPER.across)

  await expect(listing).toBeVisible()
})

test('printed, the needs guide sits above the board with payroll room and the competitive window beside it, and their full entries follow the board before the player card', async ({
  page,
}) => {
  await page.goto('/')
  await page.waitForLoadState('networkidle')

  await printOn(page, PAPER.across)

  const situation = page.getByRole('region', { name: /^Where the .+ stand$/ })
  const guide = situation.getByRole('table', { name: /^Needs guide for the / })
  const guideBox = await guide.boundingBox()
  const terms = situation.getByRole('term')
  await expect(terms).toHaveCount(2)
  for (const term of await terms.all()) {
    const box = await term.boundingBox()
    expect(box!.x).toBeGreaterThan(guideBox!.x + guideBox!.width)
  }

  const boardBox = await boardOf(page).boundingBox()
  expect(boardBox!.y).toBeGreaterThanOrEqual(guideBox!.y + guideBox!.height - 1)
  const details = page.getByRole('region', { name: /^Where the .+ stand, in full$/ })
  await expect(details).toBeVisible()
  const detailsBox = await details.boundingBox()
  const cardBox = await page.getByRole('region', { name: 'Player card' }).boundingBox()
  expect(detailsBox!.y).toBeGreaterThanOrEqual(boardBox!.y + boardBox!.height - 1)
  expect(cardBox!.y).toBeGreaterThanOrEqual(detailsBox!.y + detailsBox!.height - 1)
})

// The pool and all hitters, whose names and teams run longer, in each view.
for (const path of ['/', '/?view=season', '/?all=true', '/?all=true&view=season']) {
  test(`printed, ${path} fits across the page and lists every hitter`, async ({ page }) => {
    await page.goto(path)
    await page.waitForLoadState('networkidle')

    await printOn(page, PAPER.across)

    expect(await cutOff(page)).toEqual([])
    const rows = boardOf(page).locator('tbody tr')
    await expect(rows.last()).toBeVisible()
    expect(await rows.count()).toBeGreaterThan(0)
    // The board's percentile cells print their numbers only, with their bars hidden.
    const visibleBoardBars = await boardOf(page)
      .locator('tbody td span[aria-hidden="true"] span[style*="width"]')
      .evaluateAll((elements) => elements.filter((el) => el.checkVisibility()).length)
    expect(visibleBoardBars).toBe(0)
  })
}

test('the board prints across the page, and the player card starts upright pages of its own', async ({ page }) => {
  await page.goto('/')
  await page.waitForLoadState('networkidle')

  const pdf = await page.pdf({ format: 'Letter', preferCSSPageSize: true })

  // The board's pages, then the card's: the footer follows the card rather than taking a page.
  expect(runsOf(pageShapes(pdf))).toEqual(['across', 'upright'])
})

test("when no hitter matches the board's filters, so there's no player card, the footer follows the board across the page", async ({
  page,
}) => {
  await page.goto('/?q=nobody-by-this-name')
  await page.waitForLoadState('networkidle')
  await expect(page.getByText('No hitters match these filters.')).toBeVisible()

  const pdf = await page.pdf({ format: 'Letter', preferCSSPageSize: true })

  expect(runsOf(pageShapes(pdf))).toEqual(['across'])
})

test('printed upright, the player card fits the page, without its pin', async ({ page }) => {
  await page.goto('/')
  await page.waitForLoadState('networkidle')

  await printOn(page, PAPER.upright)

  const card = page.getByRole('region', { name: 'Player card' })
  expect(await cutOff(page, card)).toEqual([])
  // Upright, its tables are narrower and so taller than across the page, and no section of the
  // card (the lead, percentiles, contract, breakdown or tables) may split across pages.
  expect(await splittable(card, [card.locator('> div, > section, > table')])).toEqual([])
  await expect(card.getByRole('button', { name: /^Pin / })).toBeHidden()
  await expect(card.getByRole('heading', { level: 2 })).toBeVisible()
  await expect(card.getByRole('img', { name: /^wOBA by season/ })).toBeVisible()
})

test("printed, no hitter's row or chart on the board or the player card is split across pages, nor a heading parted from what it heads", async ({
  page,
}) => {
  await page.goto('/')
  await page.waitForLoadState('networkidle')

  await printOn(page, PAPER.across)

  expect(await splittable(page.locator('body'))).toEqual([])
})

// Four regulars since 2022, as the accessibility tests compare: Juan Soto, Aaron Judge, Shohei
// Ohtani and Bobby Witt Jr.
const FOUR_HITTERS = '665742,592450,660271,677951'

// The comparison of the four, chosen from a shortlist of them.
const FOUR_COMPARED = `/compare?shortlist=${FOUR_HITTERS}&compare=${FOUR_HITTERS}`

test('printed upright, the methodology tables print in full without cutting anything off', async ({ page }) => {
  await page.goto('/methodology')
  await page.waitForLoadState('networkidle')

  await printOn(page, PAPER.upright)

  await expect(page.getByRole('table', { name: 'Worked example: a hitter under team control through 2031' })).toBeVisible()
  await expect(page.getByRole('table', { name: 'Default assumptions' })).toBeVisible()
  expect(await cutOff(page)).toEqual([])
})

test('printed upright, the comparison leaves out its controls, fits the page, and splits no hitter across pages', async ({
  page,
}) => {
  await page.goto(FOUR_COMPARED)
  await page.waitForLoadState('networkidle')

  await printOn(page, PAPER.upright)

  expect(await printedControls(page)).toEqual([])
  await expect(page.getByRole('navigation', { name: 'Site' })).toBeHidden()
  await expect(page.getByRole('link', { name: 'Back to the shortlist' })).toBeHidden()
  await expect(page.getByRole('heading', { level: 1, name: 'Comparison' })).toBeVisible()
  await expect(page.getByRole('table', { name: /^\d{4} projection$/ })).toBeVisible()
  const contracts = page.getByRole('region', { name: 'Contracts' })
  const trends = page.getByRole('region', { name: 'Trends' })
  await expect(contracts).toBeVisible()
  await expect(trends.getByRole('img', { name: /^wOBA by season/ })).toHaveCount(4)
  expect(await cutOff(page)).toEqual([])
  // Each hitter's contract, and their trend under their name.
  expect(await splittable(page.locator('body'), [contracts.getByRole('region'), trends.locator('h3').locator('..')])).toEqual([])
})

test("printed, the comparison leaves out what it asks the AGM to do next", async ({ page }) => {
  // One hitter chosen of the two the comparison needs.
  await page.goto(`/compare?shortlist=${FOUR_HITTERS}&compare=${FOUR_HITTERS.split(',')[0]}`)
  await page.waitForLoadState('networkidle')
  const nextStep = page.getByText('Choose one more hitter to compare.')
  await expect(nextStep).toBeVisible()

  await printOn(page, PAPER.upright)

  await expect(nextStep).toBeHidden()
})

// A scenario: dollars per Projected WAR (approx.) at $10M and payroll room at $50M.
const SCENARIO = 'perWar=10&payroll=50'

for (const [view, path, paper] of [
  ['board', `/?${SCENARIO}`, PAPER.across],
  ['comparison', `${FOUR_COMPARED}&${SCENARIO}`, PAPER.upright],
] as const) {
  test(`a printout of the ${view} made with assumptions other than the defaults says so`, async ({ page }) => {
    await page.goto(path)
    await page.waitForLoadState('networkidle')

    await printOn(page, paper)

    const changed = page.getByRole('region', { name: 'Changed assumptions' })
    await expect(changed.getByText('Valued under assumptions that differ from the defaults:')).toBeVisible()
    await expect(changed.getByRole('listitem')).toHaveText([
      /^Dollars per Projected WAR \(approx\.\): \$10\.0M, default \$/,
      /^Payroll room for \d{4}: \$50\.0M, default \$/,
    ])
    await expect(changed.getByRole('button', { name: 'Reset assumptions' })).toBeHidden()
  })
}

test('a printout of the board made with changed payroll room says so where the club stands', async ({ page }) => {
  await page.goto(`/?${SCENARIO}`)
  await page.waitForLoadState('networkidle')

  await printOn(page, PAPER.across)

  const payrollRoom = page.getByRole('region', { name: /^Where the .+ stand$/ }).getByRole('definition').first()
  await expect(payrollRoom).toContainText(/^\$50\.0M Changed, changed from the default of \$/)
})

test("a printout of a link with values the board can't use names them", async ({ page }) => {
  await page.goto('/?perWar=0')
  await page.waitForLoadState('networkidle')

  await printOn(page, PAPER.across)

  await expect(page.getByRole('alert')).toContainText('perWar=0')
})

// The board with every hitter, low reliability badged among them, and the comparison's four, each
// with a contract, under a scenario, so the Changed badge and both notices print too.
for (const [view, path, paper] of [
  ['the board and the player card', `/?all=true&${SCENARIO}&minSalary=1`, PAPER.across],
  ['the comparison', `${FOUR_COMPARED}&${SCENARIO}&minSalary=1`, PAPER.upright],
] as const) {
  test(`printed in black and white, every chart, badge and line of text on ${view} stays legible`, async ({ page }) => {
    await page.goto(path)
    await page.waitForLoadState('networkidle')

    await printOn(page, paper)

    expect(await illegibleOnPaper(page)).toEqual([])
  })
}

/**
 * What wouldn't read on white paper printed in black and white, each with its contrast against
 * the paper: text under 4.5:1, and under 3:1 a chart's mark, a badge's outline, or the edge of a
 * notice. A browser leaves backgrounds off a printout, so each is seen against the paper rather
 * than the surface it has on screen, except the percentile bars, whose fills are data and print.
 * The contrast ratio is a ratio of luminance, the grey a color prints as, so what meets it in
 * color meets it in black and white.
 *
 * Rules drawn in the border color are left out: they're decorative, as on screen. So is a mark
 * filled with the paper's color, which is how a chart draws a point open.
 */
async function illegibleOnPaper(page: Page) {
  const painted = await page.evaluate(() => {
    const shown = (element: Element) => {
      const { width, height } = element.getBoundingClientRect()
      // Text for screen readers only sits in a box a pixel square, and doesn't print.
      return element.checkVisibility() && (width > 1 || height > 1)
    }
    const named = (element: Element) => `${element.tagName.toLowerCase()} "${element.textContent?.trim().slice(0, 40)}"`
    const root = getComputedStyle(document.documentElement)
    const decorative = [root.getPropertyValue('--border'), root.getPropertyValue('--background')]
    const text = [...document.querySelectorAll('body *')]
      .filter((element) => shown(element) && [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim()))
      .map((element) => ({ what: `text: ${named(element)}`, color: getComputedStyle(element).color, kind: 'text' as const }))
    const marks = [...document.querySelectorAll('figure svg *, td svg rect')]
      .filter(shown)
      .flatMap((mark) => {
        const style = getComputedStyle(mark)
        return [
          ...(style.stroke !== 'none' && parseFloat(style.strokeWidth) > 0 ? [style.stroke] : []),
          ...(style.fill !== 'none' && mark.tagName !== 'line' ? [style.fill] : []),
        ].map((color) => ({ what: `chart mark: ${mark.tagName} in ${mark.closest('figure, td')?.textContent?.slice(0, 30)}`, color, kind: 'non-text' as const }))
      })
      .filter(({ color }) => !decorative.some((token) => sameColor(color, token)))
    const edges = [...document.querySelectorAll('[data-slot="badge"], [role="alert"], [aria-label="Changed assumptions"]')]
      .filter(shown)
      .map((element) => {
        const style = getComputedStyle(element)
        const color = ['Top', 'Right', 'Bottom', 'Left']
          .map((side) => style.getPropertyValue(`border-${side.toLowerCase()}-width`) !== '0px' && style.getPropertyValue(`border-${side.toLowerCase()}-style`) !== 'none' ? style.getPropertyValue(`border-${side.toLowerCase()}-color`) : 'transparent')
          .find((side) => side !== 'transparent' && side !== 'rgba(0, 0, 0, 0)') ?? 'transparent'
        return { what: `edge: ${named(element)}`, color, kind: 'non-text' as const }
      })
    const bars = [...document.querySelectorAll('td span[aria-hidden="true"] span[style*="width"]')]
      .filter(shown)
      .map((fill) => {
        const style = getComputedStyle(fill)
        return {
          what: `percentile bar's fill in "${fill.closest('tr')?.textContent?.slice(0, 30)}"`,
          color: style.printColorAdjust === 'exact' ? style.backgroundColor : 'transparent',
          kind: 'non-text' as const,
        }
      })
    function sameColor(a: string, b: string) {
      const probe = document.createElement('i')
      document.body.append(probe)
      const colorOf = (color: string) => ((probe.style.color = color), getComputedStyle(probe).color)
      const same = colorOf(a) === colorOf(b.trim())
      probe.remove()
      return same
    }
    return [...text, ...marks, ...edges, ...bars]
  })
  return painted
    .map(({ what, color, kind }) => ({ what, kind, ratio: contrastRatio(onPaper(color), '#FFFFFF') }))
    .filter(({ kind, ratio }) => ratio < AA_MINIMUM[kind])
    .map(({ what, ratio }) => `${what}, ${ratio.toFixed(2)}:1`)
}

/** A computed CSS color, `rgb(…)` or `rgba(…)`, as it prints on white paper: as #RRGGBB, with any
 * transparency letting the paper through. */
function onPaper(color: string): string {
  if (color === 'transparent') return '#FFFFFF'
  if (!/^rgba?\(/.test(color)) throw new Error(`Not an rgb() color: ${color}`)
  const [r, g, b, alpha = 1] = color.match(/[\d.]+/g)!.map(Number)
  const hex = (channel: number) =>
    Math.round(channel * alpha + 255 * (1 - alpha))
      .toString(16)
      .padStart(2, '0')
  return `#${hex(r!)}${hex(g!)}${hex(b!)}`
}

/** What a printout of `within` could split across pages, or part from what follows it, each named
 * by its element and the start of its text: a row or a chart that a page may end inside, any of
 * `keptWhole` that a page may end inside too, or that's taller than the page, so it must, and a
 * heading that a page may end after. */
async function splittable(within: Locator, keptWhole: Locator[] = []) {
  const splitInside = (elements: Element[]) =>
    elements
      .filter((element) => element.checkVisibility())
      .flatMap((element) => {
        const named = `${element.tagName.toLowerCase()} "${element.textContent?.trim().slice(0, 40)}"`
        return [
          ...(getComputedStyle(element).breakInside !== 'avoid' ? [`split inside: ${named}`] : []),
          ...(element.getBoundingClientRect().height > innerHeight ? [`taller than the page: ${named}`] : []),
        ]
      })
  const partedFromWhatFollows = (headings: Element[]) =>
    headings
      .filter((heading) => heading.checkVisibility() && getComputedStyle(heading).breakAfter !== 'avoid')
      .map((heading) => `parted from what follows: ${heading.tagName.toLowerCase()} "${heading.textContent?.trim().slice(0, 40)}"`)
  return [
    ...(await within.locator('tr, figure').evaluateAll(splitInside)),
    ...(await Promise.all(keptWhole.map((whole) => whole.evaluateAll(splitInside)))).flat(),
    ...(await within.locator('h1, h2, h3, caption').evaluateAll(partedFromWhatFollows)),
  ]
}

/** Which way each page of `pdf` is turned, in order: wider than it's tall, or taller. */
function pageShapes(pdf: Buffer): ('across' | 'upright')[] {
  // Chromium writes each page's size, in points, as its MediaBox, in plain text, page by page.
  return [...pdf.toString('latin1').matchAll(/\/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)\s*\]/g)].map(([, width, height]) =>
    Number(width) > Number(height) ? 'across' : 'upright',
  )
}

/** `values` with each run of the same value as one. */
function runsOf<T>(values: T[]): T[] {
  return values.filter((value, i) => value !== values[i - 1])
}

/** What a printout of `within`, or the whole page, would cut off: anything that runs past the
 * page's right edge, and anything hidden in a box that scrolls, each named by its element and the
 * start of its text. */
function cutOff(page: Page, within: Locator = page.locator('body')) {
  return within.evaluate((root) => {
    const named = (element: Element) => `${element.tagName.toLowerCase()} "${element.textContent?.trim().slice(0, 40)}"`
    const all = [root, ...root.querySelectorAll('*')]
    const pastTheEdge = all.filter(
      (element) => element.checkVisibility() && element.getBoundingClientRect().right > innerWidth + 1,
    )
    const scrolledAway = all.filter((element) => {
      const { overflowX, overflowY } = getComputedStyle(element)
      const { width, height } = element.getBoundingClientRect()
      // Text for screen readers only sits in a box a pixel square, hidden on purpose.
      if (width <= 1 && height <= 1) return false
      return (
        (overflowX !== 'visible' && element.scrollWidth > element.clientWidth + 1) ||
        (overflowY !== 'visible' && element.scrollHeight > element.clientHeight + 1)
      )
    })
    // The outermost of each, rather than everything inside it as well.
    const outermost = (elements: Element[]) => elements.filter((element) => !elements.includes(element.parentElement!))
    return [...outermost(pastTheEdge).map((e) => `past the edge: ${named(e)}`), ...scrolledAway.map((e) => `scrolls: ${named(e)}`)]
  })
}

/** The board, whichever season it shows. */
function boardOf(page: Page) {
  return page.getByRole('table', { name: /^Hitters, / })
}

/** Each control the page prints, as its element and name, other than the board's column headers
 * and hitters' names, which read as text on paper. */
function printedControls(page: Page) {
  return page.locator('input, select, textarea, button, summary').evaluateAll((controls) =>
    controls
      .filter((control) => control.checkVisibility() && !control.matches('thead button, tbody th button'))
      .map((control) => {
        const name =
          control.getAttribute('aria-label') ?? (control as HTMLInputElement).labels?.[0]?.textContent ?? control.textContent
        return `${control.tagName.toLowerCase()} ${name?.trim()}`
      }),
  )
}
