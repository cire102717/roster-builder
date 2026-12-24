/** Seam 4: the player card's percentiles, in the board route rendered whole from a sample
 * snapshot whose percentiles can be worked out by hand. */

import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { PERCENTILE_SCALE } from '../src/design/tokens.ts'
import type { Position } from '../src/positions.ts'
import type { Hitter, ProjectedSeason, Snapshot } from '../src/snapshot/snapshot.gen.ts'
import { NOBODY_FLAGGED, hex, renderRoute, rowsOf, shownRows, spokenRows, tab, unqualifiedWar } from './routes.tsx'

/** What the hitting percentiles read in a projected line. */
type Hitting = Pick<ProjectedSeason, 'pa' | 'ab' | 'doubles' | 'triples' | 'hr' | 'bb' | 'so' | 'woba'>

/** A hitter as the pipeline writes one, with only what the percentiles read picked by hand:
 * their position, their PA in the latest season (none for no line at all), and the value and
 * hitting in their projection for the season after it. The rest is filler, the same for every
 * hitter, that the percentiles don't read. */
function hitter(
  mlbam_id: number,
  name: string,
  position: Position,
  latestPa: number | null,
  value: { war: number; batting: number; baserunning: number; fielding: number; position: number; replacement: number },
  hitting: Hitting,
  latestSeason = 2026,
): Hitter {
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
        { season: latestSeason + 1, age: 28, ...hitting, r: 66, h: 128, rbi: 66, sb: 9, cs: 3, ibb: 3, hbp: 6,
          sh: 1, sf: 4, gidp: 9.5, batting_runs: value.batting, baserunning_runs: value.baserunning,
          fielding_runs: value.fielding, positional_runs: value.position, replacement_runs: value.replacement,
          war: value.war },
      ],
    },
  }
}

/** The sample's hitters, in a snapshot of `latestSeason`. Three are regulars, one of them a
 * DH, so fielders' peers are two. Ben has exactly the 250 PA a regular needs, and Eli is one
 * short. Fay has no line in the latest season. Neither Eli nor Fay is anyone's peer.
 *
 * Their hitting, worked out by hand:
 *
 * | Hitter | wOBA | K%: SO ÷ PA      | BB%: BB ÷ PA   | ISO: (2B + 2 × 3B + 3 × HR) ÷ AB |
 * | ------ | ---- | ---------------- | -------------- | -------------------------------- |
 * | Ana    | .350 | 90 ÷ 600, 15.0   | 60 ÷ 600, 10.0 | (30 + 6 + 72) ÷ 525, .206        |
 * | Ben    | .328 | 86.8 ÷ 400, 21.7 | 50 ÷ 400, 12.5 | (24 + 2 + 51) ÷ 360, .214        |
 * | Dee    | .340 | 165 ÷ 580, 28.4  | 70 ÷ 580, 12.1 | (20 + 0 + 105) ÷ 500, .250       |
 * | Eli    | .300 | 60 ÷ 300, 20.0   | 21 ÷ 300, 7.0  | (12 + 2 + 18) ÷ 270, .119        |
 * | Fay    | .345 | 37.5 ÷ 250, 15.0 | 30 ÷ 250, 12.0 | (10 + 8 + 9) ÷ 225, .120         |
 *
 * Ranked by counts instead of rates, the order would differ: Ben has the fewest strikeouts and
 * walks, and Ana more extra bases than Ben. */
