// @vitest-environment node
/** The club choice: which club a build or the dev server serves, from CLUB and the club folders. */

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, test } from 'vitest'
import { chooseClub, clubModule, showBriefs, showConnector, showPlans, writeClubFrame } from '../scripts/club-choice.ts'
import { FAKE_CLUB } from './fake-club.ts'

const made: string[] = []
afterEach(() => made.splice(0).forEach((dir) => rmSync(dir, { recursive: true })))

/** A clubs directory with a folder for each abbreviation, holding a profile that gives it. */
function clubsDir(...abbreviations: string[]): string {
  const dir = mkdtempSync(join(tmpdir(), 'clubs-'))
  made.push(dir)
  for (const abbreviation of abbreviations) {
    mkdirSync(join(dir, abbreviation))
    writeFileSync(join(dir, abbreviation, 'club.json'), JSON.stringify({ ...FAKE_CLUB, abbreviation }))
  }
  return dir
}

test('a known club resolves to its folder', () => {
  const dir = clubsDir('RIV', 'BAY')

  expect(chooseClub('BAY', dir)).toBe(join(dir, 'BAY'))
})

test('a missing club fails, naming the clubs that exist', () => {
  const dir = clubsDir('RIV', 'BAY')

  expect(() => chooseClub(undefined, dir)).toThrow(
    'Set CLUB to the club to serve, by its abbreviation. The clubs are BAY and RIV.',
  )
  expect(() => chooseClub('', dir)).toThrow('Set CLUB to the club to serve')
})

test('an unknown club fails, naming the clubs that exist', () => {
  expect(() => chooseClub('OAK', clubsDir('RIV', 'BAY'))).toThrow(
    "There's no club OAK. The clubs are BAY and RIV.",
  )
  expect(() => chooseClub('OAK', clubsDir('RIV'))).toThrow('The only club is RIV.')
  expect(() => chooseClub('OAK', clubsDir())).toThrow("There's no club OAK. There are no clubs.")
})

test('a file beside the club folders is not a club', () => {
  const dir = clubsDir('RIV', 'BAY')
  writeFileSync(join(dir, '.DS_Store'), '')

  expect(() => chooseClub('.DS_Store', dir)).toThrow("There's no club .DS_Store. The clubs are BAY and RIV.")
})

test("a club whose profile gives another abbreviation than its folder's name fails", () => {
  const dir = clubsDir('RIV', 'BAY')
  writeFileSync(join(dir, 'BAY', 'club.json'), JSON.stringify({ ...FAKE_CLUB, abbreviation: 'BYS' }))

  expect(() => chooseClub('BAY', dir)).toThrow(
    "The club profile in BAY's folder gives its abbreviation as BYS. A club's folder is named by its abbreviation. The clubs are BAY and RIV.",
  )
})

test('writeClubFrame writes only the chosen club name and colors', () => {
  const dir = clubsDir('RIV', 'BAY')
  const target = join(dir, 'out', 'club-frame.json')

  writeClubFrame(join(dir, 'BAY'), target)

  expect(JSON.parse(readFileSync(target, 'utf8'))).toEqual({
    name: FAKE_CLUB.name,
    colors: FAKE_CLUB.colors,
  })
})

/** What `virtual:club` is for the club folder `folder`, as the plugin writes it. */
function moduleFor(folder: string, { withBriefs = false, withConnector = false, withPlans = false } = {}): string {
  const load = clubModule(folder, { withBriefs, withConnector, withPlans }).load as (id: string) => string
  return load.call({ addWatchFile: () => {} } as never, '\0virtual:club')
}

test('the club module holds no Briefs unless they are switched on, though the club has some', () => {
  const folder = join(clubsDir('RIV'), 'RIV')
  writeFileSync(join(folder, 'pool.json'), '{}')
  writeFileSync(join(folder, 'briefs.json'), JSON.stringify({ club: 'RIV', briefs: ['prose'] }))

  expect(moduleFor(folder)).toContain('export const briefs = null')
  expect(moduleFor(folder)).not.toContain('prose')
  expect(moduleFor(folder, { withBriefs: true })).toContain('prose')
})

test("switching Briefs on fails for a club with none, or with another club's", () => {
  const folder = join(clubsDir('RIV'), 'RIV')
  writeFileSync(join(folder, 'pool.json'), '{}')
  expect(() => moduleFor(folder, { withBriefs: true })).toThrow('SHOW_BRIEFS is 1, but RIV has no briefs.json')

  writeFileSync(join(folder, 'briefs.json'), JSON.stringify({ club: 'BAY', briefs: [] }))
  expect(() => moduleFor(folder, { withBriefs: true })).toThrow("RIV's briefs.json is for BAY")
})

test('the club module says whether the connector is switched on', () => {
  const folder = join(clubsDir('RIV'), 'RIV')
  writeFileSync(join(folder, 'pool.json'), '{}')

  expect(moduleFor(folder)).toContain('export const connector = false')
  expect(moduleFor(folder, { withConnector: true })).toContain('export const connector = true')
})

test('only SHOW_CONNECTOR=1 switches the connector on, and a value that reads as a mistake fails', () => {
  expect(showConnector('1')).toBe(true)
  for (const off of [undefined, '', '0']) expect(showConnector(off)).toBe(false)
  expect(() => showConnector('true')).toThrow(
    'SHOW_CONNECTOR is "true". Set it to 1 to show the connector, or leave it unset.',
  )
})

test('only SHOW_BRIEFS=1 switches Briefs on, and a value that reads as a mistake fails', () => {
  expect(showBriefs('1')).toBe(true)
  for (const off of [undefined, '', '0']) expect(showBriefs(off)).toBe(false)
  expect(() => showBriefs('true')).toThrow('SHOW_BRIEFS is "true". Set it to 1 to show Briefs, or leave it unset.')
})

test('the club module holds no Acquisition Plans unless they are switched on, though the club has some', () => {
  const folder = join(clubsDir('RIV'), 'RIV')
  writeFileSync(join(folder, 'pool.json'), '{}')
  writeFileSync(join(folder, 'plans.json'), JSON.stringify({ club: 'RIV', plans: ['plan-prose'] }))

  expect(moduleFor(folder)).toContain('export const plans = null')
  expect(moduleFor(folder)).not.toContain('plan-prose')
  expect(moduleFor(folder, { withPlans: true })).toContain('plan-prose')
})

test("switching Acquisition Plans on fails for a club with none, or with another club's", () => {
  const folder = join(clubsDir('RIV'), 'RIV')
  writeFileSync(join(folder, 'pool.json'), '{}')
  expect(() => moduleFor(folder, { withPlans: true })).toThrow('SHOW_PLANS is 1, but RIV has no plans.json')

  writeFileSync(join(folder, 'plans.json'), JSON.stringify({ club: 'BAY', plans: [] }))
  expect(() => moduleFor(folder, { withPlans: true })).toThrow("RIV's plans.json is for BAY")
})

test('only SHOW_PLANS=1 switches Acquisition Plans on, and a value that reads as a mistake fails', () => {
  expect(showPlans('1')).toBe(true)
  for (const off of [undefined, '', '0']) expect(showPlans(off)).toBe(false)
  expect(() => showPlans('true')).toThrow(
    'SHOW_PLANS is "true". Set it to 1 to show Acquisition Plans, or leave it unset.',
  )
})
