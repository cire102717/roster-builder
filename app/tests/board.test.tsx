/** Seam 4: the board route, rendered whole from a sample snapshot. */

import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { render, screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { createAppRouter } from '../src/router.tsx'
import type { Snapshot } from '../src/snapshot/snapshot.gen.ts'

// Three hitters' real lines as the pipeline writes them: 2025 from Lahman, 2026 from
// Savant. Durán debuted in 2026, so Lahman doesn't have him yet.
const SAMPLE: Snapshot = {
  schema_version: 3,
  built_at: '2026-12-09T17:30:05Z',
  season: 2026,
  hitters: [
    {
      mlbam_id: 660710,
      lahman_id: null,
      name: 'Rodolfo Durán',
      seasons: [
        { season: 2026, g: 38, pa: 91, ab: 82, r: 8, h: 12, doubles: 4, triples: 0, hr: 3,
          rbi: 8, sb: 0, cs: 0, bb: 7, so: 24, ibb: 0, hbp: 1, sh: 1, sf: 0, gidp: 3 },
      ],
    },
    {
      mlbam_id: 677800,
      lahman_id: 'abreuwi02',
      name: 'Wilyer Abreu',
      seasons: [
        { season: 2025, g: 115, pa: 417, ab: 373, r: 53, h: 92, doubles: 17, triples: 0, hr: 22,
          rbi: 69, sb: 6, cs: 3, bb: 40, so: 101, ibb: 5, hbp: 0, sh: 1, sf: 3, gidp: 8 },
        { season: 2026, g: 157, pa: 679, ab: 597, r: 81, h: 148, doubles: 38, triples: 4, hr: 24,
          rbi: 76, sb: 8, cs: 4, bb: 71, so: 141, ibb: 3, hbp: 3, sh: 1, sf: 7, gidp: 9 },
      ],
    },
    {
      mlbam_id: 682928,
      lahman_id: 'abramcj01',
      name: 'CJ Abrams',
      seasons: [
        { season: 2025, g: 144, pa: 635, ab: 580, r: 92, h: 149, doubles: 35, triples: 5, hr: 19,
          rbi: 60, sb: 31, cs: 3, bb: 37, so: 125, ibb: 1, hbp: 14, sh: 1, sf: 3, gidp: 5 },
        { season: 2026, g: 152, pa: 654, ab: 579, r: 93, h: 151, doubles: 30, triples: 4, hr: 33,
          rbi: 106, sb: 34, cs: 6, bb: 57, so: 158, ibb: 4, hbp: 12, sh: 0, sf: 6, gidp: 9 },
      ],
    },
  ],
}

// The same three hitters as the board shows them.
const DURAN_2026 = { Hitter: 'Rodolfo Durán', G: '38', PA: '91', AB: '82', R: '8', H: '12',
  '2B': '4', '3B': '0', HR: '3', RBI: '8', SB: '0', CS: '0', BB: '7', SO: '24' }
const ABREU_2026 = { Hitter: 'Wilyer Abreu', G: '157', PA: '679', AB: '597', R: '81', H: '148',
  '2B': '38', '3B': '4', HR: '24', RBI: '76', SB: '8', CS: '4', BB: '71', SO: '141' }
const ABRAMS_2026 = { Hitter: 'CJ Abrams', G: '152', PA: '654', AB: '579', R: '93', H: '151',
  '2B': '30', '3B': '4', HR: '33', RBI: '106', SB: '34', CS: '6', BB: '57', SO: '158' }

test('the board lists every hitter in the snapshot with their 2026 line', async () => {
  const board = await openBoard(SAMPLE)

  expect(rowsOf(board)).toEqual([DURAN_2026, ABREU_2026, ABRAMS_2026])
})

test('a hitter with Lahman seasons too shows their 2026 line', async () => {
  const board = await openBoard({ ...SAMPLE, hitters: [SAMPLE.hitters[2]!] })

  expect(rowsOf(board)).toEqual([ABRAMS_2026])
})

test('the board credits Baseball Savant for the 2026 lines', async () => {
  await openBoard(SAMPLE)

  // Savant's data is MLB Advanced Media's.
  const credit = screen.getByRole('contentinfo')
  expect(credit.textContent).toContain('2026 stats from Baseball Savant, © 2026 MLB Advanced Media, L.P.')
  expect(within(credit).getByRole('link', { name: 'Baseball Savant' }).getAttribute('href'))
    .toBe('https://baseballsavant.mlb.com/')
})

test("the Savant credit follows the snapshot's season", async () => {
  await openBoard({ ...SAMPLE, season: 2027, hitters: [] })

  expect(screen.getByRole('contentinfo').textContent)
    .toContain('2027 stats from Baseball Savant, © 2027 MLB Advanced Media, L.P.')
})

test('the board says when its data was built and which schema version it uses', async () => {
  // Late evening of November 30 in Washington, but already December 1 in UTC.
  await openBoard({ ...SAMPLE, built_at: '2026-12-01T02:30:00Z' })

  expect(screen.getByRole('contentinfo').textContent).toContain('Data built December 1, 2026 (UTC) · schema v3')
})

test('the board credits the Lahman Baseball Database under its license', async () => {
  await openBoard(SAMPLE)

  // The terms in Lahman's own readme: copyright SABR, CC BY-SA 3.0 Unported.
  const credit = screen.getByRole('contentinfo')
  expect(credit.textContent).toContain('© 1996–2025 SABR')
  expect(within(credit).getByRole('link', { name: 'Lahman Baseball Database' }).getAttribute('href'))
    .toBe('https://sabr.org/lahman-database/')
  expect(within(credit).getByRole('link', { name: 'CC BY-SA 3.0' }).getAttribute('href'))
    .toBe('https://creativecommons.org/licenses/by-sa/3.0/')
})

test('the board credits the Chadwick register under its license', async () => {
  await openBoard(SAMPLE)

  // The terms in the register's own readme: the Open Data Commons Attribution License.
  const credit = screen.getByRole('contentinfo')
  expect(within(credit).getByRole('link', { name: 'Chadwick Baseball Bureau Persons Register' }).getAttribute('href'))
    .toBe('https://github.com/chadwickbureau/register')
  expect(within(credit).getByRole('link', { name: 'ODC-BY 1.0' }).getAttribute('href'))
    .toBe('https://opendatacommons.org/licenses/by/1-0/')
})

/** Renders the app at the board's URL and returns the board, named for its season. */
function openBoard(snapshot: Snapshot) {
  const history = createMemoryHistory({ initialEntries: ['/'] })
  render(<RouterProvider router={createAppRouter({ snapshot, history })} />)
  return screen.findByRole('table', { name: `Hitters, ${snapshot.season} season` })
}

/** Each body row of a table, keyed by column header, as the reader sees it. */
function rowsOf(table: HTMLElement) {
  const [header, ...rows] = within(table).getAllByRole('row')
  const columns = within(header!).getAllByRole('columnheader').map((cell) => cell.textContent)
  return rows.map((row) => {
    const cells = [...within(row).queryAllByRole('rowheader'), ...within(row).getAllByRole('cell')]
    return Object.fromEntries(cells.map((cell, i) => [columns[i], cell.textContent]))
  })
}