function hittersIn(latestSeason: number): Hitter[] {
  return [
    hitter(1, 'Ana Ace', 'SS', 600,
      { war: 5, batting: 20, baserunning: -1, fielding: 6, position: 6.4, replacement: 18 },
      { pa: 600, ab: 525, doubles: 30, triples: 3, hr: 24, bb: 60, so: 90, woba: 0.35 }, latestSeason),
    hitter(2, 'Ben Bat', '1B', 250,
      { war: 2, batting: 15, baserunning: 2, fielding: -2, position: -10.6, replacement: 16.9 },
      { pa: 400, ab: 360, doubles: 24, triples: 1, hr: 17, bb: 50, so: 86.8, woba: 0.328 }, latestSeason),
    hitter(3, 'Dee Hammer', 'DH', 500,
      { war: 2, batting: 12, baserunning: 0, fielding: 0, position: -12.8, replacement: 15 },
      { pa: 580, ab: 500, doubles: 20, triples: 0, hr: 35, bb: 70, so: 165, woba: 0.34 }, latestSeason),
    hitter(4, 'Eli Bench', 'LF', 249,
      { war: 0.5, batting: 1, baserunning: 1, fielding: 1, position: -2.4, replacement: 8 },
      { pa: 300, ab: 270, doubles: 12, triples: 1, hr: 6, bb: 21, so: 60, woba: 0.3 }, latestSeason),
    hitter(5, 'Fay Rookie', 'CF', null,
      { war: 0.9, batting: -2, baserunning: 3, fielding: 7, position: 1, replacement: 7 },
      { pa: 250, ab: 225, doubles: 10, triples: 4, hr: 3, bb: 30, so: 37.5, woba: 0.345 }, latestSeason),
  ]
}

/** A snapshot of `latestSeason` with the sample's five hitters. */
function sample(latestSeason = 2026): Snapshot {
  return {
    schema_version: 16,
    ...NOBODY_FLAGGED,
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
      pre_abs_framing_factor: 0.73,
      replacement_runs_per_600_pa: 20,
      positional_adjustments: [],
    },
    upgrade_margin: 1,
    hitters: hittersIn(latestSeason),
    backtest: null,
  }
}

const SAMPLE = sample()

const PERCENTILES_2026 = 'Percentiles among regulars (250+ PA in 2026)'

// Ana's projection, ranked among the three regulars: Ana, Ben and Dee. Ana is counted as a tie
// with Ana's own value. The best Projected WAR (approx.), batting and wOBA, and the lowest K%,
// are (2 + ½) ÷ 3, 83.3, so the 83rd percentile. The worst baserunning, BB% and ISO are ½ ÷ 3,
// 16.7, so the 17th. Fielding is ranked against Ben's alone: (1 + ½) ÷ 2, the 75th. Position and
// Replacement aren't ranked.
// Counting Eli would make the best (3 + ½) ÷ 4, the 88th; leaving Ben out, (1 + ½) ÷ 2, the 75th.
const ANA_SPOKEN = [
  'Value',
  'Batting, 20.0, 83rd percentile',
  'Baserunning, -1.0, 17th percentile',
  'Fielding, 6.0, 75th percentile',
  'Position, 6.4',
  'Replacement, 18.0',
  'Hitting',
  'wOBA, .350, 83rd percentile',
  'K%, 15.0%, 83rd percentile',
  'BB%, 10.0%, 17th percentile',
  'ISO, .206, 17th percentile',
]

test("the player card ranks the value in a regular's projection among the regulars, with Projected WAR (approx.) in the lead", async () => {
  await openBoard(SAMPLE)

  // Ana is the top-ranked hitter: Projected WAR (approx.) and its percentile appear in the lead's
  // 2027 block, not duplicated in the Profile percentile table.
  expect(playerCard().textContent).toContain('Projected WAR (approx.):5.0 · 83rd percentile among regulars')
  expect(spokenRows(percentileTable())).toEqual(ANA_SPOKEN)
})

test('the card shows each percentile as a number, beside its value', async () => {
  await openBoard(SAMPLE)

  expect(shownRows(percentileTable())).toEqual([
    'Value',
    'Batting, 20.0, 83',
    'Baserunning, -1.0, 17',
    'Fielding, 6.0, 75',
    'Position, 6.4',
    'Replacement, 18.0',
    'Hitting',
    'wOBA, .350, 83',
    'K%, 15.0%, 83',
    'BB%, 10.0%, 17',
    'ISO, .206, 17',
  ])
})

