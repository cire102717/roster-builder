import type { ClubProfile } from '../src/club.ts'

/** A club that isn't the real one. Every route test runs against it, so a page that
 * names the real club or wears its colors without reading the club profile fails. */
export const FAKE_CLUB: ClubProfile = {
  name: 'Riverton Otters',
  abbreviation: 'RIV',
  colors: { primary: '#0B5149', on_primary: '#FFFFFF', accent: '#B4400B' },
  payroll_room: {
    season: 2027,
    dollars: 42_500_000,
    reason:
      'The Gazette reports the club will hold its payroll and spend what comes off the books, less the closer it ' +
      'signed before the lockout.',
    sources: [
      {
        title: 'Otters have room to add a bat',
        publisher: 'Riverton Gazette',
        url: 'https://gazette.example/otters-room',
        published: '2026-11-20',
      },
      {
        title: 'Otters sign a closer',
        publisher: 'River Valley Sports',
        url: 'https://rivervalley.example/otters-closer',
        published: '2026-11-28',
      },
    ],
  },
  competitive_window: {
    first_season: 2028,
    last_season: 2031,
    reason: 'Its best young hitters reach the majors in 2028, and its ace is signed through 2031.',
    sources: [
      {
        title: 'Otters prospects on the doorstep',
        publisher: 'Riverton Gazette',
        url: 'https://gazette.example/otters-prospects',
        published: '2026-09-30',
      },
      {
        title: 'Otters lock up their ace',
        publisher: 'River Valley Sports',
        url: 'https://rivervalley.example/otters-ace',
        published: '2026-08-14',
      },
    ],
  },
}
