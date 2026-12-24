// @vitest-environment node
/** The club choice: which club a build or the dev server serves, from CLUB and the club folders. */

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, test } from 'vitest'
import { chooseClub, writeClubFrame } from '../scripts/club-choice.ts'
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
