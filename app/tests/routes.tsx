/** Seam 4's helpers: whole routes rendered from a sample snapshot, read as the reader sees them. */

import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { render, within } from '@testing-library/react'
import type { ClubProfile } from '../src/club.ts'
import { createAppRouter } from '../src/router.tsx'
import type { Snapshot } from '../src/snapshot/snapshot.gen.ts'
import { FAKE_CLUB } from './fake-club.ts'

export { FAKE_CLUB }

/** Renders the app at `path`, serving `snapshot` for `club`. */
export function renderRoute(path: string, snapshot: Snapshot, club: ClubProfile = FAKE_CLUB) {
  const history = createMemoryHistory({ initialEntries: [path] })
  render(<RouterProvider router={createAppRouter({ snapshot, club, history })} />)
}

/** Each body row of a table, keyed by column header, as the reader sees it. */
export function rowsOf(table: HTMLElement) {
  const [header, ...rows] = within(table).getAllByRole('row')
  const columns = within(header!).getAllByRole('columnheader').map((cell) => cell.textContent)
  return rows.map((row) => {
    const cells = [...within(row).queryAllByRole('rowheader'), ...within(row).getAllByRole('cell')]
    return Object.fromEntries(cells.map((cell, i) => [columns[i], cell.textContent]))
  })
}

/** Every mention of WAR in `text` that doesn't say it's approximate (ADR-0003), with the
 * words around it, so a failure shows where it is. */
export function unqualifiedWar(text: string): string[] {
  return [...text.matchAll(/WAR(?! \(approx\.\))/g)].map(({ index }) => text.slice(Math.max(0, index - 30), index + 30))
}
