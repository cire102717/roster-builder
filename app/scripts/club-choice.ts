/** Which club a build or the dev server serves. vite.config.ts chooses it from CLUB. */

import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Plugin } from 'vite'

/** The folder of the club `club` names, by its abbreviation, in `clubsDir`: each club has a
 * folder there, named by its abbreviation, holding its club profile. */
export function chooseClub(club: string | undefined, clubsDir: string): string {
  const clubs = readdirSync(clubsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
  const theClubs =
    clubs.length === 1 ? `The only club is ${clubs[0]}.` : `The clubs are ${new Intl.ListFormat('en').format(clubs)}.`
  if (!club) {
    throw new Error(`Set CLUB to the club to serve, by its abbreviation. ${theClubs}`)
  }
  if (!clubs.includes(club)) {
    throw new Error(`There's no club ${club}. ${theClubs}`)
  }
  const folder = join(clubsDir, club)
  const { abbreviation } = JSON.parse(readFileSync(join(folder, 'club.json'), 'utf8')) as { abbreviation: string }
  if (abbreviation !== club) {
    throw new Error(
      `The club profile in ${club}'s folder gives its abbreviation as ${abbreviation}. A club's folder is named by its abbreviation.`,
    )
  }
  return folder
}

const CLUB_MODULE = 'virtual:club'

/** A Vite plugin serving `virtual:club`, the one module the app reads its club from: the club
 * profile in `folder` and no other club's. */
export function clubModule(folder: string): Plugin {
  const profile = join(folder, 'club.json')
  return {
    name: 'club',
    resolveId: (id) => (id === CLUB_MODULE ? `\0${CLUB_MODULE}` : undefined),
    load(id) {
      if (id !== `\0${CLUB_MODULE}`) {
        return undefined
      }
      this.addWatchFile(profile)
      return `export const profile = ${readFileSync(profile, 'utf8')}`
    },
  }
}
