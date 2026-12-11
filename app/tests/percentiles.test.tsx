/** Seam 4: the player card's percentiles, in the board route rendered whole from a sample
 * snapshot whose percentiles can be worked out by hand. */

import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import type { Position } from '../src/positions.ts'
import type { Hitter, Snapshot } from '../src/snapshot/snapshot.gen.ts'
import { renderRoute, shownRows, spokenRows } from './routes.tsx'

/** A hitter as the pipeline writes one, with only what the percentiles read picked by hand:
 * their position, their PA in the latest season (none for no line at all), and the value in
 * their projection for the season after it. The rest is a plausible line for a full season. */
function hitter(
  mlbam_id: number,
  name: string,
  position: Position,
  latestPa: number | null,
  value: { war: number; batting: number; baserunning: number; fielding: number; position: number; replacement: number },
  latestSeason = 2026,
): Hitter {
  return {
    mlbam_id,
    lahman_id: null,
    name,
    position,
    seasons:
      latestPa === null
        ? []
        : [
            { season: latestSeason, source: 'savant', g: 140, pa: latestPa, ab: 520, r: 70, h: 135, doubles: 27,
              triples: 3, hr: 18, rbi: 70, sb: 10, cs: 3, bb: 50, so: 120, ibb: 3, hbp: 6, sh: 1, sf: 4,
              gidp: 10, woba: 0.32 },
          ],
    projection: {
      reliability: 0.8,
      baserunning_runs_per_full_season: value.baserunning,
      fielding_runs_per_full_season: value.fielding,
      seasons: [
        { season: latestSeason + 1, age: 28, pa: 560, ab: 495, r: 66, h: 128, doubles: 26, triples: 2.5, hr: 17,
          rbi: 66, sb: 9, cs: 3, bb: 48, so: 115, ibb: 3, hbp: 6, sh: 1, sf: 4, gidp: 9.5, woba: 0.318,
          batting_runs: value.batting, baserunning_runs: value.baserunning, fielding_runs: value.fielding,
          positional_runs: value.position, replacement_runs: value.replacement, war: value.war },
      ],
    },
  }
}

/** The sample's hitters, in a snapshot of `latestSeason`. Three are regulars, one of them a
 * DH, so fielders' peers are two. Ben has exactly the 250 PA a regular needs, and Eli is one
 * short. Fay has no line in the latest season. Neither Eli nor Fay is anyone's peer. */
function hittersIn(latestSeason: number): Hitter[] {
  return [
    hitter(1, 'Ana Ace', 'SS', 600,
      { war: 5, batting: 20, baserunning: -1, fielding: 6, position: 6.4, replacement: 18 }, latestSeason),
    hitter(2, 'Ben Bat', '1B', 250,
      { war: 2, batting: 15, baserunning: 2, fielding: -2, position: -10.6, replacement: 16.9 }, latestSeason),
    hitter(3, 'Dee Hammer', 'DH', 500,
      { war: 2, batting: 12, baserunning: 0, fielding: 0, position: -12.8, replacement: 15 }, latestSeason),
    hitter(4, 'Eli Bench', 'LF', 249,
      { war: 0.5, batting: 1, baserunning: 1, fielding: 1, position: -2.4, replacement: 8 }, latestSeason),
    hitter(5, 'Fay Rookie', 'CF', null,
      { war: 0.9, batting: -2, baserunning: 3, fielding: 7, position: 1, replacement: 7 }, latestSeason),
  ]
}

/** A snapshot of `latestSeason` with the sample's five hitters. */
function sample(latestSeason = 2026): Snapshot {
  return {
    schema_version: 9,
    built_at: '2026-12-11T12:00:00Z',
    season: latestSeason,
    league: [],
    war_inputs: {
      runs_per_nine_innings: 4.544,
      runs_per_win: 9.82,
      full_season_pa: 690.5,
      full_season_outs: 4374,
      fielding_regression_outs: 10935,
      baserunning_regression_pa: 1200,
      replacement_runs_per_600_pa: 20,
      positional_adjustments: [],
    },
    hitters: hittersIn(latestSeason),
    backtest: null,
  }
}

const SAMPLE = sample()

const PERCENTILES_2026 = 'Percentiles among regulars (250+ PA in 2026)'

