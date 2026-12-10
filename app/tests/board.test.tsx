/** Seam 4: the board route, rendered whole from a sample snapshot. */

import { fireEvent, screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import type { Snapshot } from '../src/snapshot/snapshot.gen.ts'
import { cellsOf, renderRoute, rowsOf, unqualifiedWar } from './routes.tsx'

// Three hitters as the pipeline writes them, with real lines: 2025 from Lahman, 2026
// from Savant, and Marcel's 2027 projection, each with its wOBA and Projected WAR
// (approx.), and a full season of their baserunning and fielding. The projections'
// later seasons are left out, and so are the league context and the backtest, which
// the board doesn't show. They're listed by MLBAM ID, as the pipeline lists them.
// Durán debuted in 2026, so Lahman doesn't have him yet.
const SAMPLE: Snapshot = {
  schema_version: 8,
  built_at: '2026-12-09T17:30:05Z',
  season: 2026,
  league: [],
  war_inputs: {
    runs_per_nine_innings: 4.544,
    runs_per_win: 9.82,
    full_season_pa: 690.5,
    full_season_outs: 4374,
    fielding_regression_outs: 10935,
    baserunning_regression_pa: 1200,
    replacement_runs_per_600_pa: 20,
    positional_adjustments: [
      { position: 'C', runs: 12.5 }, { position: '1B', runs: -12.5 }, { position: '2B', runs: 2.5 },
      { position: '3B', runs: 2.5 }, { position: 'SS', runs: 7.5 }, { position: 'LF', runs: -7.5 },
      { position: 'CF', runs: 2.5 }, { position: 'RF', runs: -7.5 }, { position: 'DH', runs: -17.5 },
    ],
  },
  hitters: [
    {
      mlbam_id: 660710,
      lahman_id: null,
      name: 'Rodolfo Durán',
      position: 'C',
      seasons: [
        { season: 2026, g: 38, pa: 91, ab: 82, r: 8, h: 12, doubles: 4, triples: 0, hr: 3,
          rbi: 8, sb: 0, cs: 0, bb: 7, so: 24, ibb: 0, hbp: 1, sh: 1, sf: 0, gidp: 3, woba: 0.236 },
      ],
      projection: {
        reliability: 0.27,
        baserunning_runs_per_full_season: 1.8,
        fielding_runs_per_full_season: -2.4,
        seasons: [
          { season: 2027, age: 29, pa: 245.5, ab: 220, r: 27.02, h: 47.51, doubles: 10.23,
            triples: 0.65, hr: 7.63, rbi: 26.09, sb: 3.19, cs: 0.95, bb: 21.02, so: 57.21,
            ibb: 0.53, hbp: 2.79, sh: 1.4, sf: 1.26, gidp: 5.27, woba: 0.293, batting_runs: -4.7,
            baserunning_runs: 0.6, fielding_runs: -0.9, positional_runs: 4.4, replacement_runs: 8.2,
            war: 0.8 },
        ],
      },
    },
    {
      mlbam_id: 677800,
      lahman_id: 'abreuwi02',
      name: 'Wilyer Abreu',
      position: 'RF',
      seasons: [
        { season: 2025, g: 115, pa: 417, ab: 373, r: 53, h: 92, doubles: 17, triples: 0, hr: 22,
          rbi: 69, sb: 6, cs: 3, bb: 40, so: 101, ibb: 5, hbp: 0, sh: 1, sf: 3, gidp: 8, woba: 0.333 },
        { season: 2026, g: 157, pa: 679, ab: 597, r: 81, h: 148, doubles: 38, triples: 4, hr: 24,
          rbi: 76, sb: 8, cs: 4, bb: 71, so: 141, ibb: 3, hbp: 3, sh: 1, sf: 7, gidp: 9, woba: 0.335 },
      ],
      projection: {
        reliability: 0.84,
        baserunning_runs_per_full_season: -0.6,
        fielding_runs_per_full_season: 7.5,
        seasons: [
          { season: 2027, age: 28, pa: 581.2, ab: 513, r: 72.16, h: 128.01, doubles: 30.69,
            triples: 2.35, hr: 22.22, rbi: 74.42, sb: 8.18, cs: 3.61, bb: 58.58, so: 132.34,
            ibb: 2.98, hbp: 2.97, sh: 1.12, sf: 5.43, gidp: 8.96, woba: 0.336, batting_runs: 9.6,
            baserunning_runs: -0.5, fielding_runs: 6.3, positional_runs: -6.3, replacement_runs: 19.4,
            war: 2.9 },
        ],
      },
    },
    {
      mlbam_id: 682928,
      lahman_id: 'abramcj01',
      name: 'CJ Abrams',
      position: 'SS',
      seasons: [
        { season: 2025, g: 144, pa: 635, ab: 580, r: 92, h: 149, doubles: 35, triples: 5, hr: 19,
          rbi: 60, sb: 31, cs: 3, bb: 37, so: 125, ibb: 1, hbp: 14, sh: 1, sf: 3, gidp: 5, woba: 0.323 },
        { season: 2026, g: 152, pa: 654, ab: 579, r: 93, h: 151, doubles: 30, triples: 4, hr: 33,
          rbi: 106, sb: 34, cs: 6, bb: 57, so: 158, ibb: 4, hbp: 12, sh: 0, sf: 6, gidp: 9, woba: 0.357 },
      ],
      projection: {
        reliability: 0.86,
        baserunning_runs_per_full_season: 4.6,
        fielding_runs_per_full_season: -11.1,
        seasons: [
          { season: 2027, age: 27, pa: 590.5, ab: 527, r: 82.41, h: 135.59, doubles: 28.28,
            triples: 4.26, hr: 22.82, rbi: 74.79, sb: 26.61, cs: 5.59, bb: 46.15, so: 127.7,
            ibb: 2.49, hbp: 12.49, sh: 0.85, sf: 4.24, gidp: 6.42, woba: 0.34, batting_runs: 11.7,
            baserunning_runs: 3.9, fielding_runs: -9.5, positional_runs: 6.4, replacement_runs: 19.7,
            war: 3.3 },
        ],
      },
    },
  ],
  backtest: null,
}

// The same three hitters' 2027 projections as the board shows them: counts as whole
// numbers, and wOBA to three decimals without the leading zero, as baseball writes it.
// A half goes to the even number, as in Tango's published projections, so Abrams's
// 590.5 PA shows as 590. Position is each hitter's in 2026.
const WAR_2027 = '2027 Projected WAR (approx.)'
// The card's by-season table heads its column without a year.
const WAR_BY_SEASON = 'Projected WAR (approx.)'
const DURAN_2027 = { Hitter: 'Rodolfo Durán', Position: 'C', [WAR_2027]: '0.8', Age: '29',
  Reliability: '0.27 Low', PA: '246', AB: '220', R: '27', H: '48', '2B': '10', '3B': '1', HR: '8',
  RBI: '26', SB: '3', CS: '1', BB: '21', SO: '57', wOBA: '.293' }
const ABREU_2027 = { Hitter: 'Wilyer Abreu', Position: 'RF', [WAR_2027]: '2.9', Age: '28',
  Reliability: '0.84', PA: '581', AB: '513', R: '72', H: '128', '2B': '31', '3B': '2', HR: '22',
  RBI: '74', SB: '8', CS: '4', BB: '59', SO: '132', wOBA: '.336' }
const ABRAMS_2027 = { Hitter: 'CJ Abrams', Position: 'SS', [WAR_2027]: '3.3', Age: '27',
  Reliability: '0.86', PA: '590', AB: '527', R: '82', H: '136', '2B': '28', '3B': '4', HR: '23',
  RBI: '75', SB: '27', CS: '6', BB: '46', SO: '128', wOBA: '.340' }

test('the board ranks hitters by 2027 Projected WAR (approx.), highest first, with their projected lines', async () => {
  const board = await openBoard(SAMPLE)

  expect(rowsOf(board)).toEqual([ABRAMS_2027, ABREU_2027, DURAN_2027])
  expect(within(board).getByRole('columnheader', { name: WAR_2027 }).getAttribute('aria-sort')).toBe('descending')
})

test('Projected WAR (approx.) can be negative', async () => {
  const [, abreu] = SAMPLE.hitters
  const [projected] = abreu!.projection.seasons
  const board = await openBoard({
    ...SAMPLE,
    hitters: [{ ...abreu!, projection: { ...abreu!.projection, seasons: [{ ...projected!, war: -0.4 }] } }],
  })

  expect(rowsOf(board).map((row) => row[WAR_2027])).toEqual(['-0.4'])
})

// Their 2026 lines, as the board shows them, beside the 2027 Projected WAR (approx.) they're
// ranked by.
const DURAN_2026 = { Hitter: 'Rodolfo Durán', Position: 'C', [WAR_2027]: '0.8', G: '38', PA: '91', AB: '82', R: '8',
  H: '12', '2B': '4', '3B': '0', HR: '3', RBI: '8', SB: '0', CS: '0', BB: '7', SO: '24', wOBA: '.236' }
const ABREU_2026 = { Hitter: 'Wilyer Abreu', Position: 'RF', [WAR_2027]: '2.9', G: '157', PA: '679', AB: '597', R: '81',
  H: '148', '2B': '38', '3B': '4', HR: '24', RBI: '76', SB: '8', CS: '4', BB: '71', SO: '141',
  wOBA: '.335' }
const ABRAMS_2026 = { Hitter: 'CJ Abrams', Position: 'SS', [WAR_2027]: '3.3', G: '152', PA: '654', AB: '579', R: '93',
  H: '151', '2B': '30', '3B': '4', HR: '33', RBI: '106', SB: '34', CS: '6', BB: '57', SO: '158',
  wOBA: '.357' }

test("the board can show each hitter's 2026 line instead, still ranked by 2027 Projected WAR (approx.)", async () => {
  await openBoard(SAMPLE)

  fireEvent.click(screen.getByRole('radio', { name: '2026 season' }))

  const board = screen.getByRole('table', { name: 'Hitters, 2026 season' })
  expect(rowsOf(board)).toEqual([ABRAMS_2026, ABREU_2026, DURAN_2026])
  expect(within(board).getByRole('columnheader', { name: WAR_2027 }).getAttribute('aria-sort')).toBe('descending')
})

test('every mention of WAR on the board says it is approximate', async () => {
  // ADR-0003: nobody should mistake it for FanGraphs' or Baseball-Reference's WAR.
  await openBoard(SAMPLE)
  const projection = document.body.textContent ?? ''
  fireEvent.click(screen.getByRole('radio', { name: '2026 season' }))
  const season = document.body.textContent ?? ''

  expect(projection).toContain('Projected WAR (approx.)')
  expect(unqualifiedWar(projection)).toEqual([])
  expect(unqualifiedWar(season)).toEqual([])
})

test('the 2026 lines sort too', async () => {
  await openBoard(SAMPLE)
  fireEvent.click(screen.getByRole('radio', { name: '2026 season' }))
  const board = screen.getByRole('table', { name: 'Hitters, 2026 season' })

  fireEvent.click(within(within(board).getByRole('columnheader', { name: 'G' })).getByRole('button'))

  expect(rowsOf(board).map((row) => row.Hitter)).toEqual(['Wilyer Abreu', 'CJ Abrams', 'Rodolfo Durán'])

  fireEvent.click(within(within(board).getByRole('columnheader', { name: WAR_2027 })).getByRole('button'))

  expect(rowsOf(board).map((row) => row.Hitter)).toEqual(['CJ Abrams', 'Wilyer Abreu', 'Rodolfo Durán'])
})

test('switching seasons keeps the order, even by a column the other season lacks', async () => {
  const board = await openBoard(SAMPLE)
  // Oldest first: Durán is 29 in 2027, Abreu 28, Abrams 27.
  fireEvent.click(within(within(board).getByRole('columnheader', { name: 'Age' })).getByRole('button'))

  fireEvent.click(screen.getByRole('radio', { name: '2026 season' }))

  // No column on screen is the one it's sorted by, so the board says what it is.
  const season = screen.getByRole('table', { name: 'Hitters, 2026 season' })
  expect(rowsOf(season).map((row) => row.Hitter)).toEqual(['Rodolfo Durán', 'Wilyer Abreu', 'CJ Abrams'])
  expect(sortedColumns(season)).toEqual([])
  expect(screen.getByRole('status').textContent).toBe('Sorted by Age in the 2027 projection, highest first.')
})

test("switching seasons doesn't re-sort by the other season's line of the same stat", async () => {
  const board = await openBoard(SAMPLE)
  // Abrams is projected for the most PA in 2027, but Abreu had the most in 2026.
  fireEvent.click(within(within(board).getByRole('columnheader', { name: 'PA' })).getByRole('button'))

  fireEvent.click(screen.getByRole('radio', { name: '2026 season' }))

  const season = screen.getByRole('table', { name: 'Hitters, 2026 season' })
  expect(rowsOf(season).map((row) => row.Hitter)).toEqual(['CJ Abrams', 'Wilyer Abreu', 'Rodolfo Durán'])
  expect(sortedColumns(season)).toEqual([])
  expect(screen.getByRole('status').textContent).toBe('Sorted by PA in the 2027 projection, highest first.')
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

test('the board sorts by name, A to Z, then Z to A', async () => {
  const board = await openBoard(SAMPLE)
  const hitter = within(board).getByRole('columnheader', { name: 'Hitter' })

  fireEvent.click(within(hitter).getByRole('button'))

  // As the names are written, first name first.
  expect(rowsOf(board).map((row) => row.Hitter)).toEqual(['CJ Abrams', 'Rodolfo Durán', 'Wilyer Abreu'])
  expect(hitter.getAttribute('aria-sort')).toBe('ascending')
  expect(screen.getByRole('status').textContent).toBe('Sorted by name, A to Z.')

  fireEvent.click(within(hitter).getByRole('button'))

  expect(rowsOf(board).map((row) => row.Hitter)).toEqual(['Wilyer Abreu', 'Rodolfo Durán', 'CJ Abrams'])
  expect(screen.getByRole('status').textContent).toBe('Sorted by name, Z to A.')
})

test('the board sorts by position in scorebook order, best Projected WAR (approx.) first at each', async () => {
  // A second shortstop, listed ahead of Abrams but projected for less.
  const [duran, abreu, abrams] = SAMPLE.hitters
  const shortstop = { ...duran!, mlbam_id: 1, name: 'Second Shortstop', position: 'SS' as const }
  const board = await openBoard({ ...SAMPLE, hitters: [shortstop, duran!, abreu!, abrams!] })
  const position = within(board).getByRole('columnheader', { name: 'Position' })

  fireEvent.click(within(position).getByRole('button'))

  // Catcher, shortstop and right field are 2, 6 and 9 in the scorebook.
  expect(rowsOf(board).map((row) => row.Hitter))
    .toEqual(['Rodolfo Durán', 'CJ Abrams', 'Second Shortstop', 'Wilyer Abreu'])
  expect(screen.getByRole('status').textContent).toBe('Sorted by position, C to DH.')

  fireEvent.click(within(position).getByRole('button'))

  expect(rowsOf(board).map((row) => row.Hitter))
    .toEqual(['Wilyer Abreu', 'CJ Abrams', 'Second Shortstop', 'Rodolfo Durán'])
  expect(screen.getByRole('status').textContent).toBe('Sorted by position, DH to C.')
})

test('the board sorts by projected wOBA, highest first', async () => {
  const board = await openBoard(SAMPLE)

  fireEvent.click(within(within(board).getByRole('columnheader', { name: 'wOBA' })).getByRole('button'))

  expect(rowsOf(board).map((row) => [row.Hitter, row.wOBA])).toEqual([
    ['CJ Abrams', '.340'],
    ['Wilyer Abreu', '.336'],
    ['Rodolfo Durán', '.293'],
  ])
})

test('the player card shows the top-ranked hitter, with their Projected WAR (approx.) and the runs behind it', async () => {
  await openBoard(SAMPLE)

  const card = screen.getByRole('region', { name: 'Player card' })
  expect(within(card).getByRole('heading', { level: 2 }).textContent).toBe('CJ Abrams')
  expect(card.textContent).toContain('SS · age 27 in 2027 · reliability 0.86')
  expect(card.textContent).toContain('3.3 2027 Projected WAR (approx.)')
  // The pipeline's runs for Abrams: 32.2 in all, which at 9.82 runs per win is 3.3 wins.
  expect(cellsOf(within(card).getByRole('table', { name: 'Runs behind it' }))).toEqual([
    ['Batting', '11.7'],
    ['Baserunning', '3.9'],
    ['Fielding', '-9.5'],
    ['Position', '6.4'],
    ['Replacement', '19.7'],
  ])
})

test("the player card sets the hitter's 2026 line against their 2027 projection", async () => {
  await openBoard(SAMPLE)

  const card = screen.getByRole('region', { name: 'Player card' })
  expect(rowsOf(within(card).getByRole('table', { name: '2026 line and 2027 projection' }))).toEqual([
    { Season: '2026', PA: '654', HR: '33', SB: '34', BB: '57', SO: '158', wOBA: '.357' },
    { Season: '2027', PA: '590', HR: '23', SB: '27', BB: '46', SO: '128', wOBA: '.340' },
  ])
})

test("the player card marks a 2026 line the hitter doesn't have", async () => {
  // Projected from earlier seasons, without a game in 2026.
  const [, , abrams] = SAMPLE.hitters
  await openBoard({ ...SAMPLE, hitters: [{ ...abrams!, seasons: abrams!.seasons.filter((s) => s.season !== 2026) }] })

  const card = screen.getByRole('region', { name: 'Player card' })
  const [season] = rowsOf(within(card).getByRole('table', { name: '2026 line and 2027 projection' }))
  expect(season).toEqual({ Season: '2026', PA: '–', HR: '–', SB: '–', BB: '–', SO: '–', wOBA: '–' })
})

test('the player card shows Projected WAR (approx.) for each season Marcel projects', async () => {
  const [, , abrams] = SAMPLE.hitters
  const [projected] = abrams!.projection.seasons
  await openBoard({
    ...SAMPLE,
    hitters: [
      {
        ...abrams!,
        projection: {
          ...abrams!.projection,
          seasons: [
            projected!,
            { ...projected!, season: 2028, age: 28, war: 3.1 },
            { ...projected!, season: 2029, age: 29, war: 2.8 },
          ],
        },
      },
    ],
  })

  const card = screen.getByRole('region', { name: 'Player card' })
  expect(rowsOf(within(card).getByRole('table', { name: 'Projected WAR (approx.) by season' }))).toEqual([
    { Season: '2027', [WAR_BY_SEASON]: '3.3' },
    { Season: '2028', [WAR_BY_SEASON]: '3.1' },
    { Season: '2029', [WAR_BY_SEASON]: '2.8' },
  ])
})

test('choosing a hitter on the board shows them on the player card', async () => {
  const board = await openBoard(SAMPLE)

  fireEvent.click(within(board).getByRole('button', { name: 'Rodolfo Durán' }))

  const card = screen.getByRole('region', { name: 'Player card' })
  expect(within(card).getByRole('heading', { level: 2 }).textContent).toBe('Rodolfo Durán')
  expect(card.textContent).toContain('C · age 29 in 2027 · reliability 0.27 Low')
  expect(currentHitters(board)).toEqual(['Rodolfo Durán'])
})

test("clicking anywhere in a hitter's row puts them on the player card", async () => {
  const board = await openBoard(SAMPLE)
  const duran = within(board)
    .getAllByRole('row')
    .find((row) => within(row).queryByRole('rowheader', { name: 'Rodolfo Durán' }))!

  // Their projected home runs, not their name.
  fireEvent.click(within(duran).getByRole('cell', { name: '8' }))

  expect(playerCardHitter()).toBe('Rodolfo Durán')
  expect(currentHitters(board)).toEqual(['Rodolfo Durán'])
})

test('of the hitters, only the one on the player card is in the Tab order', async () => {
  // One stop for the whole board, however many hitters it lists. The arrow keys do the rest.
  const board = await openBoard(SAMPLE)

  expect(hittersInTabOrder(board)).toEqual(['CJ Abrams'])

  fireEvent.click(within(board).getByRole('button', { name: 'Rodolfo Durán' }))

  expect(hittersInTabOrder(board)).toEqual(['Rodolfo Durán'])
})

test('↓ and ↑ move to the next and previous hitter, and the player card follows', async () => {
  const board = await openBoard(SAMPLE)
  within(board).getByRole('button', { name: 'CJ Abrams' }).focus()

  press('ArrowDown')

  expect(focusedHitter()).toBe('Wilyer Abreu')
  expect(playerCardHitter()).toBe('Wilyer Abreu')

  press('ArrowDown')
  // The last hitter: there's nowhere further down to go.
  press('ArrowDown')

  expect(focusedHitter()).toBe('Rodolfo Durán')
  expect(playerCardHitter()).toBe('Rodolfo Durán')

  press('ArrowUp')

  expect(focusedHitter()).toBe('Wilyer Abreu')
  expect(playerCardHitter()).toBe('Wilyer Abreu')
})

test('Home and End jump to the first and last hitter, and Page Down and Page Up move ten at a time', async () => {
  // Twelve hitters, ranked in the order they're numbered.
  const [, abreu] = SAMPLE.hitters
  const [projected] = abreu!.projection.seasons
  const hitters = Array.from({ length: 12 }, (_, i) => ({
    ...abreu!,
    mlbam_id: i + 1,
    name: `Hitter ${i + 1}`,
    projection: { ...abreu!.projection, seasons: [{ ...projected!, war: 6 - i * 0.5 }] },
  }))
  const board = await openBoard({ ...SAMPLE, hitters })
  within(board).getByRole('button', { name: 'Hitter 1' }).focus()

  press('PageDown')
  expect(focusedHitter()).toBe('Hitter 11')
  // Fewer than ten are left, so it stops at the last.
  press('PageDown')
  expect(focusedHitter()).toBe('Hitter 12')
  press('PageUp')
  expect(focusedHitter()).toBe('Hitter 2')
  press('End')
  expect(focusedHitter()).toBe('Hitter 12')
  press('Home')
  expect(focusedHitter()).toBe('Hitter 1')
  expect(playerCardHitter()).toBe('Hitter 1')
})

test('sorting the board puts its new top hitter on the player card', async () => {
  const board = await openBoard(SAMPLE)
  fireEvent.click(within(board).getByRole('button', { name: 'Rodolfo Durán' }))

  fireEvent.click(within(within(board).getByRole('columnheader', { name: 'HR' })).getByRole('button'))

  // Abrams is projected for the most home runs.
  expect(playerCardHitter()).toBe('CJ Abrams')
  expect(currentHitters(board)).toEqual(['CJ Abrams'])
})

test('switching seasons keeps the hitter on the player card', async () => {
  const board = await openBoard(SAMPLE)
  fireEvent.click(within(board).getByRole('button', { name: 'Rodolfo Durán' }))

  fireEvent.click(screen.getByRole('radio', { name: '2026 season' }))

  expect(playerCardHitter()).toBe('Rodolfo Durán')
  expect(currentHitters(screen.getByRole('table', { name: 'Hitters, 2026 season' }))).toEqual(['Rodolfo Durán'])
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

  expect(screen.getByRole('contentinfo').textContent).toContain('Data built December 1, 2026 (UTC) · schema v8')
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

/** The headers of the columns `board` is marked as sorted by. */
function sortedColumns(board: HTMLElement) {
  return within(board)
    .getAllByRole('columnheader')
    .filter((header) => header.hasAttribute('aria-sort'))
    .map((header) => header.textContent)
}

/** The hitters `board` marks as the one on the player card. */
function currentHitters(board: HTMLElement) {
  return within(board)
    .queryAllByRole('button', { current: true })
    .map((button) => button.textContent)
}

/** The hitters on `board` that Tab can reach. A tabindex of -1 takes an element out of the order. */
function hittersInTabOrder(board: HTMLElement) {
  return within(board)
    .getAllByRole('rowheader')
    .map((header) => within(header).getByRole('button'))
    .filter((button) => button.tabIndex >= 0)
    .map((button) => button.textContent)
}

/** Presses `key` on whatever has focus. */
function press(key: string) {
  fireEvent.keyDown(document.activeElement ?? document.body, { key })
}

/** The name on whatever has focus. */
function focusedHitter() {
  return document.activeElement?.textContent
}

/** The hitter the player card shows. */
function playerCardHitter() {
  return within(screen.getByRole('region', { name: 'Player card' })).getByRole('heading', { level: 2 }).textContent
}

/** Renders the app at the board's URL and returns the board, named for the season it projects. */
function openBoard(snapshot: Snapshot) {
  renderRoute('/', snapshot)
  return screen.findByRole('table', { name: `Hitters, ${snapshot.season + 1} projection` })
}
