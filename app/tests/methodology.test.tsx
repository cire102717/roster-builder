/** Seam 4: the methodology page, rendered whole from a sample snapshot. */

import { fireEvent, screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import type { Snapshot } from '../src/snapshot/snapshot.gen.ts'
import { renderRoute, rowsOf, unqualifiedWar } from './routes.tsx'

// A backtest, 2026's league context and what Projected WAR (approx.) is worked out with, as
// the pipeline writes them. The methodology page doesn't show hitters, so they're left out.
const SAMPLE: Snapshot = {
  schema_version: 7,
  built_at: '2026-12-10T12:00:00Z',
  season: 2026,
  league: [
    {
      season: 2026,
      runs_per_out: 0.171,
      woba_scale: 1.205,
      woba: 0.316,
      weights: { ubb: 0.709, hbp: 0.709, singles: 0.89, doubles: 1.253, triples: 1.617, hr: 2.034 },
    },
  ],
  war_inputs: {
    runs_per_nine_innings: 4.544,
    runs_per_win: 9.82,
    full_season_pa: 690.5,
    replacement_runs_per_600_pa: 20,
    positional_adjustments: [
      { position: 'C', runs: 12.5 }, { position: '1B', runs: -12.5 }, { position: '2B', runs: 2.5 },
      { position: '3B', runs: 2.5 }, { position: 'SS', runs: 7.5 }, { position: 'LF', runs: -7.5 },
      { position: 'CF', runs: 2.5 }, { position: 'RF', runs: -7.5 }, { position: 'DH', runs: -17.5 },
    ],
  },
  hitters: [],
  backtest: {
    season: 2026,
    min_pa: 250,
    hitters_scored: 280,
    left_out: { no_seasons_before: 20, no_last_season: 3 },
    marcel: 0.0301,
    marcel_as_published: 0.0299,
    last_season_repeated: 0.0455,
    three_season_average: 0.041,
  },
}

test("the methodology page shows the backtest's error for Marcel and each baseline", async () => {
  await openMethodology(SAMPLE)

  // Errors are in wOBA, so they're written as wOBA is, without the leading zero.
  const table = screen.getByRole('table', { name: 'Backtest: 2026 projected from 2023–25' })
  expect(rowsOf(table)).toEqual([
    { Projection: 'Marcel', Error: '.0301' },
    { Projection: '2025 repeated', Error: '.0455' },
    { Projection: '2023–25 average', Error: '.0410' },
  ])
})

test("the methodology page says how much lower Marcel's error is than each baseline's", async () => {
  await openMethodology(SAMPLE)

  // 1 - .0301 / .0455 = 34%, and 1 - .0301 / .0410 = 27%.
  expect(screen.getByRole('main').textContent).toContain(
    "Marcel's error is 34% lower than 2025 repeated's, and 27% lower than the 2023–25 average's.",
  )
})

test('the methodology page says which hitters the backtest scores and which it leaves out', async () => {
  await openMethodology(SAMPLE)

  expect(screen.getByRole('main').textContent).toContain(
    'It scores the 280 hitters with at least 250 PA in 2026 whom every method can project, each ' +
      'weighted by their 2026 PA. Left out, though they had at least 250 PA: 20 with no season in ' +
      '2023–25, and 3 with none in 2025.',
  )
})

test("the methodology page gives the error of Marcel as published, beside the board's departure from it", async () => {
  await openMethodology(SAMPLE)

  // The board takes 2026's league from Savant's batting file, and the backtest takes
  // 2025's from it in the same way.
  expect(screen.getByRole('main').textContent).toContain(
    "With 2025's league from Lahman, as published, Marcel's error would be .0299 rather than .0301.",
  )
})

test('the methodology page says so when the backtest scored no hitters', async () => {
  // CI's backtest gate fails a snapshot like this, so it never ships.
  await openMethodology({ ...SAMPLE, backtest: null })

  expect(screen.queryByRole('table', { name: /^Backtest/ })).toBeNull()
  const page = screen.getByRole('main').textContent
  expect(page).toContain("The backtest scored no hitters, so Marcel hasn't been tested.")
  // The departure from Marcel as published is the board's, so it's stated all the same.
  expect(page).toContain("2026's league is everyone in Savant's batting file instead.")
})

test('the methodology page explains each part of Projected WAR (approx.) with the snapshot\'s numbers', async () => {
  await openMethodology(SAMPLE)

  const page = screen.getByRole('main').textContent
  expect(page).toContain(
    "Every projected season is weighed against 2026's league, as its wOBA is: league wOBA .316, with a " +
      'wOBA scale of 1.205.',
  )
  expect(page).toContain(
    'A full season is 1,458 innings, 162 games of nine. In 2026, one lineup spot got 690.5 PA in that many.',
  )
  expect(page).toContain('a replacement player would be 20 runs below average for every 600 PA')
  expect(page).toContain('In 2026, 4.544 runs per nine innings make 9.82 runs per win.')
})

test('the methodology page lists the standard positional adjustments', async () => {
  await openMethodology(SAMPLE)

  const table = screen.getByRole('table', { name: 'Positional adjustments, in runs per full season' })
  expect(rowsOf(table)).toEqual([
    { Position: 'C', Runs: '+12.5' },
    { Position: '1B', Runs: '-12.5' },
    { Position: '2B', Runs: '+2.5' },
    { Position: '3B', Runs: '+2.5' },
    { Position: 'SS', Runs: '+7.5' },
    { Position: 'LF', Runs: '-7.5' },
    { Position: 'CF', Runs: '+2.5' },
    { Position: 'RF', Runs: '-7.5' },
    { Position: 'DH', Runs: '-17.5' },
  ])
})

test("the methodology page states the rule for a hitter's position", async () => {
  await openMethodology(SAMPLE)

  expect(screen.getByRole('main').textContent).toContain(
    "A hitter's position is where they got the most outs in the field in 2026, in Savant's Fielding Run " +
      'Value file. A hitter whose outs in the field come to under half their games, at 27 outs a game, or ' +
      'who never took the field, is a DH. A tie goes to the position the scorer numbers first, from catcher ' +
      'at 2 to right field at 9. They keep that position in every projected season.',
  )
})

test('the methodology page says fielding and baserunning are still to come', async () => {
  await openMethodology(SAMPLE)

  expect(screen.getByRole('main').textContent).toContain(
    "Fielding and baserunning aren't in Projected WAR (approx.) yet, so it undervalues hitters who are " +
      'worth more with the glove or on the bases than their position suggests.',
  )
})

test("the methodology page says what one position for each hitter can cost", async () => {
  await openMethodology(SAMPLE)

  // Catcher's +12.5 against DH's -17.5, at 9.82 runs per win.
  expect(screen.getByRole('main').textContent).toContain(
    "A hitter gets one position's adjustment, however they split their time. Between C, worth the most, " +
      "and DH, worth the least, that's 30 runs over a full season, about 3 wins. Their games include those " +
      'they only pinch-hit in, so a part-time catcher can come out as a DH.',
  )
})

test('the methodology page says Marcel\'s playing time sets replacement runs', async () => {
  await openMethodology(SAMPLE)

  // 20 runs per 600 PA, for 200 PA.
  expect(screen.getByRole('main').textContent).toContain(
    'Marcel gives every hitter at least 200 PA, so each is credited with at least 6.7 replacement runs a ' +
      "season, for PA they may not get. Between them, the board's hitters are projected for more PA, and " +
      'more Projected WAR (approx.), than a season holds.',
  )
})

test('every mention of WAR on the methodology page says it is approximate', async () => {
  // ADR-0003: nobody should mistake it for FanGraphs' or Baseball-Reference's WAR.
  await openMethodology(SAMPLE)

  const page = document.body.textContent ?? ''
  expect(page).toContain('Projected WAR (approx.)')
  expect(unqualifiedWar(page)).toEqual([])
})

test('the site navigation leads from the board to the methodology page and back', async () => {
  renderRoute('/', SAMPLE)
  const navigation = await screen.findByRole('navigation', { name: 'Site' })
  expect(within(navigation).getByRole('link', { name: 'Board' }).getAttribute('aria-current')).toBe('page')

  fireEvent.click(within(navigation).getByRole('link', { name: 'Methodology' }))

  await screen.findByRole('heading', { level: 1, name: 'Methodology' })
  expect(within(navigation).getByRole('link', { name: 'Methodology' }).getAttribute('aria-current')).toBe('page')
  expect(within(navigation).getByRole('link', { name: 'Board' }).getAttribute('aria-current')).toBeNull()

  fireEvent.click(within(navigation).getByRole('link', { name: 'Board' }))

  await screen.findByRole('heading', { level: 1, name: 'Acquisition board' })
})

/** Renders the app at the methodology page's URL, and waits for the page. */
function openMethodology(snapshot: Snapshot) {
  renderRoute('/methodology', snapshot)
  return screen.findByRole('heading', { level: 1, name: 'Methodology' })
}
