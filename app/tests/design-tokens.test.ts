/** The design tokens: every color the interface is painted with, and whether everyone
 * on staff can read it. */

import { existsSync, readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { allColorTokens, colorPairs, contrastRatio, DATA_PALETTE, PERCENTILE_SCALE } from '../src/design/tokens.ts'
import { TYPE_SCALE, TYPEFACE } from '../src/design/type-scale.ts'
import { closestPair, difference, type Vision } from './color-vision.ts'
import { committedClubs } from './committed-clubs.ts'
import { FAKE_CLUB } from './fake-club.ts'
import { sourceFiles } from './source.ts'

test('contrast ratios match the published ones', () => {
  // WCAG 2.2's definition: black on white is the maximum, 21:1. WebAIM's checker gives
  // #767676 on white as 4.54:1, the lightest gray that passes AA, and #777777 as 4.48:1.
  expect(contrastRatio('#000000', '#FFFFFF')).toBe(21)
  expect(contrastRatio('#767676', '#FFFFFF')).toBeCloseTo(4.54, 2)
  expect(contrastRatio('#777777', '#FFFFFF')).toBeCloseTo(4.48, 2)
  // Either way round.
  expect(contrastRatio('#FFFFFF', '#767676')).toBeCloseTo(4.54, 2)
})

// WCAG AA: 4.5:1 for text (1.4.3), and 3:1 for what isn't text but has to be seen,
// such as focus rings and control borders (1.4.11).
const AA = { text: 4.5, 'non-text': 3 }

test.each([
  ...committedClubs().map((club) => [club.name, club] as const),
  ['a fake club', FAKE_CLUB] as const,
])('every color in use meets WCAG AA against what it sits on, for %s', (_, club) => {
  const pairs = colorPairs(club)

  const failing = pairs
    .map(({ color, on, kind }) => ({ color: color.name, on: on.name, ratio: contrastRatio(color.value, on.value), kind }))
    .filter(({ ratio, kind }) => ratio < AA[kind])
  expect(failing).toEqual([])
})

test('every color the source paints text, a surface, an edge or a chart with is checked against what it sits on', () => {
  // A color can be used without a pair being added for it. Read where the source paints
  // text and surfaces, through Tailwind utilities or CSS, and check each has one.
  //
  // A percentile bar's step is chosen as the page runs, so this can't read it from the source.
  // Instead the player card's tests fail if a bar is painted in anything but a step of the
  // scale, and every step is paired. A step painted here by name, as text or a surface, is read.
  const pairs = colorPairs(FAKE_CLUB)
  const names = allColorTokens(FAKE_CLUB).map(({ name }) => name)
  // Longest first, so text-muted-foreground isn't read as text-muted.
  const token = `(${names.sort((a, b) => b.length - a.length).join('|')})(?![\\w-])`
  const source = sourceFiles().map(({ text }) => text).join('\n')
  const painted = (...patterns: string[]) =>
    new Set(patterns.flatMap((pattern) => [...source.matchAll(new RegExp(pattern, 'g'))].map((match) => match[1]!)))

  const text = painted(`\\btext-${token}`, `(?<![\\w-])color:\\s*var\\(--${token}`)
  const surfaces = painted(`\\bbg-${token}`, `(?<![\\w-])background(?:-color)?:\\s*var\\(--${token}`)
  expect([...text].filter((name) => !pairs.some(({ color, kind }) => kind === 'text' && color.name === name))).toEqual([])
  expect([...surfaces].filter((name) => !pairs.some(({ on }) => on.name === name))).toEqual([])
  // The check reads what it should: the frame's text and surface, from styles.css.
  expect([...text]).toContain('club-foreground')
  expect([...surfaces]).toContain('club')

  // A chart paints its marks and labels with SVG's fill and stroke. A label is text and a mark isn't, which the source
  // doesn't say, so each color only has to be paired against what it sits on, as either. Two are exempt: the page,
  // which fills a point to leave it open inside the ring that's seen, and the border, whose rules are decorative.
  const exempt = new Set(['background', 'border'])
  const svg = painted(`\\b(?:fill|stroke)-${token}`, `(?<![\\w-])(?:fill|stroke):\\s*['"]?var\\(--${token}`)
  expect([...svg].filter((name) => !exempt.has(name) && !pairs.some(({ color }) => color.name === name))).toEqual([])
  // It reads both ways of painting: a utility, as the trend chart's rules are painted, and a style, as its marks are.
  expect([...svg]).toEqual(expect.arrayContaining(['border', 'data-1', 'background']))

  // A border or an outline that marks something, such as the chosen list tab's underline (#181) or a
  // control's edge, is paired too. The border token is exempt here as well: its rules are decorative.
  const edges = painted(`\\b(?:border|outline)(?:-[blrtxy])?-${token}`, `(?<![\\w-])(?:border|outline)(?:-[a-z]+)?-color:\\s*var\\(--${token}`)
  expect([...edges].filter((name) => name !== 'border' && !pairs.some(({ color }) => color.name === name))).toEqual([])
  expect([...edges]).toEqual(expect.arrayContaining(['primary', 'input', 'ring']))
})

test('styles.css turns every token into Tailwind utilities, and has a utility for every type role', () => {
  // Tailwind reads its theme from CSS at build time, so the tokens and the type scale are
  // listed there too. This keeps the lists in step.
  const css = sourceFiles().find(({ path }) => path.endsWith('styles.css'))!.text
  const tokens = allColorTokens(FAKE_CLUB)

  expect(tokens.filter(({ name }) => !css.includes(`--color-${name}: var(--${name});`)).map(({ name }) => name))
    .toEqual([])
  expect(TYPE_SCALE.filter(({ utility }) => !css.includes(`@utility ${utility} {`)).map(({ utility }) => utility))
    .toEqual([])
})

test('styles.css self-hosts Public Sans at weights 400, 600 and 800 with swap fallback and tabular figures on tables', () => {
  const css = sourceFiles().find(({ path }) => path.endsWith('styles.css'))!.text
  const fontFaces = [...css.matchAll(/@font-face\s*\{[^}]*\}/g)].map(([block]) => block)

  for (const { weight, file } of TYPEFACE.weights) {
    const face = fontFaces.find(
      (block) =>
        block.includes(`font-family: '${TYPEFACE.name}';`) &&
        block.includes(`font-weight: ${weight};`) &&
        block.includes(`url('/fonts/${file}')`),
    )
    expect(face, `a @font-face rule for ${TYPEFACE.name} ${weight}`).toBeDefined()
    expect(face).toContain('font-display: swap;')
  }
  expect(css).toContain(`font-family: '${TYPEFACE.name}', ${TYPEFACE.fallback};`)
  expect(css).toMatch(/table\s*\{[^}]*font-variant-numeric:\s*tabular-nums;/s)
})

