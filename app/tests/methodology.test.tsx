/** Seam 4: the methodology page, rendered whole from a sample snapshot. */

import { act, cleanup, fireEvent, screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import type { Pool } from '../src/club.ts'
import type { Contract, Hitter, Snapshot } from '../src/snapshot/snapshot.gen.ts'
import { freeAgent, guaranteedWith, teamControl } from './contracts.ts'
import { FAKE_CLUB } from './fake-club.ts'
import { FAKE_POOL } from './fake-pool.ts'
import { NOBODY_FLAGGED, renderRoute, rowsOf, termsOf, unqualifiedWar } from './routes.tsx'

// A backtest, 2026's league context and what Projected WAR (approx.) is worked out with, as
// the pipeline writes them. The methodology page doesn't show hitters, so they're left out.
const SAMPLE: Snapshot = {
  schema_version: 16,
  ...NOBODY_FLAGGED,
  built_at: '2026-12-10T12:00:00Z',
  season: 2026,
  league: [
    {
      season: 2026,
      source: 'savant',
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
    full_season_outs: 4374,
    fielding_regression_outs: 10935,
    baserunning_regression_pa: 1200,
    pre_abs_framing_factor: 0.73,
    replacement_runs_per_600_pa: 20,
    positional_adjustments: [
      { position: 'C', runs: 12.5 }, { position: '1B', runs: -12.5 }, { position: '2B', runs: 2.5 },
      { position: '3B', runs: 2.5 }, { position: 'SS', runs: 7.5 }, { position: 'LF', runs: -7.5 },
      { position: 'CF', runs: 2.5 }, { position: 'RF', runs: -7.5 }, { position: 'DH', runs: -17.5 },
    ],
  },
  upgrade_margin: 1,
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

test("the methodology page says Marcel as published has the same error, when it's the same to four decimals", async () => {
  // As in the committed snapshot, where the departure moves the error by less than .0001, the
  // page shows .0296 for both. The pipeline rounds each error to four decimals, but these two
  // differ as stored, so the test holds even if it stopped rounding.
  await openMethodology({ ...SAMPLE, backtest: { ...SAMPLE.backtest!, marcel: 0.02962, marcel_as_published: 0.02958 } })

  const page = screen.getByRole('main').textContent
  expect(page).toContain("With 2025's league from Lahman, as published, Marcel's error would be the same, .0296.")
  expect(page).not.toContain('rather than .0296')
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

test('the methodology page says Projected WAR (approx.) adds up five kinds of runs', async () => {
  await openMethodology(SAMPLE)

  const page = screen.getByRole('main').textContent
  expect(page).toContain('It adds up five kinds of runs and turns them into wins:')
  expect(page).toContain('The five add up to runs above replacement')
  expect(page).not.toContain("aren't in Projected WAR (approx.) yet")
})

test("the methodology page explains fielding runs with the snapshot's numbers", async () => {
  await openMethodology(SAMPLE)

  // 10,935 weighted outs at the latest season's weight of 5 are 2,187 outs, half of 4,374.
  expect(screen.getByRole('main').textContent).toContain(
    "Fielding runs. Savant's Fielding Run Value: the runs a hitter saved against an average fielder at the " +
      "same positions, counting catchers' framing, blocking and throwing. Their last three seasons are " +
      "weighted 5, 4 and 3, as in Marcel, and average fielding is added in: 2,187 outs, 50% of a full " +
      "season's 4,374, at the latest season's weight, so 10,935 weighted outs. One season of fielding says " +
      'less about the next than one season of hitting does, so it is pulled harder toward average than ' +
      'Marcel pulls hitting. A hitter gets the share of a full season of their fielding that their projected ' +
      'PA make of 690.5. A DH gets none, whatever time they spent in the field: the DH adjustment already ' +
      'allows for no glove.',
  )
})

test("the methodology page explains baserunning runs with the snapshot's numbers", async () => {
  await openMethodology(SAMPLE)

  expect(screen.getByRole('main').textContent).toContain(
    "Baserunning runs. Savant's baserunning run value: the runs a hitter's running gained or cost against " +
      'an average runner, taking extra bases and attempting steals. Their last three seasons are weighted ' +
      'the same way, per PA, and 1,200 PA of average baserunning are added in, as Marcel adds league-average ' +
      'hitting. A hitter gets the share of a full season of their baserunning that their projected PA make ' +
      'of 690.5.',
  )
})

test("the methodology page says fielding and baserunning aren't aged", async () => {
  await openMethodology(SAMPLE)

  expect(screen.getByRole('main').textContent).toContain(
    "A hitter's fielding and baserunning aren't aged. Every projected season gets the same share of a full " +
      "season of each, so an aging hitter's are likely overstated.",
  )
})

test('the methodology page says how a season missing from Savant\'s files counts', async () => {
  await openMethodology(SAMPLE)

  expect(screen.getByRole('main').textContent).toContain(
    "A season a hitter has no row for in Savant's fielding file counts as no outs, and one with no row in " +
      "its baserunning file as no runs over that season's PA. Savant leaves a few fielders' Fielding Run " +
      'Value blank, each with a handful of outs, and a blank counts as no runs.',
  )
})

test("the methodology page says catchers' framing from before ABS counts for the snapshot's factor", async () => {
  await openMethodology({ ...SAMPLE, war_inputs: { ...SAMPLE.war_inputs, pre_abs_framing_factor: 0.6 } })

  expect(screen.getByRole('main').textContent).toContain(
    "the DH adjustment already allows for no glove. Catchers' framing in 2024 and 2025, before MLB's ABS " +
      "challenge system, counts for 0.60 of its runs. That's the framing factor: framing has been worth less " +
      "since, and the standard deviation of catchers' framing runs in 2026 was 0.60 times that in 2024 and 2025.",
  )
})

test('the methodology page names only the seasons whose framing came before the ABS challenge system', async () => {
  // A 2027 snapshot weighs 2025-27, and only 2025 came before ABS. A 2028 snapshot's
  // seasons all came after it, so there's no framing to scale.
  await openMethodology({ ...SAMPLE, season: 2027 })
  expect(screen.getByRole('main').textContent).toContain(
    "Catchers' framing in 2025, before MLB's ABS challenge system, counts for 0.73 of its runs. That's the " +
      "framing factor: framing has been worth less since, and the standard deviation of catchers' framing runs " +
      'in 2026 and 2027 was 0.73 times that in 2025.',
  )
  cleanup()

  await openMethodology({ ...SAMPLE, season: 2028 })
  expect(screen.getByRole('main').textContent).not.toContain('ABS challenge system')
})

test('the methodology page says the framing factor rests on the seasons since ABS alone', async () => {
  await openMethodology(SAMPLE)

  const page = screen.getByRole('main').textContent
  expect(page).toContain(
    "The framing factor comes from 2026 alone, so part of the fall in framing's spread may be that " +
      "season's luck rather than ABS.",
  )
  expect(page).not.toContain('may be overstated, good or bad')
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

test("the methodology page explains percentiles among regulars with the snapshot's numbers", async () => {
  // Three regulars, one of them a DH, and two hitters who aren't: one a PA short, and one who
  // didn't play in 2026.
  await openMethodology({
    ...SAMPLE,
    hitters: [
      hitterWith(1, 'SS', 600),
      hitterWith(2, 'C', 300),
      hitterWith(3, 'DH', 250),
      hitterWith(4, 'LF', 249),
      hitterWith(5, 'CF', null),
    ],
  })

  const section = screen.getByRole('region', { name: 'Percentiles among regulars' })
  for (const sentence of [
    "The player card ranks the value in each hitter's 2027 projection among the regulars' projections, as a " +
      'percentile.',
    'Regulars are hitters with at least 250 PA in 2026: 3 of the 5 hitters on the board. A hitter with no ' +
      'line for 2026 had no PA in it.',
    "A percentile is the share of the regulars whose value is worse than the hitter's, with an equal value " +
      'counting half, times 100 and rounded to a whole number from 0 to 100. A regular is one of the ' +
      "regulars, so their own value counts as an equal one.",
    'Values are compared as the card shows them, so two that look the same are equal.',
    "Projected WAR (approx.) and its runs are ranked as the projection's totals, the same numbers the board " +
      "ranks by, so the card never contradicts the board's order. Playing time is part of a hitter's value.",
    "Fielding is ranked among fielders only: the 2 regulars who aren't DHs. A DH gets no fielding runs, and " +
      "ranked at zero would look like an average fielder. A DH's card says \"Doesn't field\" instead.",
    'Hitting is ranked by four rates in the projected line: wOBA; K%, SO ÷ PA; BB%, BB ÷ PA, with ' +
      'intentional walks among the walks; and ISO, (2B + 2 × 3B + 3 × HR) ÷ AB.',
    'K% is flipped: a higher strikeout rate is worse, so the lowest K% ranks highest and a higher percentile ' +
      'is always better.',
    "A hitter who isn't a regular is placed among the regulars' projections by the same rule, without being " +
      'counted as one of them, so every card is ranked against the same group. Their card says so.',
    'These are percentiles of projections: where Marcel expects each hitter to rank in 2027, not where they ' +
      "ranked in 2026. Savant's percentile rankings, which look alike, rank a season's results.",
    'The colors run from blue for the lowest percentiles, through grey around the 50th, to vermillion for the ' +
      'highest, in nine equal bands of 0 to 100. Each bar carries its number too, so color is never the only cue.',
  ]) {
    expect(section.textContent).toContain(sentence)
  }
})

test("the methodology page's count of regulars follows the snapshot", async () => {
  await openMethodology({ ...SAMPLE, hitters: [hitterWith(1, 'SS', 600), hitterWith(2, 'DH', 250)] })

  const section = screen.getByRole('region', { name: 'Percentiles among regulars' })
  expect(section.textContent).toContain('Regulars are hitters with at least 250 PA in 2026: 2 of the 2 hitters on the board.')
  expect(section.textContent).toContain("Fielding is ranked among fielders only: the 1 regular who isn't a DH.")
})

test("the methodology page says where each hitter's team comes from: a target's contract row, or for anyone else Savant's 2026 file", async () => {
  // Two hitters Savant's baserunning file leaves out, and one of the club's own. The page is
  // served for the fake club, the Riverton Otters.
  await openMethodology({
    ...SAMPLE,
    hitters: [
      hitterWith(1, 'SS', 600),
      hitterWith(2, 'C', 40, null),
      hitterWith(3, 'DH', 52, null),
      hitterWith(4, 'LF', 300, 'RIV'),
    ],
  })

  const section = screen.getByRole('region', { name: "Each hitter's team" })
  for (const sentence of [
    "A target's team is the one their contract row gives as of the lockout, from the reports it cites, and a free " +
      'agent shows as Free agent.',
    "Anyone else's is their 2026 team, the one Savant's 2026 baserunning file lists them under. Savant's batting " +
      "file doesn't give one.",
    'Savant lists a hitter traded during the season under the last team they batted for, so they show the team ' +
      'they were traded to.',
    "That's their team at the end of 2026, not now, so a hitter who isn't a target and was traded since still " +
      'shows the team they were traded from.',
    "2 of the 4 hitters on the board aren't targets and aren't in the baserunning file, none with more than 52 PA " +
      'in 2026, so their team shows as Unknown.',
    'Hitters on RIV, the Riverton Otters, are marked (ours) on the board.',
  ]) {
    expect(section.textContent).toContain(sentence)
  }
})

test("the methodology page's count of hitters without a team follows the snapshot", async () => {
  await openMethodology({ ...SAMPLE, hitters: [hitterWith(1, 'SS', 600), hitterWith(2, 'DH', 12, null)] })

  expect(screen.getByRole('region', { name: "Each hitter's team" }).textContent).toContain(
    "1 of the 2 hitters on the board isn't a target and isn't in the baserunning file, with 12 PA in 2026, so " +
      'their team shows as Unknown.',
  )
  cleanup()

  await openMethodology({ ...SAMPLE, hitters: [hitterWith(1, 'DH', 12, null)] })

  expect(screen.getByRole('region', { name: "Each hitter's team" }).textContent).toContain(
    "1 of the 1 hitter on the board isn't a target and isn't in the baserunning file, with 12 PA in 2026, so " +
      'their team shows as Unknown.',
  )
  cleanup()

  await openMethodology({ ...SAMPLE, hitters: [hitterWith(1, 'SS', 600)] })

  const section = screen.getByRole('region', { name: "Each hitter's team" })
  expect(section.textContent).toContain('Every hitter on the board is a target or in the baserunning file.')
  expect(section.textContent).not.toContain('Unknown')
})

test('the methodology page explains positional needs, the upgrade margin and the pool, and says they rest on the 2026 roster', async () => {
  // A margin other than the real one, so the page has to read it from the snapshot, and the
  // needs and the target count from the club's pool.
  await openMethodology(
    {
      ...SAMPLE,
      upgrade_margin: 1.5,
      hitters: [hitterWith(1, 'C', 600), hitterWith(2, 'RF', 600), hitterWith(3, 'SS', 600)],
    },
    {
      positional_needs: [
        { position: 'C', club_best: 0, regulars_median: 1.25 },
        { position: 'RF', club_best: 1.1, regulars_median: 1.4 },
      ],
      targets: [2],
    },
  )

  const section = screen.getByRole('region', { name: 'Positional needs and the pool' })
  for (const sentence of [
    "A positional need is a position where the club's best 2027 Projected WAR (approx.) is below the median of " +
      'the regulars there, the hitters with at least 250 PA in 2026. Any of the club\'s hitters can be its best, ' +
      'regulars or not. Where it has none, its best is 0, replacement level.',
    "A target is a regular who isn't on the club, at a positional need, and projects at least 1.5 Projected WAR " +
      "(approx.) more than the club's best there in 2027: an upgrade. A regular who isn't on the club and carries an " +
      'upside flag is a target too, whatever their position or margin. A hitter who has signed overseas for ' +
      '2027 is no target. The pool is the targets. The margin and the ' +
      "flags' thresholds keep it small enough to curate a contract for each target by hand.",
    'A hitter is on the club when Savant lists them under RIV, the Riverton Otters, in 2026, or when their ' +
      'contract row puts them on it as of the lockout. The board starts from the pool, and All hitters widens it.',
    'This snapshot has 2 positional needs, C and RF, and 1 target.',
    "The needs rest on the club's 2026 roster. Its moves since the 2026 season aren't in the snapshot, so a need " +
      "it has filled since still shows, and one it has opened since doesn't.",
  ]) {
    expect(section.textContent).toContain(sentence)
  }
})

test('the methodology page explains what trade reports cover and that absence of a report never means a team will not listen', async () => {
  await openMethodology(SAMPLE)
  const section = screen.getByRole('region', { name: 'Trade reports' })

  for (const sentence of [
    'A trade report records current-offseason public reporting — published on or after October 1, 2026, for the ' +
      "2026–27 offseason — that a target's team is shopping them, actively listening on offers, open to trading " +
      'them, or has held trade talks involving them.',
    "Reports are league-wide and cover targets under contract only: they summarize the selling team's reported " +
      'stance rather than linking hitters to a specific acquiring club, and speculative trade ideas or proposals ' +
      "don't qualify.",
    "Absence of a trade report never means a hitter is untouchable or that a team won't listen — only that no " +
      'curated current-offseason report says their team is open to trading them. Nor does a trade report guarantee ' +
      'a hitter will move.',
  ]) {
    expect(section.textContent).toContain(sentence)
  }
  expect(section.textContent).not.toMatch(/available|availability|gettable|bargain|trade candidate|rumor/i)
})

test("the methodology page gives payroll room's default from the club profile as a judgment, with every report it's read from and how", async () => {
  await openMethodology(SAMPLE)
  const defaults = screen.getByRole('table', { name: 'Default assumptions' })

  // Each row's accepted range has a test of its own.
  expect(rowsOf(defaults)).toContainEqual(
    expect.objectContaining({
      Assumption: 'Payroll room for 2027',
      Default: '$42.5M',
      Source:
        'Judgment, from Otters have room to add a bat (Riverton Gazette, November 20, 2026); Otters sign a closer ' +
        '(River Valley Sports, November 28, 2026)',
      Why:
        'The Gazette reports the club will hold its payroll and spend what comes off the books, less the closer it ' +
        'signed before the lockout.',
    }),
  )
  expect(within(defaults).getByRole('link', { name: 'Otters have room to add a bat' }).getAttribute('href')).toBe(
    'https://gazette.example/otters-room',
  )
  expect(within(defaults).getByRole('link', { name: 'Otters sign a closer' }).getAttribute('href')).toBe(
    'https://rivervalley.example/otters-closer',
  )
})

test("the methodology page gives the club's competitive window, why it's read that way and every report it rests on, where the board's links lead", async () => {
  await openMethodology(SAMPLE)
  const section = screen.getByRole('region', { name: 'Competitive window' })

  expect(section.textContent).toContain(
    "2028–31, our reading of the club's public statements. Its best young hitters reach the majors in 2028, and " +
      'its ace is signed through 2031.',
  )
  expect(section.textContent).toContain(
    'Sources: Otters prospects on the doorstep (Riverton Gazette, September 30, 2026); Otters lock up their ace ' +
      '(River Valley Sports, August 14, 2026).',
  )
  expect(within(section).getByRole('link', { name: 'Otters prospects on the doorstep' }).getAttribute('href')).toBe(
    'https://gazette.example/otters-prospects',
  )
  expect(within(section).getByRole('link', { name: 'Otters lock up their ace' }).getAttribute('href')).toBe(
    'https://rivervalley.example/otters-ace',
  )
  expect(within(section).getByRole('heading', { level: 2 }).id).toBe('competitive-window')
  expect(document.getElementById('payroll-room')?.textContent).toBe('Payroll room for 2027')
})

test("the methodology page gives the minimum salary's default as the expired CBA's figure for its last season, 2026", async () => {
  await openMethodology(SAMPLE)
  const defaults = screen.getByRole('table', { name: 'Default assumptions' })

  expect(rowsOf(defaults)).toContainEqual(
    expect.objectContaining({
      Assumption: 'Minimum salary',
      Default: '$780,000',
      Source: 'MLB, MLBPA agree to new CBA; season to start April 7 (MLB.com, March 11, 2022)',
      Why: expect.stringMatching(/\w/),
    }),
  )
  expect(
    within(defaults).getByRole('link', { name: 'MLB, MLBPA agree to new CBA; season to start April 7' }).getAttribute('href'),
  ).toBe('https://www.mlb.com/news/mlb-mlbpa-agree-to-cba')
})

test('the methodology page gives the defaults for dollars per Projected WAR (approx.) and salary inflation from what free agents were paid', async () => {
  await openMethodology(SAMPLE)
  const defaults = screen.getByRole('table', { name: 'Default assumptions' })
  const study = 'What Are Teams Paying For A Win In Free Agency? 2026 Edition (FanGraphs, February 24, 2026)'

  expect(rowsOf(defaults)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        Assumption: 'Dollars per Projected WAR (approx.)',
        Default: '$11.23M',
        Source: study,
        Why: expect.stringMatching(/\w/),
      }),
      expect.objectContaining({ Assumption: 'Salary inflation', Default: '5% a year', Source: study, Why: expect.stringMatching(/\w/) }),
    ]),
  )
  for (const link of within(defaults).getAllByRole('link', { name: /^What Are Teams Paying For A Win/ })) {
    expect(link.getAttribute('href')).toBe(
      'https://blogs.fangraphs.com/what-are-teams-paying-for-a-win-in-free-agency-2026-edition/',
    )
  }
})

test("the methodology page gives the values each assumption accepts, on the board's panel and in a link", async () => {
  await openMethodology(SAMPLE)
  const rows = rowsOf(screen.getByRole('table', { name: 'Default assumptions' }))

  expect(rows.map((row) => [row.Assumption, row['Accepted range']])).toEqual([
    ['Minimum salary', '$100,000–$5.0M'],
    ['Dollars per Projected WAR (approx.)', '$1.0M–$50.0M'],
    ['Salary inflation', '0–20% a year'],
    ['Arbitration year 1', '0–100% of market value'],
    ['Arbitration year 2', '0–100% of market value'],
    ['Arbitration year 3', '0–100% of market value'],
    ['Discount rate', '0–20% a year'],
    ['Free-agent contract length', '1–6 whole years'],
    ['Payroll room for 2027', '$0–$500.0M'],
  ])
  expect(screen.getByRole('region', { name: 'Default assumptions' }).textContent).toContain(
    "The board's assumptions panel changes any of them, within the range it accepts, and the link keeps the " +
      'change. A link with a value outside it falls back to the default, with a notice.',
  )
})

test('the methodology page lists every assumption with a default, a source or a judgment label, a reason and an accepted range', async () => {
  await openMethodology(SAMPLE)
  const rows = rowsOf(screen.getByRole('table', { name: 'Default assumptions' }))

  expect(rows.map((row) => row.Assumption)).toEqual([
    'Minimum salary',
    'Dollars per Projected WAR (approx.)',
    'Salary inflation',
    'Arbitration year 1',
    'Arbitration year 2',
    'Arbitration year 3',
    'Discount rate',
    'Free-agent contract length',
    'Payroll room for 2027',
  ])
  // Arbitration defaults are judgments derived from FanGraphs' 2022 arbitration study and 2026 cost-of-a-win study.
  const arbitrationSources =
    'Judgment, from An Arbitration Compensation Update (FanGraphs, February 4, 2022); ' +
    'What Are Teams Paying For A Win In Free Agency? 2026 Edition (FanGraphs, February 24, 2026)'
  const why = expect.stringMatching(/\w/)
  expect(rows).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        Assumption: 'Arbitration year 1',
        Default: '12% of market value',
        Source: arbitrationSources,
        Why: why,
      }),
      expect.objectContaining({
        Assumption: 'Arbitration year 2',
        Default: '19% of market value',
        Source: arbitrationSources,
        Why: why,
      }),
      expect.objectContaining({
        Assumption: 'Arbitration year 3',
        Default: '32% of market value',
        Source: arbitrationSources,
        Why: why,
      }),
      expect.objectContaining({ Assumption: 'Discount rate', Default: '5% a year', Source: 'Judgment', Why: why }),
      expect.objectContaining({ Assumption: 'Free-agent contract length', Default: '3 years', Source: 'Judgment', Why: why }),
    ]),
  )
  const defaults = screen.getByRole('table', { name: 'Default assumptions' })
  const arbitrationLinks = within(defaults).getAllByRole('link', { name: 'An Arbitration Compensation Update' })
  expect(arbitrationLinks).toHaveLength(3)
  for (const link of arbitrationLinks) {
    expect(link.getAttribute('href')).toBe('https://blogs.fangraphs.com/an-arbitration-compensation-update/')
  }
  for (const row of rows) {
    expect(row).toEqual({ Assumption: expect.any(String), Default: why, Source: why, Why: why, 'Accepted range': why })
  }
})

