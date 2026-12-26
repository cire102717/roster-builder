/** Seam 4's helpers: whole routes rendered from a sample snapshot, read as the reader sees them. */

import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { render, within } from '@testing-library/react'
import type { Briefs, ClubProfile, Pool } from '../src/club.ts'
import { createAppRouter } from '../src/router.tsx'
import type { Snapshot } from '../src/snapshot/snapshot.gen.ts'
import { TAB_STOPS } from '../smoke/tab-stops.ts'
import { FAKE_CLUB } from './fake-club.ts'
import { everyoneTargeted } from './fake-pool.ts'

const NO_HITTERS = { hitters: 0, beat_projection: null, mean_difference: null }

/** A sample snapshot's upside flag results, with nobody flagged. */
export const NOBODY_FLAGGED: Pick<Snapshot, 'upside_flag_thresholds' | 'flag_backtest'> = {
  upside_flag_thresholds: { min_pa: 250, xwoba_lead: 0.03, hard_hit_pct: 45, gb_pct: 48 },
  flag_backtest: {
    season: 2026,
    any_flag: NO_HITTERS,
    xwoba_ahead_of_woba: NO_HITTERS,
    hard_contact_on_the_ground: NO_HITTERS,
    unflagged: NO_HITTERS,
  },
}

/** A snapshot with no hitters, league or backtest, for pages that show none of them: the
 * frame every page shares, and the /design style guide. */
export const SNAPSHOT_WITHOUT_DATA: Snapshot = {
  schema_version: 16,
  ...NOBODY_FLAGGED,
  built_at: '2026-12-10T12:00:00Z',
  season: 2026,
  league: [],
  war_inputs: {
    runs_per_nine_innings: 4.544,
    runs_per_win: 9.82,
    full_season_pa: 690.5,
    full_season_outs: 4374,
    fielding_regression_outs: 10935,
    baserunning_regression_pa: 1200,
    pre_abs_framing_factor: 0.73,
    replacement_runs_per_600_pa: 20,
    positional_adjustments: [],
  },
  upgrade_margin: 1,
  hitters: [],
  backtest: null,
}

/** Renders the app at `path`, serving `snapshot` for `club`, with the club's `pool`: unless it's
 * given, one whose targets are every hitter in `snapshot`. It has no `briefs` unless they're given,
 * as a site built without SHOW_BRIEFS has none, and serves the `connector` only if told to. `url` gives the page's URL as it stands,
 * the link a reader would copy, and `back` is the browser's Back button. */
export function renderRoute(
  path: string,
  snapshot: Snapshot,
  club: ClubProfile = FAKE_CLUB,
  pool: Pool = everyoneTargeted(snapshot),
  briefs: Briefs | null = null,
  connector = false,
) {
  const history = createMemoryHistory({ initialEntries: [path] })
  const { unmount } = render(
    <RouterProvider router={createAppRouter({ snapshot, club, pool, briefs, connector, history })} />,
  )
  return { unmount, url: () => history.location.href, back: () => history.back() }
}

/** Moves focus as Tab does: to the next of the controls Tab can reach, in the page's order. */
export function tab() {
  const controls = [...document.querySelectorAll<HTMLElement>(TAB_STOPS)]
  controls[controls.indexOf(document.activeElement as HTMLElement) + 1]?.focus()
}

/** What `control`'s label reads. */
export function labelOf(control: HTMLInputElement) {
  return control.labels?.[0]?.textContent?.trim()
}

/** Each body row of a table, keyed by column header, as the reader sees it. A cell that spans
 * columns is read under each of them, as a heading over a group of rows does. For a table with a
 * two-row header (a group header above leaf column headers), the leaf row names the columns. */
export function rowsOf(table: HTMLElement) {
  const htmlTable = table as HTMLTableElement
  const headRows = htmlTable.tHead ? [...htmlTable.tHead.rows] : []
  const header = headRows[headRows.length - 1] ?? within(table).getAllByRole('row')[0]!
  const columns = within(header).getAllByRole('columnheader').map((cell) => cell.textContent)
  const rows =
    headRows.length > 0
      ? [...htmlTable.tBodies, ...(htmlTable.tFoot ? [htmlTable.tFoot] : [])].flatMap((section) => [...section.rows])
      : within(table).getAllByRole('row').slice(1)
  return rows.map((row) => {
    const cells = [...within(row).queryAllByRole('rowheader'), ...within(row).queryAllByRole('cell')]
    const spanned = cells.flatMap((cell) => Array<string | null>((cell as HTMLTableCellElement).colSpan).fill(cell.textContent))
    return Object.fromEntries(spanned.map((text, i) => [columns[i], text]))
  })
}

/** Each term in a description list, with its definition, as the reader sees them. */
export function termsOf(list: HTMLElement) {
  const terms = within(list).getAllByRole('term')
  return Object.fromEntries(terms.map((term) => [term.textContent, term.nextElementSibling?.textContent]))
}

/** Each row of a table as assistive technology reads it: its cells, without what's hidden
 * from it, separated by commas. */
export function spokenRows(table: HTMLElement) {
  return within(table)
    .getAllByRole('row')
    .map((row) => cellTexts(row, (element) => element.getAttribute('aria-hidden') === 'true'))
}

/** Each row of a table as a sighted reader sees it: its cells, without what's there only for
 * assistive technology, separated by commas. jsdom loads no stylesheet, so the class that
 * hides it is how a test knows. */
export function shownRows(table: HTMLElement) {
  return within(table)
    .getAllByRole('row')
    .map((row) => cellTexts(row, (element) => element.classList.contains('sr-only')))
}

/** The text of each of `row`'s cells, leaving out every element `hidden` picks, separated by
 * commas. */
function cellTexts(row: HTMLElement, hidden: (element: Element) => boolean) {
  const text = (node: Node): string =>
    node instanceof Element
      ? hidden(node)
        ? ''
        : [...node.childNodes].map(text).join('')
      : (node.textContent ?? '')
  return [...row.children].map(text).join(', ')
}

/** A color as getComputedStyle gives it, rgb(r, g, b), as #RRGGBB, or as it is if it isn't one. jsdom works colors
 * out from the token variables the root route writes. */
export function hex(color: string) {
  const channels = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(color)?.slice(1)
  return channels
    ? `#${channels.map((channel) => Number(channel).toString(16).padStart(2, '0')).join('').toUpperCase()}`
    : color
}

/** Every mention of WAR in `text` that doesn't say it's approximate (ADR-0003), with the
 * words around it, so a failure shows where it is. */
export function unqualifiedWar(text: string): string[] {
  return [...text.matchAll(/WAR(?! \(approx\.\))/g)].map(({ index }) => text.slice(Math.max(0, index - 30), index + 30))
}
