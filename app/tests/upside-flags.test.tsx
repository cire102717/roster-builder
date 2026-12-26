/** Seam 4: the upside flags and Statcast facts (#195), in each route that shows them, rendered whole from a
 * sample snapshot: the board, the player card, the comparison and the methodology page. */

import { fireEvent, screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import type { Pool } from '../src/club.ts'
import type { Position } from '../src/positions.ts'
import type { Hitter, Snapshot, StatcastSeason, UpsideFlag } from '../src/snapshot/snapshot.gen.ts'
import { projectedThrough2032 } from './projections.ts'
import { renderRoute, rowsOf, SNAPSHOT_WITHOUT_DATA, termsOf } from './routes.tsx'

const STATCAST: StatcastSeason = {
  season: 2026, savant_woba: 0.285, savant_xwoba: 0.316, expected_avg: 0.25, expected_slg: 0.439,
  exit_velocity: 89.2, launch_angle: 15.2, sweet_spot_pct: 35.3, barrel_pct: 10.7, hard_hit_pct: 47,
  gb_pct: 50.5, fb_pct: 30.1, pull_pct: 40.2, k_pct: 19, bb_pct: 4, whiff_pct: 25, chase_pct: 44.6,
  bat_speed: 71.6, squared_up_pct: 24.6,
}
const AHEAD: UpsideFlag = {
  rule: 'xwoba_ahead_of_woba',
  triggers: [{ metric: 'xwoba_lead', value: 0.031, threshold: 0.03 }],
}
const GROUND: UpsideFlag = {
  rule: 'hard_contact_on_the_ground',
  triggers: [
    { metric: 'hard_hit_pct', value: 47, threshold: 45 },
    { metric: 'gb_pct', value: 50.5, threshold: 48 },
  ],
}

function hitter(
  mlbam_id: number,
  name: string,
  position: Position,
  war: number,
  { pa = 600, statcast = STATCAST, flags = [] }: { pa?: number; statcast?: StatcastSeason | null; flags?: UpsideFlag[] },
): Hitter {
  const counts = {
    g: 140, pa, ab: 500, r: 70, h: 135, doubles: 27, triples: 3, hr: 20, rbi: 70, sb: 10, cs: 3, bb: 50, so: 120,
    ibb: 3, hbp: 6, sh: 1, sf: 3, gidp: 10, woba: 0.33,
  }
  return projectedThrough2032({
    mlbam_id, name, position, statcast, upside_flags: flags, lahman_id: null, team: null, contract: null,
    trade_report: null,
    seasons: [{ season: 2026, source: 'savant', ...counts }],
    projection: {
      reliability: 0.8, baserunning_runs_per_full_season: 0, fielding_runs_per_full_season: 0,
      seasons: [{
        season: 2027, age: 28, ...counts, batting_runs: 0, baserunning_runs: 0, fielding_runs: 0,
        positional_runs: 0, replacement_runs: 16, war,
      }],
    },
  })
}

const ANN = hitter(1, 'Ann Ahead', '3B', 4, { flags: [AHEAD] })
const BEN = hitter(2, 'Ben Both', 'SS', 3, { flags: [AHEAD, GROUND] })
const CAL = hitter(3, 'Cal Plain', '3B', 2, { statcast: { ...STATCAST, bat_speed: null, squared_up_pct: null } })
const DEE = hitter(4, 'Dee Bench', 'C', 1, { pa: 100 })
const EVE = hitter(5, 'Eve Unmeasured', 'C', 0.5, { statcast: null })
const SAMPLE: Snapshot = {
  ...SNAPSHOT_WITHOUT_DATA,
  hitters: [ANN, BEN, CAL, DEE, EVE],
  // Unlike the real ones, so a number typed into the page would show.
  upside_flag_thresholds: { min_pa: 260, xwoba_lead: 0.041, hard_hit_pct: 46.5, gb_pct: 52 },
  flag_backtest: {
    season: 2026,
    any_flag: { hitters: 12, beat_projection: 0.583, mean_difference: 0.0069 },
    xwoba_ahead_of_woba: { hitters: 11, beat_projection: 0.636, mean_difference: 0.0137 },
    hard_contact_on_the_ground: { hitters: 0, beat_projection: null, mean_difference: null },
    unflagged: { hitters: 90, beat_projection: 0.445, mean_difference: -0.0038 },
  },
}
// Ben is a target at a position that isn't a need, as a flagged regular can be (ADR-0009).
const POOL: Pool = {
  positional_needs: [{ position: '3B', club_best: 0.5, regulars_median: 2 }],
  targets: [1, 2, 3],
}

const AHEAD_TEXT = 'xwOBA ahead of wOBA: xwOBA .031 above wOBA (threshold .030), in 2026.'
const GROUND_TEXT =
  'Hard contact on the ground: hard-hit rate 47.0% (threshold 45%) and ground-ball rate 50.5% (threshold 48%), in 2026.'

test('the board badges each flagged hitter by name, in words a screen reader reads, and no one else', async () => {
  renderRoute('/', SAMPLE, undefined, POOL)
  const board = await screen.findByRole('table', { name: /^Hitters, / })
  const names = within(board).getAllByRole('rowheader')

  expect(names.map((name) => name.textContent)).toEqual([
    'Ann Ahead Upside flag',
    'Ben Both Upside flags',
    'Cal Plain',
  ])
  // Sighted readers see the badge alone, which a printout outlines.
  const badge = names[0]!.querySelector<HTMLElement>('[data-slot="badge"]')!
  expect(badge.textContent).toBe('Upside flag')
  expect(badge.className).toContain('print:border-current')
  expect(badge.querySelector('.sr-only')?.textContent).toBe(' flag')
  // The hitter's button is still named for them alone.
  expect(within(names[0]!).getByRole('button', { name: 'Ann Ahead' })).toBeTruthy()
})

test('Flagged lists only flagged hitters, the link keeps it, the status line and printout name it, and Clear filters turns it off', async () => {
  const { url } = renderRoute('/', SAMPLE, undefined, POOL)
  const box = await screen.findByRole<HTMLInputElement>('checkbox', { name: 'Flagged' })
  expect(box.checked).toBe(false)

  fireEvent.click(box)
  expect(url()).toBe('/?flagged=1')
  expect(listed()).toEqual([1, 2])
  expect(screen.getByRole('status').textContent).toContain('Showing 2 of 3 targets, filtered to: upside flag, sorted')
  expect(screen.getByText(/^Listing /).textContent).toBe('Listing the pool, filtered to: upside flag.')
  // The other filters count only the hitters it leaves.
  expect(screen.getByRole('radio', { name: 'SS (1)' })).toBeTruthy()
  expect(screen.getByRole('radio', { name: '3B (1)' })).toBeTruthy()

  fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
  expect(url()).toBe('/')
  expect(box.checked).toBe(false)
})

test.each([
  ['/?flagged=1', true, [1, 2]],
  ['/?flagged=true', true, [1, 2]],
  ['/?flagged=1&need=true', true, [1]],
  ['/?flagged=0', false, [1, 2, 3]],
])('a link to %s opens with Flagged as it says', async (path, checked, hitters) => {
  renderRoute(path, SAMPLE, undefined, POOL)
  expect((await screen.findByRole<HTMLInputElement>('checkbox', { name: 'Flagged' })).checked).toBe(checked)
  expect(listed()).toEqual(hitters)
  // A value it can't use is named, as any filter's is.
  expect(screen.queryByText(/flagged=0/) !== null).toBe(!checked)
})

test('At a need narrows the targets, who can be at a position that is not one', async () => {
  const { url } = renderRoute('/', SAMPLE, undefined, POOL)
  fireEvent.click(await screen.findByRole('radio', { name: 'At a need (2)' }))
  expect(url()).toBe('/?need=true')
  expect(listed()).toEqual([1, 3])
})

test("a flagged hitter's player card lists each flag with the facts that set it off", async () => {
  renderRoute('/', SAMPLE, undefined, POOL)
  fireEvent.click(await screen.findByRole('button', { name: 'Ben Both' }))
  const card = screen.getByRole('region', { name: 'Player card' })
  const flags = within(card).getByRole('region', { name: 'Upside flags' })
  expect(within(flags).getAllByRole('listitem').map((item) => item.textContent)).toEqual([AHEAD_TEXT, GROUND_TEXT])
  // Above the value and 2027 lines, so a laptop shows why they're flagged without scrolling.
  expect(flags.compareDocumentPosition(within(card).getByText('Reliability:')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(within(card).getAllByRole('heading', { level: 3 }).slice(0, 3).map((each) => each.textContent)).toEqual([
    'Upside flags', 'Profile', 'Contact & swing (Statcast)',
  ])
})

test("a regular's card shows their Statcast facts, and one Savant left blank as not measured rather than zero", async () => {
  renderRoute('/', SAMPLE, undefined, POOL)
  fireEvent.click(await screen.findByRole('button', { name: 'Cal Plain' }))
  expect(screen.queryByRole('region', { name: 'Upside flags' })).toBeNull()
  const facts = screen.getByRole('region', { name: 'Contact & swing (Statcast)' })
  expect(termsOf(facts)).toEqual({
    xwOBA: '.316',
    "Savant's wOBA": '.285',
    'Exit velocity': '89.2 mph',
    'Hard-hit rate': '47.0%',
    'Barrel rate': '10.7%',
    'Ground-ball rate': '50.5%',
    'Bat speed': 'Not measured',
    'Squared-up rate': 'Not measured',
    'Whiff rate': '25.0%',
    'Chase rate': '44.6%',
  })
  expect(facts.textContent).toContain('2026')
})

test.each(['Dee Bench', 'Eve Unmeasured'])(
  "the card of %s, who isn't a regular or has no Statcast season, has no Statcast section",
  async (name) => {
    renderRoute('/?all=true', SAMPLE, undefined, POOL)
    fireEvent.click(await screen.findByRole('button', { name }))
    expect(screen.queryByRole('region', { name: 'Contact & swing (Statcast)' })).toBeNull()
  },
)

test('the comparison has an Upside flags row with the facts, and None for a hitter without one', async () => {
  renderRoute('/compare?shortlist=1,2,3&compare=1,2,3', SAMPLE, undefined, POOL)
  const table = await screen.findByRole('table', { name: '2027 projection' })
  const row = within(table).getByRole('rowheader', { name: 'Upside flags' }).closest('tr')!
  expect(within(row).getAllByRole('cell').map((cell) => cell.textContent)).toEqual([
    `Upside flag${AHEAD_TEXT}`,
    `Upside flags${AHEAD_TEXT}${GROUND_TEXT}`,
    'None',
  ])
})

test("the methodology page defines the flags with the snapshot's thresholds and shows its flag backtest", async () => {
  renderRoute('/methodology', SAMPLE, undefined, POOL)
  const section = await screen.findByRole('region', { name: 'Upside flags' })
  const terms = termsOf(section)
  expect(terms['xwOBA ahead of wOBA']).toContain('at least .041')
  expect(terms['Hard contact on the ground']).toContain('at least 46.5%')
  expect(terms['Hard contact on the ground']).toContain('at least 52%')
  expect(section.textContent).toContain('at least 260 PA in 2026')
  expect(section.textContent).toContain('2 of the 4 regulars')
  expect(rowsOf(within(section).getByRole('table', { name: 'Flag backtest: flagged on 2025, scored on 2026' }))).toEqual([
    { Regulars: 'Any flag', Hitters: '12', 'Beat their projection': '58.3%', 'Mean difference in wOBA': '+.0069' },
    { Regulars: 'xwOBA ahead of wOBA', Hitters: '11', 'Beat their projection': '63.6%', 'Mean difference in wOBA': '+.0137' },
    { Regulars: 'Hard contact on the ground', Hitters: '0', 'Beat their projection': 'No hitters', 'Mean difference in wOBA': 'No hitters' },
    { Regulars: 'No flag', Hitters: '90', 'Beat their projection': '44.5%', 'Mean difference in wOBA': '−.0038' },
  ])
})

/** The hitters the board lists, by ID, in order. */
function listed() {
  const rows = rowsOf(screen.getByRole('table', { name: /^Hitters, / }))
  return rows.map((row) => SAMPLE.hitters.find(({ name }) => row.Hitter!.startsWith(name))!.mlbam_id)
}
