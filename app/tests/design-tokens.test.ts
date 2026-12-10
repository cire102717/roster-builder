/** The design tokens: every color the interface is painted with, and whether everyone
 * on staff can read it. */

import { expect, test } from 'vitest'
import { committedClub } from '../src/club.ts'
import { colorPairs, colorTokens, contrastRatio, DATA_PALETTE } from '../src/design/tokens.ts'
import { closestPair, difference, type Vision } from './color-vision.ts'
import { FAKE_CLUB } from './fake-club.ts'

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
  ['the real club', committedClub],
  ['a fake club', FAKE_CLUB],
])('every color in use meets WCAG AA against what it sits on, for %s', (_, club) => {
  const pairs = colorPairs(club)

  const failing = pairs
    .map(({ color, on, kind }) => ({ color: color.name, on: on.name, ratio: contrastRatio(color.value, on.value), kind }))
    .filter(({ ratio, kind }) => ratio < AA[kind])
  expect(failing).toEqual([])
})

test('the pairs checked include every text color on every surface it is used on', () => {
  const text = colorPairs(FAKE_CLUB)
    .filter(({ kind }) => kind === 'text')
    .map(({ color, on }) => `${color.name} on ${on.name}`)

  expect(text).toEqual([
    'foreground on background',
    'muted-foreground on background',
    'foreground on muted',
    'muted-foreground on muted',
    'primary on background',
    'club-foreground on club',
    'caution-foreground on caution',
  ])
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

test.each<[string, Vision | undefined]>([
  ['full color vision', undefined],
  ['protanopia', 'protanopia'],
  ['deuteranopia', 'deuteranopia'],
  ['tritanopia', 'tritanopia'],
])('every pair of data colors looks distinct with %s', (_, vision) => {
  const { pair, difference } = closestPair(DATA_PALETTE.map(({ value }) => value), vision)

  expect(difference, `${pair.join(' and ')} are the closest`).toBeGreaterThanOrEqual(DISTINCT)
})

test('the color-blind check fails the red and green that deuteranopes confuse', () => {
  // D3's category10 red and green: plainly different to most readers, nearly the same
  // with deuteranopia.
  expect(closestPair(['#D62728', '#2CA02C']).difference).toBeGreaterThan(DISTINCT)
  expect(closestPair(['#D62728', '#2CA02C'], 'deuteranopia').difference).toBeLessThan(DISTINCT)
})

test("the data palette is the same whatever the club's colors", () => {
  const data = (club: typeof FAKE_CLUB) => colorTokens(club).filter(({ name }) => name.startsWith('data-'))

  expect(data(FAKE_CLUB)).toEqual(data(committedClub))
  expect(data(FAKE_CLUB)).toHaveLength(4)
})
