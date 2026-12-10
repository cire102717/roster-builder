/** Seam 4's helpers: whole routes rendered from a sample snapshot, read as the reader sees them. */

import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { render, within } from '@testing-library/react'
import { createAppRouter } from '../src/router.tsx'
import type { Snapshot } from '../src/snapshot/snapshot.gen.ts'

/** Renders the app at `path`, serving `snapshot`. */
export function renderRoute(path: string, snapshot: Snapshot) {
  const history = createMemoryHistory({ initialEntries: [path] })
  render(<RouterProvider router={createAppRouter({ snapshot, history })} />)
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