// Ana's projection, ranked among the three regulars: Ana, Ben and Dee. Ana is counted as a tie
// with Ana's own value. The best Projected WAR (approx.) and batting are (2 + ½) ÷ 3, 83.3, so
// the 83rd percentile. The worst baserunning is ½ ÷ 3, 16.7, so the 17th. Fielding is ranked
// against Ben's alone: (1 + ½) ÷ 2, the 75th. Position and Replacement aren't ranked.
// Counting Eli would make the best (3 + ½) ÷ 4, the 88th; leaving Ben out, (1 + ½) ÷ 2, the 75th.
const ANA_SPOKEN = [
  'Value',
  'Projected WAR (approx.), 5.0, 83rd percentile',
  'Batting, 20.0, 83rd percentile',
  'Baserunning, -1.0, 17th percentile',
  'Fielding, 6.0, 75th percentile',
  'Position, 6.4',
  'Replacement, 18.0',
]

test("the player card ranks the value in a regular's projection among the regulars", async () => {
  await openBoard(SAMPLE)

  // Ana is the top-ranked hitter.
  expect(spokenRows(percentileTable())).toEqual(ANA_SPOKEN)
})

test('the card shows each percentile as a number, beside its value', async () => {
  await openBoard(SAMPLE)

  expect(shownRows(percentileTable())).toEqual([
    'Value',
    'Projected WAR (approx.), 5.0, 83',
    'Batting, 20.0, 83',
    'Baserunning, -1.0, 17',
    'Fielding, 6.0, 75',
    'Position, 6.4',
    'Replacement, 18.0',
  ])
})

test('hitters with the same value get the same percentile, each tie counting half', async () => {
  const board = await openBoard(SAMPLE)

  // Ben and Dee are both projected for 2.0, below Ana's 5.0: (0 + ½ + ½) ÷ 3 is 33.3.
  choose(board, 'Ben Bat')
  expect(spokenRow('Projected WAR (approx.)')).toBe('Projected WAR (approx.), 2.0, 33rd percentile')
  choose(board, 'Dee Hammer')
  expect(spokenRow('Projected WAR (approx.)')).toBe('Projected WAR (approx.), 2.0, 33rd percentile')
})

test("a DH's fielding isn't ranked", async () => {
  const board = await openBoard(SAMPLE)

  choose(board, 'Dee Hammer')

  expect(spokenRows(percentileTable())).toEqual([
    'Value',
    // Dee's 12.0 is above none of the others' batting: ½ ÷ 3. Dee's 0.0 baserunning is above Ana's.
    'Projected WAR (approx.), 2.0, 33rd percentile',
    'Batting, 12.0, 17th percentile',
    'Baserunning, 0.0, 50th percentile',
    "Fielding, —, Doesn't field",
    'Position, -12.8',
    'Replacement, 15.0',
  ])
})

test("DHs aren't counted among fielders' peers", async () => {
  // Ana's 6.0 fielding against Ben's -2.0 alone is the 75th percentile. Were Dee a third
  // baseman, with the same 0.0, Ana's would be (2 + ½) ÷ 3, the 83rd.
  await openBoard(SAMPLE)
  expect(spokenRow('Fielding')).toBe('Fielding, 6.0, 75th percentile')
  cleanup()

  await openBoard({
    ...SAMPLE,
    hitters: SAMPLE.hitters.map((hitter) => (hitter.name === 'Dee Hammer' ? { ...hitter, position: '3B' } : hitter)),
  })

  expect(spokenRow('Fielding')).toBe('Fielding, 6.0, 83rd percentile')
})

test('a hitter with fewer than 250 PA is placed among the regulars, with a note saying so', async () => {
  const board = await openBoard(SAMPLE)

  choose(board, 'Eli Bench')

  // Against Ana, Ben and Dee, without Eli among them: Eli's 1.0 baserunning is above two of the
  // three, and 1.0 fielding above one of the two fielders.
  expect(spokenRows(percentileTable())).toEqual([
    'Value',
    'Projected WAR (approx.), 0.5, 0th percentile',
    'Batting, 1.0, 0th percentile',
    'Baserunning, 1.0, 67th percentile',
    'Fielding, 1.0, 50th percentile',
    'Position, -2.4',
    'Replacement, 8.0',
  ])
  expect(playerCard().textContent).toContain(NOT_A_REGULAR_2026)
})