test('the methodology page explains how a hitter is valued: market value, team control and estimated salaries, the option rule, discounting, the valuation horizon and break-even salary', async () => {
  await openMethodology(SAMPLE)
  const terms = termsOf(screen.getByRole('region', { name: 'How the board values a hitter' }))

  expect(Object.keys(terms)).toEqual([
    'Market value',
    'Team control and estimated salaries',
    'The option rule',
    'Discounting',
    'The valuation horizon',
    'Break-even salary',
  ])
  // Each with the defaults it rests on.
  expect(terms['Market value']).toContain('$11.23M')
  expect(terms['Market value']).toContain(
    "The minimum salary and dollars per Projected WAR (approx.) are both read as 2027's: 2027 uses them as they are, " +
      'and each later season grows them by salary inflation.',
  )
  expect(terms['Team control and estimated salaries']).toContain('12%, 19%, and 32% of market value')
  expect(terms['The option rule']).toContain('A mutual option is always declined')
  expect(terms.Discounting).toContain('5% a year')
  expect(terms['The valuation horizon']).toContain('at most six')
  expect(terms['Break-even salary']).toContain('below the minimum salary')
})

test('the methodology page works an example through the valuation at the default assumptions: a hitter under team control through 2031, season by season, then as a free agent', async () => {
  await openMethodology(SAMPLE)
  const valuation = within(screen.getByRole('region', { name: 'How the board values a hitter' }))
  const example = valuation.getByRole('table', { name: 'Worked example: a hitter under team control through 2031' })

  // Worked out by hand, at $11.23M per Projected WAR (approx.), 5% salary inflation, a 5% discount
  // rate and a $780,000 minimum salary. 2028's market value is 2.8 × $11.23M × 1.05, and its
  // minimum salary $780,000 × 1.05. 2029–31 are arbitration years 1–3, paid 12, 19 and 32% of
  // market value. Inflation and discounting cancel, so each season in 2027's dollars is its
  // Projected WAR (approx.) × $11.23M, less its share or the 2027 minimum salary.
  const PROJECTED = 'Projected WAR (approx.)'
  const IN_2027 = "In 2027's dollars"
  expect(rowsOf(example)).toEqual([
    { Season: '2027', [PROJECTED]: '2.6', Status: 'Pre-arbitration', 'Market value': '$29.2M',
      Salary: '$780,000, the minimum salary', Surplus: '$28.42M', [IN_2027]: '$28.42M' },
    { Season: '2028', [PROJECTED]: '2.8', Status: 'Pre-arbitration', 'Market value': '$33.02M',
      Salary: '$819,000, the minimum salary', Surplus: '$32.2M', [IN_2027]: '$30.66M' },
    { Season: '2029', [PROJECTED]: '2.9', Status: 'Arbitration year 1', 'Market value': '$35.91M',
      Salary: '$4.31M, 12% of market value', Surplus: '$31.6M', [IN_2027]: '$28.66M' },
    { Season: '2030', [PROJECTED]: '3.0', Status: 'Arbitration year 2', 'Market value': '$39.0M',
      Salary: '$7.41M, 19% of market value', Surplus: '$31.59M', [IN_2027]: '$27.29M' },
    { Season: '2031', [PROJECTED]: '3.0', Status: 'Arbitration year 3', 'Market value': '$40.95M',
      Salary: '$13.1M, 32% of market value', Surplus: '$27.85M', [IN_2027]: '$22.91M' },
  ])
  // $28.418M + $30.664M + $28.65896M + $27.2889M + $22.9092M.
  valuation.getByText('Summed, their surplus value is $137.94M.')
  // Three seasons at 2.6, 2.8 and 2.9, each × $11.23M in 2027's dollars, are $93.209M, over the
  // seasons' discount factors, 1 + 1/1.05 + 1/1.05² = 2.8594.
  valuation.getByText(
    'As a free agent, their break-even salary over 3 years would be $32.6M: worth up to $32.6M a year over 3 years.',
  )
})

