/** Seam 4: the player card's percentiles, in the board route rendered whole from a sample
 * snapshot whose percentiles can be worked out by hand. */

import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { PERCENTILE_SCALE } from '../src/design/tokens.ts'
import type { Position } from '../src/positions.ts'
import type { Hitter, ProjectedSeason, Snapshot } from '../src/snapshot/snapshot.gen.ts'
import { renderRoute, shownRows, spokenRows } from './routes.tsx'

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
    lahman_id: null,
    name,
    position,
    team: null,
    target: false,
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
    schema_version: 12,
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
    positional_needs: [],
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
  'Projected WAR (approx.), 5.0, 83rd percentile',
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
    'Hitting',
    'wOBA, .350, 83',
    'K%, 15.0%, 83',
    'BB%, 10.0%, 17',
    'ISO, .206, 17',
  ])
})

test('every ranked row has a bar filled to its percentile, and the plain rows have none', async () => {
  const board = await openBoard(SAMPLE)

  expect(filledTo(percentileTable())).toEqual([
    'Value',
    'Projected WAR (approx.), filled to 83%',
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

  // A DH's fielding has no percentile, so no bar.
  choose(board, 'Dee Hammer')
  expect(filledTo(percentileTable()).slice(1, 5)).toEqual([
    'Projected WAR (approx.), filled to 33%',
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
    'Projected WAR (approx.), step 1',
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
  // The bottom step is data-1's blue, and the top data-2's vermillion: Fay's Projected WAR
  // (approx.) is at the 0th percentile, and Fay's baserunning the 100th.
  expect(colorsOf('Projected WAR (approx.)')).toEqual({ fill: '#0072B2', ring: '#0072B2' })
  expect(colorsOf('Baserunning')).toEqual({ fill: '#D55E00', ring: '#D55E00' })

  choose(board, 'Dee Hammer')
  expect(drawnIn(percentileTable())).toEqual([
    'Value',
    'Projected WAR (approx.), step 3',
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
  expect(colorsOf('Baserunning')).toEqual({ fill: '#71717A', ring: '#71717A' })
})

test('hitters with the same value get the same percentile, each tie counting half', async () => {
  const board = await openBoard(SAMPLE)

  // Ben and Dee are both projected for 2.0, below Ana's 5.0: (0 + ½ + ½) ÷ 3 is 33.3.
  choose(board, 'Ben Bat')
  expect(spokenRow('Projected WAR (approx.)')).toBe('Projected WAR (approx.), 2.0, 33rd percentile')
  choose(board, 'Dee Hammer')
  expect(spokenRow('Projected WAR (approx.)')).toBe('Projected WAR (approx.), 2.0, 33rd percentile')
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
    'Projected WAR (approx.), 2.0, 33rd percentile',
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
    'Projected WAR (approx.), 0.5, 0th percentile',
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
    'Projected WAR (approx.), 0.9, 0th percentile',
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

/** Each row of a percentile table by its label, with how far its bar is filled if it has one. */
function filledTo(table: HTMLElement) {
  return barRows(table, (bar) => `filled to ${bar.fill.style.width}`)
}

/** Each row of a percentile table by its label, with the step of the percentile scale its bar
 * is drawn in if it has one: the step that both its fill and its marker's ring are painted in. */
function drawnIn(table: HTMLElement) {
  return barRows(table, (bar) => {
    const [fill, ring] = Object.values(colorsOfBar(bar)).map((color) => {
      const step = PERCENTILE_SCALE.findIndex(({ value }) => value === color)
      return step === -1 ? color : `step ${step + 1}`
    })
    return fill === ring ? fill! : `fill in ${fill}, ring in ${ring}`
  })
}

/** The colors the bar in the percentile table's row for `label` is painted with. */
function colorsOf(label: string) {
  const row = within(percentileTable())
    .getAllByRole('row')
    .find((row) => row.firstElementChild!.textContent === label)!
  return colorsOfBar(barIn(row)!)
}

/** The colors a sighted reader sees `bar` in, as #RRGGBB: its fill's, and its marker's ring's. */
function colorsOfBar({ fill, marker }: Bar) {
  return { fill: hex(getComputedStyle(fill).backgroundColor), ring: hex(getComputedStyle(marker).borderTopColor) }
}

/** A computed color, rgb(r, g, b), as #RRGGBB, or as it is if it isn't one. */
function hex(color: string) {
  const channels = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(color)?.slice(1)
  return channels
    ? `#${channels.map((channel) => Number(channel).toString(16).padStart(2, '0')).join('').toUpperCase()}`
    : color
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

/** A percentile bar's fill, whose length is the percentile, and the marker at its end, which
 * holds the number. */
interface Bar {
  fill: HTMLElement
  marker: HTMLElement
}

/** The percentile bar a sighted reader sees in `row`, if it has one. The bar is hidden from
 * assistive technology and has no role, so it's found as what's hidden in the row. */
function barIn(row: HTMLElement): Bar | undefined {
  const bar = row.querySelector<HTMLElement>('[aria-hidden="true"]')
  if (!bar) return undefined
  const fill = bar.querySelector<HTMLElement>('[style*="width"]')!
  const marker = within(bar).getByText(/^\d+$/)
  return { fill, marker }
}

/** The percentile table's row for `label`, as assistive technology reads it. */
function spokenRow(label: string) {
  return spokenRows(percentileTable()).find((row) => row.startsWith(`${label}, `))
}