test('every ranked row has a large bar filled to its percentile, and the plain rows have none', async () => {
  const board = await openBoard(SAMPLE)

  expect(filledTo(percentileTable())).toEqual([
    'Value',
    'Batting, filled to 83%',
    'Baserunning, filled to 17%',
    'Fielding, filled to 75%',
    'Position',
    'Replacement',
    'Hitting',
    'wOBA, filled to 83%',
    'K%, filled to 83%',
    'BB%, filled to 17%',
    'ISO, filled to 17%',
  ])
  // The player card reuses the board's PercentileBar at its large size (w-37, 148px track)
  // rather than the compact 40px board track (w-10), keeping its colors in print.
  const battingRow = within(percentileTable())
    .getAllByRole('row')
    .find((row) => row.firstElementChild!.textContent === 'Batting')!
  const battingBar = barIn(battingRow)!
  expect(battingBar.track.className).toContain('w-37')
  expect(battingBar.track.className).toContain('bg-muted')
  expect(battingBar.track.className).toContain('print:[print-color-adjust:exact]')

  // A DH's fielding has no percentile, so no bar.
  choose(board, 'Dee Hammer')
  expect(filledTo(percentileTable()).slice(1, 4)).toEqual([
    'Batting, filled to 17%',
    'Baserunning, filled to 50%',
    'Fielding',
  ])
})

test('each bar is drawn in the step of the scale its percentile falls in, from blue through grey to vermillion', async () => {
  const board = await openBoard(SAMPLE)

  // Nine steps in equal bands of 0 to 100, each about 11 wide: 0 to 11 is the first, 45 to 55
  // the fifth, in the middle, and 89 to 100 the ninth. 33 is the top of the third step, 67 the
  // bottom of the seventh.
  choose(board, 'Fay Rookie')
  expect(drawnIn(percentileTable())).toEqual([
    'Value',
    'Batting, step 1',
    'Baserunning, step 9',
    'Fielding, step 9',
    'Position',
    'Replacement',
    'Hitting',
    'wOBA, step 7',
    'K%, step 8',
    'BB%, step 3',
    'ISO, step 1',
  ])
  // The bottom step is data-1's blue, and the top data-2's vermillion: Fay's Batting is at the
  // 0th percentile, and Fay's baserunning the 100th.
  expect(colorOf('Batting')).toBe('#0072B2')
  expect(colorOf('Baserunning')).toBe('#D55E00')

  choose(board, 'Dee Hammer')
  expect(drawnIn(percentileTable())).toEqual([
    'Value',
    'Batting, step 2',
    'Baserunning, step 5',
    'Fielding',
    'Position',
    'Replacement',
    'Hitting',
    'wOBA, step 5',
    'K%, step 2',
    'BB%, step 5',
    'ISO, step 8',
  ])
  // The middle step is a grey: Dee's baserunning is at the 50th.
  expect(colorOf('Baserunning')).toBe('#71717A')
})

test('hitters with the same value get the same percentile, each tie counting half', async () => {
  const board = await openBoard(SAMPLE)

  // Ben and Dee are both projected for 2.0, below Ana's 5.0: (0 + ½ + ½) ÷ 3 is 33.3.
  choose(board, 'Ben Bat')
  expect(playerCard().textContent).toContain('Projected WAR (approx.):2.0 · 33rd percentile among regulars')
  choose(board, 'Dee Hammer')
  expect(playerCard().textContent).toContain('Projected WAR (approx.):2.0 · 33rd percentile among regulars')
})

