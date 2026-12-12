import type { ClubProfile } from '../src/club.ts'

/** A club that isn't the real one. Every route test runs against it, so a page that
 * names the real club or wears its colors without reading the club profile fails. */
export const FAKE_CLUB: ClubProfile = {
  name: 'Riverton Otters',
  abbreviation: 'RIV',
  colors: { primary: '#0B5149', on_primary: '#FFFFFF', accent: '#B4400B' },
}
