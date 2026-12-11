/** The sources the snapshot is built from, as every page's footer and the Data & Sources page credit
 * them (ADR-0001). */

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

/** The notice that the site isn't affiliated with MLB or the club it's served for. */
export function notAffiliated(club: ClubProfile): string {
  return `Non-commercial; not affiliated with MLB or the ${club.name}.`
}