test('rates that look the same on the card rank the same', async () => {
  // Ben's K%, BB% and ISO, 60.08 ÷ 400, 40.08 ÷ 400 and (24 + 2 + 3 × 16.03) ÷ 360, are a touch
  // above Ana's, but the card shows them alike: 15.0%, 10.0% and .206. Each pair ties, below or
  // above Dee's: (1 + ½ + ½) ÷ 3 and (½ + ½) ÷ 3. Ranked unrounded, Ana's K% would be the 83rd
  // and Ben's the 50th.
  const board = await openBoard({
    ...SAMPLE,
    hitters: SAMPLE.hitters.map((hitter) =>
      hitter.name === 'Ben Bat'
        ? {
            ...hitter,
            projection: {
              ...hitter.projection,
              seasons: hitter.projection.seasons.map((line) => ({ ...line, so: 60.08, bb: 40.08, hr: 16.03 })),
            },
          }
        : hitter,
    ),
  })

  for (const name of ['Ana Ace', 'Ben Bat']) {
    choose(board, name)
    expect(['K%', 'BB%', 'ISO'].map(spokenRow)).toEqual([
      'K%, 15.0%, 67th percentile',
      'BB%, 10.0%, 33rd percentile',
      'ISO, .206, 33rd percentile',
    ])
  }
})

test('the lowest strikeout rate ranks highest, so a higher percentile is always better', async () => {
  const board = await openBoard(SAMPLE)

  // Ana's K% is the regulars' lowest, and Dee's the highest. Ben strikes out fewer times than
  // Ana, but in fewer PA.
  expect(spokenRow('K%')).toBe('K%, 15.0%, 83rd percentile')
  choose(board, 'Dee Hammer')
  expect(spokenRow('K%')).toBe('K%, 28.4%, 17th percentile')
})

test("a DH's fielding isn't ranked", async () => {
  const board = await openBoard(SAMPLE)

  choose(board, 'Dee Hammer')

  expect(spokenRows(percentileTable())).toEqual([
    'Value',
    // Dee's 12.0 is above none of the others' batting: ½ ÷ 3. Dee's 0.0 baserunning is above Ana's.
    'Batting, 12.0, 17th percentile',
    'Baserunning, 0.0, 50th percentile',
    "Fielding, —, Doesn't field",
    'Position, -12.8',
    'Replacement, 15.0',
    // A DH's hitting is ranked like anyone's: Dee's .340 wOBA is above Ben's .328.
    'Hitting',
    'wOBA, .340, 50th percentile',
    'K%, 28.4%, 17th percentile',
    'BB%, 12.1%, 50th percentile',
    'ISO, .250, 83rd percentile',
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
    'Batting, 1.0, 0th percentile',
    'Baserunning, 1.0, 67th percentile',
    'Fielding, 1.0, 50th percentile',
    'Position, -2.4',
    'Replacement, 8.0',
    'Hitting',
    'wOBA, .300, 0th percentile',
    // A 20.0% K% is lower than Ben's and Dee's.
    'K%, 20.0%, 67th percentile',
    'BB%, 7.0%, 0th percentile',
    'ISO, .119, 0th percentile',
  ])
  expect(playerCard().textContent).toContain(NOT_A_REGULAR_2026)
})

test("a hitter with no line in the latest season isn't a regular", async () => {
  const board = await openBoard(SAMPLE)

  choose(board, 'Fay Rookie')

  // Above every regular's baserunning and every fielder's fielding.
  expect(spokenRows(percentileTable())).toEqual([
    'Value',
    'Batting, -2.0, 0th percentile',
    'Baserunning, 3.0, 100th percentile',
    'Fielding, 7.0, 100th percentile',
    'Position, 1.0',
    'Replacement, 7.0',
    // Fay's .345 wOBA is above Dee's and Ben's, Fay's 15.0% K% ties Ana's, the lowest, and
    // Fay's 12.0% BB% is above Ana's.
    'Hitting',
    'wOBA, .345, 67th percentile',
    'K%, 15.0%, 83rd percentile',
    'BB%, 12.0%, 33rd percentile',
    'ISO, .120, 0th percentile',
  ])
  expect(playerCard().textContent).toContain(NOT_A_REGULAR_2026)
})