test('the font files and their SIL Open Font License 1.1 text ship together in public/fonts', () => {
  for (const { file } of TYPEFACE.weights) {
    expect(existsSync(`public/fonts/${file}`), `public/fonts/${file}`).toBe(true)
  }
  const licensePath = `public/fonts/${TYPEFACE.licenseFile}`
  expect(existsSync(licensePath), licensePath).toBe(true)
  const license = readFileSync(licensePath, 'utf8')
  expect(license).toContain('SIL OPEN FONT LICENSE Version 1.1')
  expect(license).toContain(TYPEFACE.name)
})

// Two colors about 10 apart by CIEDE2000 read as different colors at a glance, not just
// as noticeably different (about 1). It's a rule of thumb, so the test below also shows
// it failing the classic red and green that deuteranopes confuse.
const DISTINCT = 10

test('color differences match the published worked examples', () => {
  // Sharma, Wu and Dalal (2005), table 1, pairs 1 and 17.
  expect(difference([50, 2.6772, -79.7751], [50, 0, -82.7485])).toBeCloseTo(2.0425, 4)
  expect(difference([50, 2.5, 0], [73, 25, -18])).toBeCloseTo(27.1492, 4)
})

/** Full color vision, then each kind of color blindness, by name. */
const VISIONS: Array<[string, Vision | undefined]> = [
  ['full color vision', undefined],
  ['protanopia', 'protanopia'],
  ['deuteranopia', 'deuteranopia'],
  ['tritanopia', 'tritanopia'],
]

test.each(VISIONS)('every pair of data colors looks distinct with %s', (_, vision) => {
  const { pair, difference } = closestPair(DATA_PALETTE.map(({ value }) => value), vision)

  expect(difference, `${pair.join(' and ')} are the closest`).toBeGreaterThanOrEqual(DISTINCT)
})

