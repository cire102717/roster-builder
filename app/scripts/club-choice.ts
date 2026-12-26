/** Which club a build or the dev server serves, and the module that gives the app that club's
 * profile, pool and Briefs. vite.config.ts chooses the club from CLUB and adds the module. */

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import type { Plugin } from 'vite'
import type { Briefs } from '../src/briefs.gen.ts'
import type { ClubProfile } from '../src/club.gen.ts'
import type { Pool } from '../src/pool.gen.ts'

/** The file in each club's folder that holds its club profile. */
export const PROFILE_FILE = 'club.json'

/** The file in each club's folder that holds its pool, which the pipeline builds. */
const POOL_FILE = 'pool.json'

/** The club's Briefs, in its folder once they're generated. */
export const BRIEFS_FILE = 'briefs.json'

/** The abbreviations of the clubs in `clubsDir`, in order. Each club has a folder there, named
 * by its abbreviation, holding its club profile. Anything else there isn't a club. */
export function clubFolders(clubsDir: string): string[] {
  return readdirSync(clubsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
}

/** The club profile in a club's folder. */
export function readClubProfile(folder: string): ClubProfile {
  return JSON.parse(readFileSync(join(folder, PROFILE_FILE), 'utf8')) as ClubProfile
}

/** Writes only the chosen club's name and colors for the access gate's 401 prompt (ADR-0010, ADR-0012). */
export function writeClubFrame(folder: string, targetFile: string): void {
  const { name, colors } = readClubProfile(folder)
  mkdirSync(dirname(targetFile), { recursive: true })
  writeFileSync(
    targetFile,
    JSON.stringify({
      name,
      colors: {
        primary: colors.primary,
        on_primary: colors.on_primary,
        accent: colors.accent,
      },
    }),
  )
}

/** The club's pool in its folder. */
export function readClubPool(folder: string): Pool {
  return JSON.parse(readFileSync(join(folder, POOL_FILE), 'utf8')) as Pool
}

/** The folder of the club `club` names, by its abbreviation, in `clubsDir`. */
export function chooseClub(club: string | undefined, clubsDir: string): string {
  const clubs = clubFolders(clubsDir)
  if (!club) {
    throw new Error(`Set CLUB to the club to serve, by its abbreviation. ${nameTheClubs(clubs)}`)
  }
  if (!clubs.includes(club)) {
    throw new Error(`There's no club ${club}. ${nameTheClubs(clubs)}`)
  }
  const folder = join(clubsDir, club)
  const { abbreviation } = readClubProfile(folder)
  if (abbreviation !== club) {
    throw new Error(
      `The club profile in ${club}'s folder gives its abbreviation as ${abbreviation}. ` +
        `A club's folder is named by its abbreviation. ${nameTheClubs(clubs)}`,
    )
  }
  return folder
}

/** A sentence naming the clubs there are. */
function nameTheClubs(clubs: string[]): string {
  if (clubs.length === 0) return 'There are no clubs.'
  if (clubs.length === 1) return `The only club is ${clubs[0]}.`
  return `The clubs are ${new Intl.ListFormat('en').format(clubs)}.`
}

/** Whether the build shows Briefs, from SHOW_BRIEFS. */
export function showBriefs(flag: string | undefined): boolean {
  return isOn('SHOW_BRIEFS', 'Briefs', flag)
}

/** Whether the build serves the connector, from SHOW_CONNECTOR. */
export function showConnector(flag: string | undefined): boolean {
  return isOn('SHOW_CONNECTOR', 'the connector', flag)
}

/** Whether the switch `name`, which shows `what`, is on: only when it's 1. A value that looks like an attempt to
 * switch it on fails, rather than leaving it off without a word. */
function isOn(name: string, what: string, flag: string | undefined): boolean {
  if (flag === '1') return true
  if (flag === undefined || flag === '' || flag === '0') return false
  throw new Error(`${name} is "${flag}". Set it to 1 to show ${what}, or leave it unset.`)
}

/** The club's Briefs in `folder`, as its file writes them. A site that shows Briefs needs its own club's. */
function readClubBriefs(folder: string): string {
  const club = basename(folder)
  const file = join(folder, BRIEFS_FILE)
  if (!existsSync(file)) throw new Error(`SHOW_BRIEFS is 1, but ${club} has no ${BRIEFS_FILE}.`)
  const text = readFileSync(file, 'utf8')
  const written = JSON.parse(text) as Briefs
  if (written.club !== club) throw new Error(`${club}'s ${BRIEFS_FILE} is for ${written.club}.`)
  return text
}

const CLUB_MODULE = 'virtual:club'

/** A Vite plugin serving `virtual:club`, the one module the app reads its club from: the club
 * profile, the pool and, if `withBriefs`, the Briefs in `folder`, and no other club's. Without
 * them, `briefs` is null, so the build holds none. `connector` is `withConnector`. The dev server
 * reloads it when a file changes. */
export function clubModule(
  folder: string,
  { withBriefs, withConnector }: { withBriefs: boolean; withConnector: boolean },
): Plugin {
  const profile = join(folder, PROFILE_FILE)
  const pool = join(folder, POOL_FILE)
  return {
    name: 'club',
    resolveId: (id) => (id === CLUB_MODULE ? `\0${CLUB_MODULE}` : undefined),
    load(id) {
      if (id !== `\0${CLUB_MODULE}`) {
        return undefined
      }
      this.addWatchFile(profile)
      this.addWatchFile(pool)
      if (withBriefs) this.addWatchFile(join(folder, BRIEFS_FILE))
      return [
        `export const profile = ${readFileSync(profile, 'utf8')}`,
        `export const pool = ${readFileSync(pool, 'utf8')}`,
        `export const briefs = ${withBriefs ? readClubBriefs(folder) : 'null'}`,
        `export const connector = ${withConnector}`,
      ].join('\n')
    },
  }
}