test("the methodology page's Limits end with the valuation's limits, with the club's targets whose contracts run past the valuation horizon", async () => {
  // The horizon's last season is 2032. Hitters 1 and 7 are owed through 2034, and Hitter 2
  // through 2033 by club options. Hitter 3's contract ends in 2032 and Hitter 4's team control
  // with it, Hitter 5 is a free agent, and Hitter 6, owed through 2036, isn't the club's target.
  const options = [2031, 2032, 2033].map((season) => ({ season, kind: 'club' as const, price: 12_000_000, buyout: 0 }))
  const snapshot: Snapshot = {
    ...SAMPLE,
    hitters: [
      withContract(hitterWith(1, 'SS', 600), guaranteedWith('SEA', { seasons: seasonsThrough(2034), dollars: 30_000_000 })),
      withContract(hitterWith(2, 'C', 600), guaranteedWith('SEA', { seasons: seasonsThrough(2030), dollars: 10_000_000, options })),
      withContract(hitterWith(3, '1B', 600), guaranteedWith('SEA', { seasons: seasonsThrough(2032), dollars: 20_000_000 })),
      withContract(hitterWith(4, 'CF', 600), teamControl('SEA', 2032)),
      withContract(hitterWith(5, 'LF', 600), freeAgent()),
      withContract(hitterWith(6, 'RF', 600), guaranteedWith('SEA', { seasons: seasonsThrough(2036), dollars: 25_000_000 })),
      withContract(hitterWith(7, '2B', 600), guaranteedWith('SEA', { seasons: seasonsThrough(2034), dollars: 15_000_000 })),
    ],
  }
  await openMethodology(snapshot, { positional_needs: [], targets: [1, 2, 3, 4, 5, 7] })

  // After the projections' limits.
  const limits = within(screen.getByRole('region', { name: 'Limits' })).getAllByRole('listitem')
  expect(limits.slice(-5).map((limit) => limit.textContent)).toEqual([
    'Surplus value leaves out what a trade would cost. Surplus value is what a hitter is worth over their salary ' +
      'to any team, their own included, so their team would want about as much back in a trade. A ranking by ' +
      'surplus value puts first the hitters a trade costs the most for.',
    'Market value is linear in Projected WAR (approx.). A hitter projected for 6 wins is worth exactly two ' +
      'projected for 3, though a team has only so many lineup spots.',
    'Arbitration salaries are a share of market value. Real arbitration pays for counting stats and precedent, ' +
      'so a hitter whose Projected WAR (approx.) comes from fielding is likely estimated too high, and a slugger too ' +
      'low.',
    'A guaranteed contract counts its average annual value every season, so a back-loaded or front-loaded ' +
      'contract is valued as if it were level.',
    "The valuation horizon stops after six seasons, in 2032. Later seasons, and their salaries, aren't counted. " +
      "Of the club's 6 targets, 3 have contracts that run past it, options included: Hitter 1 and Hitter 7, " +
      'through 2034; and Hitter 2, through 2033.',
  ])

  // Another snapshot, with Hitter 3's contract extended through 2035.
  cleanup()
  const extended = guaranteedWith('SEA', { seasons: seasonsThrough(2035), dollars: 20_000_000 })
  await openMethodology(
    { ...snapshot, hitters: snapshot.hitters.map((hitter) => (hitter.mlbam_id === 3 ? withContract(hitter, extended) : hitter)) },
    { positional_needs: [], targets: [1, 2, 3, 4, 5, 7] },
  )
  expect(screen.getByRole('region', { name: 'Limits' }).textContent).toContain(
    "Of the club's 6 targets, 4 have contracts that run past it, options included: Hitter 3, through 2035; " +
      'Hitter 1 and Hitter 7, through 2034; and Hitter 2, through 2033.',
  )

  // Another pool, other targets.
  cleanup()
  await openMethodology(snapshot, { positional_needs: [], targets: [3, 6] })
  expect(screen.getByRole('region', { name: 'Limits' }).textContent).toContain(
    "Of the club's 2 targets, 1 has a contract that runs past it, options included: Hitter 6, through 2036.",
  )

  cleanup()
  await openMethodology(snapshot, { positional_needs: [], targets: [3, 4, 5] })
  expect(screen.getByRole('region', { name: 'Limits' }).textContent).toContain(
    "None of the club's targets has a contract that runs past it.",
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

test('the methodology page left-aligns the Source and Why prose cells in Default assumptions', async () => {
  await openMethodology(SAMPLE)
  const defaults = screen.getByRole('table', { name: 'Default assumptions' })
  const rows = [...(defaults as HTMLTableElement).tBodies[0]!.rows]

  // Columns: Assumption (th), Default (td[0]), Source (td[1]), Why (td[2]), Accepted range (td[3]).
  expect(rows.length).toBeGreaterThan(0)
  for (const row of rows) {
    const cells = [...row.querySelectorAll('td')]
    expect(cells[1]!.className).toContain('text-left')
    expect(cells[2]!.className).toContain('text-left')
  }
})

test("the worked example's scroll box is a focusable region only while it overflows, and Default assumptions never is", async () => {
  const callbacks: Array<() => void> = []
  const OriginalResizeObserver = window.ResizeObserver
  window.ResizeObserver = class {
    #callback: () => void
    constructor(callback: ResizeObserverCallback) {
      this.#callback = () => callback([], this as unknown as ResizeObserver)
      callbacks.push(this.#callback)
    }
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver

  try {
    await openMethodology(SAMPLE)
    const worked = screen.getByRole('table', { name: 'Worked example: a hitter under team control through 2031' })
    const workedBox = worked.parentElement!
    const assumptions = screen.getByRole('table', { name: 'Default assumptions' })
    const assumptionsBox = assumptions.parentElement!

    // Without overflow (as on desktop), neither box is a Tab stop or a region.
    expect(workedBox.getAttribute('tabindex')).toBeNull()
    expect(workedBox.getAttribute('role')).toBeNull()
    expect(screen.queryByRole('region', { name: 'Worked example: a hitter under team control through 2031' })).toBeNull()
    expect(assumptionsBox.getAttribute('tabindex')).toBeNull()
    expect(assumptionsBox.getAttribute('role')).toBeNull()
    expect(screen.getAllByRole('region', { name: 'Default assumptions' })).toHaveLength(1)

    // With both tables wider than their scroll boxes (as on a phone): the worked example's box
    // holds no links, so it takes tabIndex=0 and role="region" named by its caption; Default
    // assumptions holds citation links, so its box stays out of Tab order and never duplicates
    // the section's region.
    const setSizes = (box: HTMLElement, clientWidth: number, scrollWidth: number) => {
      Object.defineProperty(box, 'clientWidth', { configurable: true, value: clientWidth })
      Object.defineProperty(box, 'scrollWidth', { configurable: true, value: scrollWidth })
    }
    setSizes(workedBox, 358, 624)
    setSizes(assumptionsBox, 358, 930)
    act(() => {
      for (const notify of callbacks) notify()
    })

    expect(screen.getByRole('region', { name: 'Worked example: a hitter under team control through 2031' })).toBe(
      workedBox,
    )
    expect(workedBox.getAttribute('tabindex')).toBe('0')
    expect(assumptionsBox.getAttribute('tabindex')).toBeNull()
    expect(assumptionsBox.getAttribute('role')).toBeNull()
    expect(screen.getAllByRole('region', { name: 'Default assumptions' })).toHaveLength(1)

    // Widening back so the worked example fits removes the Tab stop and role again.
    setSizes(workedBox, 1200, 750)
    act(() => {
      for (const notify of callbacks) notify()
    })
    expect(workedBox.getAttribute('tabindex')).toBeNull()
    expect(workedBox.getAttribute('role')).toBeNull()
    expect(screen.queryByRole('region', { name: 'Worked example: a hitter under team control through 2031' })).toBeNull()
  } finally {
    window.ResizeObserver = OriginalResizeObserver
  }
})

/** A hitter at `position` with `pa` in 2026, or no 2026 line for null, listed under `team`,
 * and nothing else the methodology page reads. */
function hitterWith(
  mlbam_id: number,
  position: Hitter['position'],
  pa: number | null,
  team: string | null = 'SEA',
): Hitter {
  return {
    mlbam_id,
    contract: null,
    trade_report: null,
    statcast: null,
    upside_flags: [],
    lahman_id: null,
    name: `Hitter ${mlbam_id}`,
    position,
    team,
    seasons:
      pa === null
        ? []
        : [
            { season: 2026, source: 'savant', g: 140, pa, ab: 520, r: 70, h: 135, doubles: 27, triples: 3, hr: 18,
              rbi: 70, sb: 10, cs: 3, bb: 50, so: 120, ibb: 3, hbp: 6, sh: 1, sf: 4, gidp: 10, woba: 0.32 },
          ],
    projection: { reliability: 0.8, baserunning_runs_per_full_season: 0, fielding_runs_per_full_season: 0, seasons: [] },
  }
}

/** `hitter`, with `contract`. */
function withContract(hitter: Hitter, contract: Contract): Hitter {
  return { ...hitter, contract }
}

/** Each season from 2027 through `last`. */
function seasonsThrough(last: number): number[] {
  return Array.from({ length: last - 2026 }, (_, index) => 2027 + index)
}

/** Renders the app at the methodology page's URL, and waits for the page. */
function openMethodology(snapshot: Snapshot, pool: Pool = FAKE_POOL) {
  renderRoute('/methodology', snapshot, FAKE_CLUB, pool)
  return screen.findByRole('heading', { level: 1, name: 'Methodology' })
}