test.each(VISIONS)("the percentile scale's bottom, middle and top look distinct with %s", (_, vision) => {
  // Low, average and high must be told apart at a glance. Neighboring steps needn't be: the
  // number on each bar says which it is.
  const steps = [PERCENTILE_SCALE[0], PERCENTILE_SCALE[4], PERCENTILE_SCALE[8]].map(({ value }) => value)
  const { pair, difference } = closestPair(steps, vision)

  expect(difference, `${pair.join(' and ')} are the closest`).toBeGreaterThanOrEqual(DISTINCT)
})

test('the color-blind check fails the red and green that deuteranopes confuse', () => {
  // D3's category10 red and green: plainly different to most readers, nearly the same
  // with deuteranopia.
  expect(closestPair(['#D62728', '#2CA02C']).difference).toBeGreaterThan(DISTINCT)
  expect(closestPair(['#D62728', '#2CA02C'], 'deuteranopia').difference).toBeLessThan(DISTINCT)
})

test("the data palette is the same whatever the club's colors", () => {
  const data = (club: typeof FAKE_CLUB) => colorPairs(club).filter(({ color }) => color.name.startsWith('data-'))

  for (const club of committedClubs()) {
    expect(data(club)).toEqual(data(FAKE_CLUB))
  }
  expect(data(FAKE_CLUB)).toHaveLength(4)
})

test("the percentile scale is the same whatever the club's colors", () => {
  const scale = (club: typeof FAKE_CLUB) =>
    colorPairs(club).filter(({ color }) => color.name.startsWith('percentile-'))

  for (const club of committedClubs()) {
    expect(scale(club)).toEqual(scale(FAKE_CLUB))
  }
  // Each of the 9 steps is paired against both white (the page and the highlighted row's white
  // track) and muted (a normal row's bar track).
  expect(scale(FAKE_CLUB)).toHaveLength(PERCENTILE_SCALE.length * 2)
})

test.each([
  ...committedClubs().map((club) => [club.name, club] as const),
  ['a fake club', FAKE_CLUB] as const,
])("every percentile step meets 3:1 on white and on muted, and the highlighted row's white track meets 3:1 on %s's primary fill", (_, club) => {
  const pairs = colorPairs(club)
  // Every step against white (background) and against the normal track (muted).
  for (const { name } of PERCENTILE_SCALE) {
    const onWhite = pairs.find(({ color, on }) => color.name === name && on.name === 'background')
    const onMuted = pairs.find(({ color, on }) => color.name === name && on.name === 'muted')
    expect(onWhite, `${name} on background`).toBeDefined()
    expect(onMuted, `${name} on muted`).toBeDefined()
    expect(onWhite!.ratio).toBeGreaterThanOrEqual(AA['non-text'])
    expect(onMuted!.ratio).toBeGreaterThanOrEqual(AA['non-text'])
  }
  // Highlighted row: white track (background) sits on the club's primary fill, holding the bar.
  const trackOnPrimary = pairs.find(({ color, on }) => color.name === 'background' && on.name === 'primary')
  expect(trackOnPrimary, 'background on primary').toBeDefined()
  expect(trackOnPrimary!.ratio).toBeGreaterThanOrEqual(AA['non-text'])
})

test.each([
  ...committedClubs().map((club) => [club.name, club] as const),
  ['a fake club', FAKE_CLUB] as const,
])('the In trade talks neutral badge meets WCAG AA on normal and highlighted board rows, and printed, for %s', (_, club) => {
  const pairs = colorPairs(club)
  // Badge text (foreground) on the neutral pill (muted), on both normal and highlighted rows.
  const textOnPill = pairs.find(({ color, on }) => color.name === 'foreground' && on.name === 'muted')
  expect(textOnPill, 'foreground on muted').toBeDefined()
  expect(textOnPill!.ratio).toBeGreaterThanOrEqual(AA.text)
  // Printed badge text and outline (foreground) on white paper (background).
  const textOnPaper = pairs.find(({ color, on }) => color.name === 'foreground' && on.name === 'background')
  expect(textOnPaper, 'foreground on background').toBeDefined()
  expect(textOnPaper!.ratio).toBeGreaterThanOrEqual(AA.text)
  // Highlighted board row: neutral pill (muted) stands out against the club's primary fill.
  const pillOnPrimary = pairs.find(({ color, on }) => color.name === 'muted' && on.name === 'primary')
  expect(pillOnPrimary, 'muted on primary').toBeDefined()
  expect(pillOnPrimary!.ratio).toBeGreaterThanOrEqual(AA['non-text'])
})