test("a hitter with no line in the latest season isn't a regular", async () => {
  const board = await openBoard(SAMPLE)

  choose(board, 'Fay Rookie')

  // Above every regular's baserunning and every fielder's fielding.
  expect(spokenRows(percentileTable())).toEqual([
    'Value',
    'Projected WAR (approx.), 0.9, 0th percentile',
    'Batting, -2.0, 0th percentile',
    'Baserunning, 3.0, 100th percentile',
    'Fielding, 7.0, 100th percentile',
    'Position, 1.0',
    'Replacement, 7.0',
  ])
  expect(playerCard().textContent).toContain(NOT_A_REGULAR_2026)
})

test('with no peers to rank against, a value is shown but not ranked', async () => {
  // Dee is the only regular, and a DH, so Eli's fielding has no fielders to rank against.
  const [, , dee, eli] = SAMPLE.hitters
  const board = await openBoard({ ...SAMPLE, hitters: [dee!, eli!] })

  choose(board, 'Eli Bench')

  expect(spokenRow('Projected WAR (approx.)')).toBe('Projected WAR (approx.), 0.5, 0th percentile')
  expect(spokenRow('Fielding')).toBe('Fielding, 1.0, Not ranked')
})

test("a regular's card has no note", async () => {
  const board = await openBoard(SAMPLE)

  // Ben has exactly 250 PA.
  choose(board, 'Ben Bat')

  expect(playerCard().textContent).not.toContain('Not a regular')
})

test("the caption and the regulars follow the snapshot's season", async () => {
  // A year on, regulars are hitters with 250 PA in 2027, ranked by their 2028 projections.
  await openBoard(sample(2027))

  expect(spokenRows(percentileTable('Percentiles among regulars (250+ PA in 2027)'))).toEqual(ANA_SPOKEN)
})

test("percentiles don't change with the board's sort, filters or search, or in a copied link", async () => {
  const board = await openBoard(SAMPLE)

  // Z to A puts Fay on the card, so choose Ana again.
  fireEvent.click(within(board).getByRole('button', { name: 'Hitter' }))
  fireEvent.click(within(board).getByRole('button', { name: 'Hitter' }))
  choose(board, 'Ana Ace')
  expect(spokenRows(percentileTable())).toEqual(ANA_SPOKEN)

  // Each leaves Ana alone on the board.
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Minimum 2026 PA' }), { target: { value: '600' } })
  expect(spokenRows(percentileTable())).toEqual(ANA_SPOKEN)
  fireEvent.click(within(screen.getByRole('group', { name: 'Position' })).getByRole('radio', { name: /^SS \(/ }))
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search by name' }), { target: { value: 'ana' } })
  expect(spokenRows(percentileTable())).toEqual(ANA_SPOKEN)
  cleanup()

  await openBoard(SAMPLE, '/?q=ana&position=SS&minPa=600&sort=name&order=desc')
  expect(spokenRows(percentileTable())).toEqual(ANA_SPOKEN)
})

const NOT_A_REGULAR_2026 = "Not a regular: fewer than 250 PA in 2026. This projection is placed among the regulars' projections."

/** Renders the app at `path`, a link to the board, and returns the board. */
async function openBoard(snapshot: Snapshot, path = '/') {
  renderRoute(path, snapshot)
  return screen.findByRole('table', { name: `Hitters, ${snapshot.season + 1} projection` })
}

/** Puts the hitter named `name` on the player card. */
function choose(board: HTMLElement, name: string) {
  fireEvent.click(within(board).getByRole('button', { name }))
}

/** The player card. */
function playerCard() {
  return screen.getByRole('region', { name: 'Player card' })
}

/** The player card's percentile table, by its caption. */
function percentileTable(caption = PERCENTILES_2026) {
  return within(playerCard()).getByRole('table', { name: caption })
}

/** The percentile table's row for `label`, as assistive technology reads it. */
function spokenRow(label: string) {
  return spokenRows(percentileTable()).find((row) => row.startsWith(`${label}, `))
}
