/** Seam 4: the board route, rendered whole from a sample snapshot. */

import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { createAppRouter } from '../src/router.tsx'
import type { Snapshot } from '../src/snapshot/snapshot.gen.ts'

// Three hitters as the pipeline writes them, with real lines: 2025 from Lahman, 2026
// from Savant, and Marcel's 2027 projection. The projections' later seasons are left
// out. Durán debuted in 2026, so Lahman doesn't have him yet.
const SAMPLE: Snapshot = {
  schema_version: 4,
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
      projection: {
        reliability: 0.27,
        seasons: [
          { season: 2027, age: 29, pa: 245.5, ab: 220, r: 27.02, h: 47.51, doubles: 10.23,
            triples: 0.65, hr: 7.63, rbi: 26.09, sb: 3.19, cs: 0.95, bb: 21.02, so: 57.21,
            ibb: 0.53, hbp: 2.79, sh: 1.4, sf: 1.26, gidp: 5.27 },
        ],
      },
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
      projection: {
        reliability: 0.84,
        seasons: [
          { season: 2027, age: 28, pa: 581.2, ab: 513, r: 72.16, h: 128.01, doubles: 30.69,
            triples: 2.35, hr: 22.22, rbi: 74.42, sb: 8.18, cs: 3.61, bb: 58.58, so: 132.34,
            ibb: 2.98, hbp: 2.97, sh: 1.12, sf: 5.43, gidp: 8.96 },
        ],
      },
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
      projection: {
        reliability: 0.86,
        seasons: [
          { season: 2027, age: 27, pa: 590.5, ab: 528, r: 82.41, h: 135.59, doubles: 28.28,
            triples: 4.26, hr: 22.82, rbi: 74.79, sb: 26.61, cs: 5.59, bb: 46.15, so: 127.7,
            ibb: 2.49, hbp: 12.49, sh: 0.85, sf: 4.24, gidp: 6.42 },
        ],
      },
    },
  ],
}

// The same three hitters' 2027 projections as the board shows them, rounded.
const DURAN_2027 = { Hitter: 'Rodolfo Durán', Age: '29', Reliability: '0.27 Low', PA: '246',
  AB: '220', R: '27', H: '48', '2B': '10', '3B': '1', HR: '8', RBI: '26', SB: '3', CS: '1',
  BB: '21', SO: '57' }
const ABREU_2027 = { Hitter: 'Wilyer Abreu', Age: '28', Reliability: '0.84', PA: '581',
  AB: '513', R: '72', H: '128', '2B': '31', '3B': '2', HR: '22', RBI: '74', SB: '8', CS: '4',
  BB: '59', SO: '132' }
const ABRAMS_2027 = { Hitter: 'CJ Abrams', Age: '27', Reliability: '0.86', PA: '591',
  AB: '528', R: '82', H: '136', '2B': '28', '3B': '4', HR: '23', RBI: '75', SB: '27', CS: '6',
  BB: '46', SO: '128' }

test('the board lists every hitter with their projected 2027 line and its reliability', async () => {
  const board = await openBoard(SAMPLE)

  expect(rowsOf(board)).toEqual([DURAN_2027, ABREU_2027, ABRAMS_2027])
})

test('a reliability below 0.70 is badged as low', async () => {
  // 0.70 is about one full season of PA.
  const [, abreu] = SAMPLE.hitters
  const board = await openBoard({
    ...SAMPLE,
    hitters: [
      { ...abreu!, mlbam_id: 1, projection: { ...abreu!.projection, reliability: 0.69 } },
      { ...abreu!, mlbam_id: 2, projection: { ...abreu!.projection, reliability: 0.7 } },
    ],
  })

  expect(rowsOf(board).map((row) => row.Reliability)).toEqual(['0.69 Low', '0.70'])
})

test('the board sorts by a projected stat, most first, then fewest first', async () => {
  const board = await openBoard(SAMPLE)
  const homeRuns = within(board).getByRole('columnheader', { name: 'HR' })

  fireEvent.click(within(homeRuns).getByRole('button'))

  expect(rowsOf(board).map((row) => row.Hitter)).toEqual(['CJ Abrams', 'Wilyer Abreu', 'Rodolfo Durán'])
  expect(homeRuns.getAttribute('aria-sort')).toBe('descending')

  fireEvent.click(within(homeRuns).getByRole('button'))

  expect(rowsOf(board).map((row) => row.Hitter)).toEqual(['Rodolfo Durán', 'Wilyer Abreu', 'CJ Abrams'])
  expect(homeRuns.getAttribute('aria-sort')).toBe('ascending')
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

  expect(screen.getByRole('contentinfo').textContent).toContain('Data built December 1, 2026 (UTC) · schema v4')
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

/** Renders the app at the board's URL and returns the board, named for the season it projects. */
function openBoard(snapshot: Snapshot) {
  const history = createMemoryHistory({ initialEntries: ['/'] })
  render(<RouterProvider router={createAppRouter({ snapshot, history })} />)
  return screen.findByRole('table', { name: `Hitters, ${snapshot.season + 1} projection` })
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
