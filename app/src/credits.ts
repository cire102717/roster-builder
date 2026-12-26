/** The sources the snapshot is built from, as every page's footer, the Data & Sources page and the
 * connector's answers credit them (ADR-0001). */

import type { ClubProfile } from './club.ts'

export const LAHMAN = {
  name: 'Lahman Baseball Database',
  url: 'https://sabr.org/lahman-database/',
  copyright: '© 1996–2025 SABR',
  license: { name: 'CC BY-SA 3.0', url: 'https://creativecommons.org/licenses/by-sa/3.0/' },
} as const

export const CHADWICK = {
  name: 'Chadwick Baseball Bureau Persons Register',
  url: 'https://github.com/chadwickbureau/register',
  license: { name: 'ODC-BY 1.0', url: 'https://opendatacommons.org/licenses/by/1-0/' },
} as const

export const SAVANT = {
  name: 'Baseball Savant',
  url: 'https://baseballsavant.mlb.com/',
  copyright: '© MLB Advanced Media, L.P.',
} as const

/** The credits every page's footer gives, as lines of text, for a snapshot whose latest season is
 * `season`. The footer (routes/__root.tsx) words them the same, with links. */
export function creditLines(season: number): string[] {
  return [
    `Stats adapted from the ${LAHMAN.name}, ${LAHMAN.copyright}, used under ${LAHMAN.license.name} (${LAHMAN.license.url}): ${LAHMAN.url}`,
    `Player IDs from the ${CHADWICK.name}, used under ${CHADWICK.license.name} (${CHADWICK.license.url}): ${CHADWICK.url}`,
    `${season} stats, and every season's fielding and baserunning run values, from ${SAVANT.name}, ${SAVANT.copyright}: ${SAVANT.url}`,
  ]
}

/** The notice that the site isn't affiliated with MLB or the club it's served for. */
export function notAffiliated(club: ClubProfile): string {
  return `Non-commercial; not affiliated with MLB or the ${club.name}.`
}
