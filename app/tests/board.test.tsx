/** Seam 4: the board route, rendered whole from a sample snapshot. */

import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { render, screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { createAppRouter } from '../src/router.tsx'
import type { Snapshot } from '../src/snapshot/snapshot.gen.ts'

// Two hitters' real 2025 lines, as the pipeline writes them.
const SAMPLE: Snapshot = {
  schema_version: 2,
  built_at: '2026-12-09T17:30:05Z',
  season: 2025,
  hitters: [
    {
      lahman_id: 'abramcj01',
      mlbam_id: 682928,
      name: 'CJ Abrams',
      seasons: [
        { season: 2025, g: 144, pa: 635, ab: 580, r: 92, h: 149, doubles: 35, triples: 5, hr: 19,
          rbi: 60, sb: 31, cs: 3, bb: 37, so: 125, ibb: 1, hbp: 14, sh: 1, sf: 3, gidp: 5 },
      ],
    },
    {
      lahman_id: 'abreuwi02',
      mlbam_id: 677800,
      name: 'Wilyer Abreu',
      seasons: [
        { season: 2025, g: 115, pa: 417, ab: 373, r: 53, h: 92, doubles: 17, triples: 0, hr: 22,
          rbi: 69, sb: 6, cs: 3, bb: 40, so: 101, ibb: 5, hbp: 0, sh: 1, sf: 3, gidp: 8 },
      ],
    },
  ],
}

// The same two hitters as the board shows them.
const ABRAMS_2025 = { Hitter: 'CJ Abrams', G: '144', PA: '635', AB: '580', R: '92', H: '149',
  '2B': '35', '3B': '5', HR: '19', RBI: '60', SB: '31', CS: '3', BB: '37', SO: '125' }
const ABREU_2025 = { Hitter: 'Wilyer Abreu', G: '115', PA: '417', AB: '373', R: '53', H: '92',
  '2B': '17', '3B': '0', HR: '22', RBI: '69', SB: '6', CS: '3', BB: '40', SO: '101' }

test('the board lists every hitter in the snapshot with their 2025 line', async () => {
  const board = await openBoard(SAMPLE)

  expect(rowsOf(board)).toEqual([ABRAMS_2025, ABREU_2025])
})

test('a hitter with several seasons shows their 2025 line', async () => {
  const abrams = SAMPLE.hitters[0]!
  const earlier = { season: 2024, g: 10, pa: 40, ab: 36, r: 4, h: 9, doubles: 2, triples: 0, hr: 1,
    rbi: 3, sb: 2, cs: 0, bb: 3, so: 8, ibb: 0, hbp: 1, sh: 0, sf: 0, gidp: 1 }

  const board = await openBoard({
    ...SAMPLE,
    hitters: [{ ...abrams, seasons: [earlier, ...abrams.seasons] }],
  })

  expect(rowsOf(board)).toEqual([ABRAMS_2025])
})

test('the board says when its data was built and which schema version it uses', async () => {
  // Late evening of November 30 in Washington, but already December 1 in UTC.
  await openBoard({ ...SAMPLE, built_at: '2026-12-01T02:30:00Z' })

  expect(screen.getByRole('contentinfo').textContent).toContain('Data built December 1, 2026 (UTC) · schema v2')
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
