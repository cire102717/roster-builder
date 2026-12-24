/** Seam 4: a change a page makes to its own link leaves the page where it is, and a link to
 * another page opens it at the top. Each route is rendered whole from a sample snapshot. */

import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import type { Position } from '../src/positions.ts'
import type { Hitter, Snapshot } from '../src/snapshot/snapshot.gen.ts'
import { renderRoute, SNAPSHOT_WITHOUT_DATA } from './routes.tsx'

/** A hitter as the pipeline writes one, with only their ID, name, position and 2027 Projected
 * WAR (approx.), which ranks the board, picked by hand. The rest is filler, the same for every
 * hitter. */
function hitter(mlbam_id: number, name: string, position: Position, war: number): Hitter {
  return {
    mlbam_id,
    contract: null,
    trade_report: null,
    statcast: null,
    upside_flags: [],
    lahman_id: null,
    name,
    position,
    team: null,
    seasons: [
      { season: 2026, source: 'savant', g: 140, pa: 560, ab: 500, r: 70, h: 135, doubles: 27, triples: 3, hr: 18,
        rbi: 70, sb: 10, cs: 3, bb: 50, so: 120, ibb: 3, hbp: 6, sh: 1, sf: 3, gidp: 10, woba: 0.32 },
    ],
    projection: {
      reliability: 0.8,
      baserunning_runs_per_full_season: 0,
      fielding_runs_per_full_season: 0,
      seasons: [
        { season: 2027, age: 28, pa: 550, ab: 490, r: 66, h: 128, doubles: 25, triples: 2, hr: 17, rbi: 66,
          sb: 9, cs: 3, bb: 48, so: 115, ibb: 3, hbp: 6, sh: 1, sf: 3, gidp: 9.5, woba: 0.318,
          batting_runs: 2, baserunning_runs: 0, fielding_runs: 0, positional_runs: 0, replacement_runs: 16, war },
      ],
    },
  }
}

// Three hitters, ranked as listed.
const SAMPLE: Snapshot = {
  ...SNAPSHOT_WITHOUT_DATA,
  hitters: [hitter(1, 'Ana Ace', 'SS', 5), hitter(2, 'Ben Bat', '1B', 4), hitter(3, 'Cy Mask', 'C', 3)],
}

// The assumptions panel's box for dollars per Projected WAR (approx.).
const PER_WAR = 'Dollars per Projected WAR (approx.), in millions of dollars'

/** A change a page makes to its own link: what the AGM does, on the page at `from`; the link it
 * leaves; and what the page draws once it has followed the link. The router would scroll after
 * drawing it, so a test waits for it before checking that nothing scrolled. */
interface OwnLinkChange {
  what: string
  from: string
  change: () => void
  link: string
  drawn: () => Promise<unknown>
}

const OWN_LINK_CHANGES: OwnLinkChange[] = [
  {
    what: 'pinning a hitter on the board',
    from: '/',
    change: () => fireEvent.click(pinOnBoard('Ben Bat')),
    link: '/?shortlist=2',
    drawn: () => waitFor(() => expect(pinOnBoard('Ben Bat').getAttribute('aria-pressed')).toBe('true')),
  },
  {
    what: 'pinning the hitter on the player card',
    from: '/',
    change: () => fireEvent.click(pinOnCard('Ana Ace')),
    link: '/?shortlist=1',
    drawn: () => waitFor(() => expect(pinOnCard('Ana Ace').getAttribute('aria-pressed')).toBe('true')),
  },
  {
    what: 'sorting the board',
    from: '/',
    change: () => fireEvent.click(within(board()).getByRole('button', { name: 'Hitter' })),
    link: '/?sort=name',
    drawn: () =>
      waitFor(() =>
        expect(within(board()).getByRole('columnheader', { name: 'Hitter' }).getAttribute('aria-sort')).toBe('ascending'),
      ),
  },
  {
    what: 'filtering the board',
    from: '/',
    change: () => fireEvent.click(within(screen.getByRole('group', { name: 'Position' })).getByRole('radio', { name: 'C (1)' })),
    link: '/?position=C',
    drawn: () =>
      waitFor(() => expect(within(board()).getAllByRole('rowheader').map((row) => row.textContent)).toEqual(['Cy Mask'])),
  },
  {
    what: 'changing an assumption on the board',
    from: '/',
    change: () => {
      fireEvent.click(screen.getByText('Assumptions', { selector: 'summary' }))
      fireEvent.change(screen.getByRole('spinbutton', { name: PER_WAR }), { target: { value: '20' } })
    },
    link: '/?perWar=20',
    drawn: () => screen.findByRole('region', { name: 'Changed assumptions' }),
  },
  {
    what: 'choosing a hitter on the comparison',
    from: '/compare?shortlist=1,2',
    change: () => fireEvent.click(within(chooser()).getByRole('checkbox', { name: 'Ana Ace' })),
    link: '/compare?shortlist=1,2&compare=1',
    drawn: () => waitFor(() => expect(screen.getByRole('status').textContent).toBe('Choose one more hitter to compare.')),
  },
  {
    what: 'Reset assumptions on the comparison',
    from: '/compare?shortlist=1,2&perWar=20',
    change: () =>
      fireEvent.click(
        within(screen.getByRole('region', { name: 'Changed assumptions' })).getByRole('button', { name: 'Reset assumptions' }),
      ),
    link: '/compare?shortlist=1,2',
    drawn: () => waitFor(() => expect(screen.queryByRole('region', { name: 'Changed assumptions' })).toBeNull()),
  },
]

test.each(OWN_LINK_CHANGES)('$what leaves the page where it is', async ({ from, change, link, drawn }) => {
  const { url } = await openAt(from)

  change()

  await changedTo(url, link)
  await drawn()
  expect(window.scrollTo).not.toHaveBeenCalled()
})

test('following Compare the shortlist opens the comparison at the top', async () => {
  const { url } = await openAt('/?shortlist=1,2')

  // The Compare the shortlist after the board, further down the page than the first.
  fireEvent.click(screen.getAllByRole('link', { name: 'Compare the shortlist' })[1]!)

  await changedTo(url, '/compare?shortlist=1,2')
  await waitFor(() => expect(window.scrollTo).toHaveBeenCalledWith(expect.objectContaining({ top: 0, left: 0 })))
})

/** The board, the table of hitters. */
function board() {
  return screen.getByRole('table', { name: 'Hitters, 2027 projection' })
}

/** The pin in the board's row for the hitter named `name`. */
function pinOnBoard(name: string) {
  return within(board()).getByRole('button', { name: `Pin ${name}` })
}

/** The player card's pin, with the hitter named `name` on the card. */
function pinOnCard(name: string) {
  return within(screen.getByRole('region', { name: 'Player card' })).getByRole('button', { name: `Pin ${name}` })
}

/** The comparison's choice of hitters from the shortlist. */
function chooser() {
  return screen.getByRole('group', { name: 'Choose two to four hitters from the shortlist' })
}

/** Renders the app at `path` and waits for the page to be drawn, so what's scrolled from then on
 * is what the test does. Returns the page's URL as it stands. */
async function openAt(path: string) {
  const { url } = renderRoute(path, SAMPLE)
  await screen.findByRole('heading', { level: 1 })
  vi.mocked(window.scrollTo).mockClear()
  return { url }
}

/** Waits for the page's URL, `url()`, to become `expected`: the navigation has happened. */
async function changedTo(url: () => string, expected: string) {
  await waitFor(() => expect(url()).toBe(expected))
}