test('with no peers to rank against, a value is shown but not ranked', async () => {
  // Dee is the only regular, and a DH, so Eli's fielding has no fielders to rank against.
  const [, , dee, eli] = SAMPLE.hitters
  const board = await openBoard({ ...SAMPLE, hitters: [dee!, eli!] })

  choose(board, 'Eli Bench')

  expect(playerCard().textContent).toContain('Projected WAR (approx.):0.5 · 0th percentile among regulars')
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

// A hitter with no 2027 projection, for testing the board's "—" cells and sort placement.
const UNPROJECTED: Hitter = {
  ...SAMPLE.hitters[0]!,
  mlbam_id: 99,
  name: 'Ura Unprojected',
  position: 'RF',
  seasons: [],
  projection: {
    reliability: 0.2,
    baserunning_runs_per_full_season: 0,
    fielding_runs_per_full_season: 0,
    seasons: [],
  },
}

const SAMPLE_WITH_UNPROJECTED: Snapshot = {
  ...SAMPLE,
  hitters: [...SAMPLE.hitters, UNPROJECTED],
}

// Hand-worked-out board percentile columns for SAMPLE_WITH_UNPROJECTED (same peers as SAMPLE:
// regulars Ana, Ben and Dee; fielders Ana and Ben; Ura has no 2027 projection):
// - Ana Ace:    WAR 83 (step 8), Batting 83 (step 8), Baserunning 17 (step 2), Fielding 75 (step 7)
// - Ben Bat:    WAR 33 (step 3), Batting 50 (step 5), Baserunning 83 (step 8), Fielding 25 (step 3)
// - Dee Hammer: WAR 33 (step 3), Batting 17 (step 2), Baserunning 50 (step 5), Fielding Doesn't field
// - Fay Rookie: WAR 0  (step 1), Batting 0  (step 1), Baserunning 100 (step 9), Fielding 100 (step 9)
// - Eli Bench:  WAR 0  (step 1), Batting 0  (step 1), Baserunning 67 (step 7), Fielding 50 (step 5)
// - Ura Unproj: — / None across all four
const PCT_COLS = ['Projected WAR (approx.)', 'Batting', 'Baserunning', 'Fielding'] as const

test('the board shows a four-column percentile group with bar length, scale step, and numbers as heard and seen, in both views', async () => {
  const board = await openBoard(SAMPLE_WITH_UNPROJECTED)

  // Group header names the ranking basis and projected season, with approximate WAR (ADR-0003).
  const groupHeader = within(board).getByRole('columnheader', {
    name: 'Percentile among regulars, 2027 projection',
  })
  expect((groupHeader as HTMLTableCellElement).colSpan).toBe(4)
  expect(groupHeader.getAttribute('scope')).toBe('colgroup')
  expect(unqualifiedWar(document.body.textContent ?? '')).toEqual([])

  // Sighted and screen-reader cell values match for every hitter (bar is aria-hidden, number is
  // the cell's text; DH shows "Doesn't field"; hitter with no projection shows "—" / "None").
  const boardPercentiles = (table: HTMLElement) =>
    rowsOf(table).map((row) => [row.Hitter, ...PCT_COLS.map((col) => row[col])])
  expect(boardPercentiles(board)).toEqual([
    ['Ana Ace', '83', '83', '17', '75'],
    ['Ben Bat', '33', '50', '83', '25'],
    ['Dee Hammer', '33', '17', '50', "Doesn't field"],
    ['Fay Rookie', '0', '0', '100', '100'],
    ['Eli Bench', '0', '0', '67', '50'],
    ['Ura Unprojected', '—None', '—None', '—None', '—None'],
  ])

  // Check as heard (spokenRows) and as seen (shownRows) for Ana, Dee (DH) and Ura (no projection).
  // In SAMPLE every hitter has contract: null, so "No contract on file" is one colSpan=2 cell at
  // index 5, putting the four percentile cells at indices 6..9.
  const bodyRows = [...(board as HTMLTableElement).tBodies[0]!.rows]
  const pctSlice = (rowText: string) => rowText.split(', ').slice(6, 10)
  const spokenBody = spokenRows(board).slice(2)
  const shownBody = shownRows(board).slice(2)
  // Ana Ace (row 0): bar is hidden from AT, so spoken and shown both give the plain numbers.
  expect(pctSlice(spokenBody[0]!)).toEqual(['83', '83', '17', '75'])
  expect(pctSlice(shownBody[0]!)).toEqual(['83', '83', '17', '75'])
  // Dee Hammer (row 2): DH fielding says "Doesn't field".
  expect(pctSlice(spokenBody[2]!)).toEqual(['33', '17', '50', "Doesn't field"])
  expect(pctSlice(shownBody[2]!)).toEqual(['33', '17', '50', "Doesn't field"])
  // Ura Unprojected (row 5): sighted sees "—", screen reader hears "None".
  expect(pctSlice(shownBody[5]!)).toEqual(['—', '—', '—', '—'])
  expect(pctSlice(spokenBody[5]!)).toEqual(['None', 'None', 'None', 'None'])

  // Check each cell's bar length and scale step on the board.
  const barSummary = (row: HTMLTableRowElement) =>
    [...row.cells].slice(6, 10).map((cell) => {
      const bar = cell.querySelector<HTMLElement>('[aria-hidden="true"]')
      const fill = bar?.querySelector<HTMLElement>('[style*="width"]')
      if (!fill) return 'no bar'
      const color = hex(getComputedStyle(fill).backgroundColor)
      const step = PERCENTILE_SCALE.findIndex(({ value }) => value === color) + 1
      return `${fill.style.width} step ${step}`
    })
  expect(barSummary(bodyRows[0]!)).toEqual(['83% step 8', '83% step 8', '17% step 2', '75% step 7'])
  expect(barSummary(bodyRows[2]!)).toEqual(['33% step 3', '17% step 2', '50% step 5', 'no bar'])
  expect(barSummary(bodyRows[3]!)).toEqual(['0% step 1', '0% step 1', '100% step 9', '100% step 9'])
  expect(barSummary(bodyRows[5]!)).toEqual(['no bar', 'no bar', 'no bar', 'no bar'])

  // Highlighted row (Ana, currently on the player card) uses the white background track so every
  // step meets 3:1 against what it sits on; non-highlighted rows use the muted track.
  const anaTrack = bodyRows[0]!.cells[6]!.querySelector<HTMLElement>('[aria-hidden="true"]')!
  const benTrack = bodyRows[1]!.cells[6]!.querySelector<HTMLElement>('[aria-hidden="true"]')!
  expect(anaTrack.className).toContain('bg-background')
  expect(benTrack.className).toContain('bg-muted')

  // Switching to the 2026 season view keeps the same four 2027-projection percentile columns.
  fireEvent.click(screen.getByRole('radio', { name: '2026 season' }))
  const season = screen.getByRole('table', { name: 'Hitters, 2026 season' })
  expect(
    within(season).getByRole('columnheader', { name: 'Percentile among regulars, 2027 projection' }),
  ).toBeTruthy()
  expect(boardPercentiles(season)).toEqual([
    ['Ana Ace', '83', '83', '17', '75'],
    ['Ben Bat', '33', '50', '83', '25'],
    ['Dee Hammer', '33', '17', '50', "Doesn't field"],
    ['Fay Rookie', '0', '0', '100', '100'],
    ['Eli Bench', '0', '0', '67', '50'],
    ['Ura Unprojected', '—None', '—None', '—None', '—None'],
  ])
  expect(unqualifiedWar(document.body.textContent ?? '')).toEqual([])
})

test("each hitter's four percentile cells on the board match the player card's", async () => {
  const board = await openBoard(SAMPLE)
  const boardRows = Object.fromEntries(
    rowsOf(board).map((row) => [row.Hitter, PCT_COLS.map((col) => row[col])]),
  )

  for (const hitter of SAMPLE.hitters) {
    choose(board, hitter.name)
    // Projected WAR (approx.)'s percentile is shown in the lead's 2027 block; Batting,
    // Baserunning and Fielding are indices 1..3 of shownRows(percentileTable()).
    const warMatch = playerCard().textContent?.match(/Projected WAR \(approx\.\):[\d.-]+ · (\d+)(?:st|nd|rd|th) percentile among regulars/)
    const cardShown = [
      warMatch?.[1],
      ...shownRows(percentileTable())
        .slice(1, 4)
        .map((row) => row.split(', ')[2]),
    ]
    expect(boardRows[hitter.name]).toEqual(cardShown)
  }
})

test('an unranked percentile cell on the board uses the player card wording with no bar', async () => {
  // Dee is the only regular, and a DH, so Eli's fielding has no fielders to rank against.
  const [, , dee, eli] = SAMPLE.hitters
  const board = await openBoard({ ...SAMPLE, hitters: [dee!, eli!] })
  const rows = Object.fromEntries(rowsOf(board).map((row) => [row.Hitter, row]))

  expect(rows['Eli Bench']?.Fielding).toBe('Not ranked')
  expect(rows['Dee Hammer']?.Fielding).toBe("Doesn't field")
  const eliRow = [...(board as HTMLTableElement).tBodies[0]!.rows].find((r) => r.textContent?.includes('Eli Bench'))!
  expect(eliRow.cells[9]!.querySelector('[aria-hidden="true"]')).toBeNull()
})

test('each percentile column sorts highest first then lowest, reproduces from its link, and unknown sorts fall back with a notice', async () => {
  const cases: Array<[string, string, string[]]> = [
    // In SAMPLE_WITH_UNPROJECTED:
    // WAR: Ana (83), Ben (33, WAR 2.0), Dee (33, WAR 2.0), Fay (0, WAR 0.9), Eli (0, WAR 0.5), Ura (none)
    ['percentile-war', 'Projected WAR (approx.)', ['Ana Ace', 'Ben Bat', 'Dee Hammer', 'Fay Rookie', 'Eli Bench', 'Ura Unprojected']],
    // Batting: Ana (83), Ben (50), Dee (17), Fay (0, WAR 0.9), Eli (0, WAR 0.5), Ura (none)
    ['percentile-batting', 'Batting', ['Ana Ace', 'Ben Bat', 'Dee Hammer', 'Fay Rookie', 'Eli Bench', 'Ura Unprojected']],
    // Baserunning: Fay (100), Ben (83), Eli (67), Dee (50), Ana (17), Ura (none)
    ['percentile-baserunning', 'Baserunning', ['Fay Rookie', 'Ben Bat', 'Eli Bench', 'Dee Hammer', 'Ana Ace', 'Ura Unprojected']],
    // Fielding: Fay (100), Ana (75), Eli (50), Ben (25), then unmeasured Dee (DH, WAR 2.0) and Ura (none)
    ['percentile-fielding', 'Fielding', ['Fay Rookie', 'Ana Ace', 'Eli Bench', 'Ben Bat', 'Dee Hammer', 'Ura Unprojected']],
  ]

  for (const [param, label, expectedDesc] of cases) {
    const { url } = renderRoute('/', SAMPLE_WITH_UNPROJECTED)
    const board = await screen.findByRole('table', { name: 'Hitters, 2027 projection' })
    const header = within(board).getByRole('columnheader', { name: label })
    fireEvent.click(within(header).getByRole('button'))

    expect(rowsOf(board).map((row) => row.Hitter)).toEqual(expectedDesc)
    expect(header.getAttribute('aria-sort')).toBe('descending')
    expect(url()).toBe(`/?sort=${param}`)
    cleanup()

    // Reopening the link reproduces the sorted board with no notice.
    renderRoute(`/?sort=${param}`, SAMPLE_WITH_UNPROJECTED)
    const reopened = await screen.findByRole('table', { name: 'Hitters, 2027 projection' })
    expect(rowsOf(reopened).map((row) => row.Hitter)).toEqual(expectedDesc)
    expect(screen.queryByRole('alert')).toBeNull()
    cleanup()
  }

  // Unknown sort value falls back to default (WAR) with the board's notice.
  renderRoute('/?sort=percentile-unknown', SAMPLE_WITH_UNPROJECTED)
  const fallback = await screen.findByRole('table', { name: 'Hitters, 2027 projection' })
  expect(screen.getByRole('alert').textContent).toContain('sort=percentile-unknown')
  expect(within(fallback).getByRole('columnheader', { name: '2027 Projected WAR (approx.)' }).getAttribute('aria-sort')).toBe(
    'descending',
  )
})

test('Tab reaches the four new percentile sort buttons in header order, and the board keeps its single hitter Tab stop', async () => {
  const board = await openBoard(SAMPLE)
  const breakEvenButton = within(within(board).getByRole('columnheader', { name: /^Break-even salary/ })).getByRole('button')
  breakEvenButton.focus()

  const visited: Array<string | undefined> = []
  for (let i = 0; i < 6; i++) {
    tab()
    visited.push(document.activeElement?.textContent?.trim())
  }
  expect(visited).toEqual(['Projected WAR (approx.)', 'Batting', 'Baserunning', 'Fielding', 'Age', 'Reliability'])

  // Only the hitter on the player card is a Tab stop among the board's hitters.
  const tabbableHitters = within(board)
    .getAllByRole('rowheader')
    .map((header) => within(header).getByRole('button'))
    .filter((button) => button.tabIndex >= 0)
    .map((button) => button.textContent)
  expect(tabbableHitters).toEqual(['Ana Ace'])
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

/** Each row of a percentile table by its label, with how far its bar is filled if it has one. */
function filledTo(table: HTMLElement) {
  return barRows(table, (bar) => `filled to ${bar.fill.style.width}`)
}

/** Each row of a percentile table by its label, with the step of the percentile scale its bar
 * is drawn in if it has one. */
function drawnIn(table: HTMLElement) {
  return barRows(table, (bar) => {
    const color = colorOfBar(bar)
    const step = PERCENTILE_SCALE.findIndex(({ value }) => value === color)
    return step === -1 ? color : `step ${step + 1}`
  })
}

/** The color the bar in the percentile table's row for `label` is filled with. */
function colorOf(label: string) {
  const row = within(percentileTable())
    .getAllByRole('row')
    .find((row) => row.firstElementChild!.textContent === label)!
  return colorOfBar(barIn(row)!)
}

/** The fill color a sighted reader sees `bar` in, as #RRGGBB. */
function colorOfBar({ fill }: Bar) {
  return hex(getComputedStyle(fill).backgroundColor)
}

/** Each row of a percentile table by its label, with what `describe` says of its bar if it has
 * one. */
function barRows(table: HTMLElement, describe: (bar: Bar) => string) {
  return within(table)
    .getAllByRole('row')
    .map((row) => {
      const label = row.firstElementChild!.textContent
      const bar = barIn(row)
      return bar ? `${label}, ${describe(bar)}` : label
    })
}

/** A large percentile bar's track and its fill, whose length is the percentile. */
interface Bar {
  track: HTMLElement
  fill: HTMLElement
}

/** The percentile bar a sighted reader sees in `row`, if it has one. The bar is hidden from
 * assistive technology and has no role, so it's found as the hidden track holding a fill. */
function barIn(row: HTMLElement): Bar | undefined {
  const fill = row.querySelector<HTMLElement>('[aria-hidden="true"] [style*="width"]')
  if (!fill) return undefined
  return { track: fill.parentElement!, fill }
}

/** The percentile table's row for `label`, as assistive technology reads it. */
function spokenRow(label: string) {
  return spokenRows(percentileTable()).find((row) => row.startsWith(`${label}, `))
}
