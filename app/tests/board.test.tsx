/** Seam 4: the board route, rendered whole from a sample snapshot. */

import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import type { ClubProfile, Pool } from '../src/club.ts'
import { DEFAULT_VALUATION } from '../src/assumptions.ts'
import { valuationOf } from '../src/hitter-valuation.ts'
import { firstSeasonShown, SEASONS_SHOWN } from '../src/lines.ts'
import { committedSnapshot } from '../src/snapshot/committed.ts'
import type { Contract, ContractOption, Hitter, Snapshot, TradeReport } from '../src/snapshot/snapshot.gen.ts'
import { estimatedTeamControl, freeAgent, guaranteed, guaranteedPaying, guaranteedWith, report, teamControl } from './contracts.ts'
import { FAKE_CLUB } from './fake-club.ts'
import { everyoneTargeted } from './fake-pool.ts'
import { projectedThrough2032 } from './projections.ts'
import { NOBODY_FLAGGED, hex, labelOf, renderRoute, rowsOf, shownRows, spokenRows, tab, termsOf, unqualifiedWar } from './routes.tsx'

// Three hitters as the pipeline writes them, with real lines: 2022–25 from Lahman, 2026
// from Savant, and Marcel's 2027 projection, each with its wOBA and Projected WAR
// (approx.), and a full season of their baserunning and fielding. The projections'
// later seasons are left out, and so are the league context and the backtest, which
// the board doesn't show. They're listed by MLBAM ID, as the pipeline lists them.
// Durán debuted in 2026, so Lahman doesn't have him yet, and Abreu in 2023.
// Each is listed under the team they last batted for in 2026.
const SAMPLE: Snapshot = {
  schema_version: 16,
  ...NOBODY_FLAGGED,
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
    pre_abs_framing_factor: 0.73,
    replacement_runs_per_600_pa: 20,
    positional_adjustments: [
      { position: 'C', runs: 12.5 }, { position: '1B', runs: -12.5 }, { position: '2B', runs: 2.5 },
      { position: '3B', runs: 2.5 }, { position: 'SS', runs: 7.5 }, { position: 'LF', runs: -7.5 },
      { position: 'CF', runs: 2.5 }, { position: 'RF', runs: -7.5 }, { position: 'DH', runs: -17.5 },
    ],
  },
  upgrade_margin: 1,
  hitters: [
    {
      mlbam_id: 660710,
      contract: null,
      trade_report: null,
      statcast: null,
      upside_flags: [],
      lahman_id: null,
      name: 'Rodolfo Durán',
      position: 'C',
      team: 'SD',
      seasons: [
        { season: 2026, source: 'savant', g: 38, pa: 91, ab: 82, r: 8, h: 12, doubles: 4, triples: 0, hr: 3,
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
      contract: null,
      trade_report: null,
      statcast: null,
      upside_flags: [],
      lahman_id: 'abreuwi02',
      name: 'Wilyer Abreu',
      position: 'RF',
      team: 'BOS',
      seasons: [
        { season: 2023, source: 'lahman', g: 28, pa: 85, ab: 76, r: 10, h: 24, doubles: 6, triples: 0, hr: 2,
          rbi: 14, sb: 3, cs: 1, bb: 9, so: 23, ibb: 0, hbp: 0, sh: 0, sf: 0, gidp: 0, woba: 0.375 },
        { season: 2024, source: 'lahman', g: 132, pa: 447, ab: 399, r: 59, h: 101, doubles: 33, triples: 2, hr: 15,
          rbi: 58, sb: 8, cs: 3, bb: 40, so: 125, ibb: 0, hbp: 3, sh: 0, sf: 5, gidp: 7, woba: 0.335 },
        { season: 2025, source: 'lahman', g: 115, pa: 417, ab: 373, r: 53, h: 92, doubles: 17, triples: 0, hr: 22,
          rbi: 69, sb: 6, cs: 3, bb: 40, so: 101, ibb: 5, hbp: 0, sh: 1, sf: 3, gidp: 8, woba: 0.333 },
        { season: 2026, source: 'savant', g: 157, pa: 679, ab: 597, r: 81, h: 148, doubles: 38, triples: 4, hr: 24,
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
      contract: null,
      trade_report: null,
      statcast: null,
      upside_flags: [],
      lahman_id: 'abramcj01',
      name: 'CJ Abrams',
      position: 'SS',
      team: 'WSH',
      seasons: [
        { season: 2022, source: 'lahman', g: 90, pa: 302, ab: 284, r: 33, h: 70, doubles: 12, triples: 2, hr: 2,
          rbi: 21, sb: 7, cs: 4, bb: 5, so: 50, ibb: 0, hbp: 9, sh: 2, sf: 2, gidp: 5, woba: 0.267 },
        { season: 2023, source: 'lahman', g: 151, pa: 614, ab: 563, r: 83, h: 138, doubles: 28, triples: 6, hr: 18,
          rbi: 64, sb: 47, cs: 4, bb: 32, so: 118, ibb: 2, hbp: 13, sh: 3, sf: 3, gidp: 7, woba: 0.306 },
        { season: 2024, source: 'lahman', g: 138, pa: 602, ab: 541, r: 79, h: 133, doubles: 29, triples: 6, hr: 20,
          rbi: 65, sb: 31, cs: 12, bb: 40, so: 128, ibb: 3, hbp: 16, sh: 1, sf: 4, gidp: 4, woba: 0.322 },
        { season: 2025, source: 'lahman', g: 144, pa: 635, ab: 580, r: 92, h: 149, doubles: 35, triples: 5, hr: 19,
          rbi: 60, sb: 31, cs: 3, bb: 37, so: 125, ibb: 1, hbp: 14, sh: 1, sf: 3, gidp: 5, woba: 0.323 },
        { season: 2026, source: 'savant', g: 152, pa: 654, ab: 579, r: 93, h: 151, doubles: 30, triples: 4, hr: 33,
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
// 590.5 PA shows as 590. Position and team are each hitter's in 2026.
const WAR_2027 = '2027 Projected WAR (approx.)'
const TEAM = 'Team'
const SURPLUS_VALUE = 'Surplus value'
// Free agents are valued over the assumed contract length, three years by default.
const BREAK_EVEN = 'Break-even salary (3 years)'
// A dash, which a screen reader reads as None: the hitter has the other measure.
const NO_MEASURE = '—None'
const NO_CONTRACT = 'No contract on file'
// None of the three has a contract, so each has one cell across both value columns.
const UNVALUED = { [SURPLUS_VALUE]: NO_CONTRACT, [BREAK_EVEN]: NO_CONTRACT }
// The card's by-season table heads its column without a year.
const WAR_BY_SEASON = 'Projected WAR (approx.)'
// Percentiles among SAMPLE's two regulars (Abreu and Abrams; Durán had 91 PA in 2026):
// Abrams leads WAR (3.3 vs 2.9), batting (11.7 vs 9.6), baserunning (3.9 vs -0.5) → 75th;
// Abreu leads fielding (6.3 vs -9.5) → 75th; Durán is below both in WAR/batting (0th) and between
// them in baserunning (0.6) and fielding (-0.9) → 50th.
const DURAN_PCT = { 'Projected WAR (approx.)': '0', Batting: '0', Baserunning: '50', Fielding: '50' }
const ABREU_PCT = { 'Projected WAR (approx.)': '25', Batting: '25', Baserunning: '25', Fielding: '75' }
const ABRAMS_PCT = { 'Projected WAR (approx.)': '75', Batting: '75', Baserunning: '75', Fielding: '25' }
const DURAN_2027 = { Hitter: 'Rodolfo Durán', Shortlist: '', Position: 'C', [TEAM]: 'SD',
  [WAR_2027]: '0.8', ...UNVALUED, ...DURAN_PCT, Age: '29',
  Reliability: '0.27 Low', wOBA: '.293', PA: '246', AB: '220', R: '27', H: '48', '2B': '10', '3B': '1', HR: '8',
  RBI: '26', SB: '3', CS: '1', BB: '21', SO: '57' }
const ABREU_2027 = { Hitter: 'Wilyer Abreu', Shortlist: '', Position: 'RF', [TEAM]: 'BOS',
  [WAR_2027]: '2.9', ...UNVALUED, ...ABREU_PCT, Age: '28',
  Reliability: '0.84', wOBA: '.336', PA: '581', AB: '513', R: '72', H: '128', '2B': '31', '3B': '2', HR: '22',
  RBI: '74', SB: '8', CS: '4', BB: '59', SO: '132' }
const ABRAMS_2027 = { Hitter: 'CJ Abrams', Shortlist: '', Position: 'SS', [TEAM]: 'WSH',
  [WAR_2027]: '3.3', ...UNVALUED, ...ABRAMS_PCT, Age: '27',
  Reliability: '0.86', wOBA: '.340', PA: '590', AB: '527', R: '82', H: '136', '2B': '28', '3B': '4', HR: '23',
  RBI: '75', SB: '27', CS: '6', BB: '46', SO: '128' }

// A pool for SAMPLE with two of the club's positional needs: catcher, where it has no hitter,
// and right field. Abreu, a right fielder projected for 2.9, clears the club's best there by
// more than the upgrade margin, so he's a target. Durán, a catcher projected for 0.8, falls
// short of it.
const NEEDS: Pool = {
  positional_needs: [
    { position: 'C', club_best: 0, regulars_median: 1.25 },
    { position: 'RF', club_best: 1.1, regulars_median: 1.4 },
  ],
  targets: [677800],
}

test("the board opens with the needs guide for each of the club's positional needs, with its best there against the regulars' median", async () => {
  await openBoard(SAMPLE, NEEDS)
  const needs = screen.getByRole('table', {
    name: 'Needs guide for the Riverton Otters, by 2027 Projected WAR (approx.)',
  })

  // A median can fall halfway between two tenths. C's gap is 1.25 (1.3 to one decimal) and RF's is
  // 0.3, so C comes first.
  expect(
    rowsOf(needs).map((row) => ({
      Position: row.Position,
      "Club's best": row["Club's best"],
      "Regulars' median": row["Regulars' median"],
      'Short by': row['Short by'],
    })),
  ).toEqual([
    { Position: 'C', "Club's best": '0.0', "Regulars' median": '1.25', 'Short by': '1.3' },
    { Position: 'RF', "Club's best": '1.1', "Regulars' median": '1.4', 'Short by': '0.3' },
  ])
})

test("the board shows the club's payroll room and competitive window as figures with their sources' publishers and dates, each linking to its full entry after the board", async () => {
  const board = await openBoard(SAMPLE)
  const situation = screen.getByRole('region', { name: 'Where the Riverton Otters stand' })
  const details = screen.getByRole('region', { name: 'Where the Riverton Otters stand, in full' })

  // The full entries follow the board in the document.
  expect(board.compareDocumentPosition(details) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

  // Each figure shows its label, its prominent figure linked to its full entry's heading, and
  // its sources' publishers and dates without the full article headlines.
  expect(termsOf(situation)).toEqual({
    'Payroll room for 2027':
      '$42.5M Sources: Riverton Gazette, November 20, 2026; River Valley Sports, November 28, 2026.',
    'Competitive window, our reading':
      '2028–31 Sources: Riverton Gazette, September 30, 2026; River Valley Sports, August 14, 2026.',
  })
  const payrollLink = within(situation).getByRole('link', { name: '$42.5M' })
  const windowLink = within(situation).getByRole('link', { name: '2028–31' })
  expect(payrollLink.getAttribute('href')).toBe('#payroll-room')
  expect(windowLink.getAttribute('href')).toBe('#competitive-window')
  expect(within(situation).queryByRole('link', { name: 'Otters have room to add a bat' })).toBeNull()
  expect(within(situation).queryByRole('link', { name: 'Otters prospects on the doorstep' })).toBeNull()

  // Each link targets the heading of its full entry after the board.
  const payrollHeading = within(details).getByRole('heading', { level: 3, name: 'Payroll room for 2027' })
  const windowHeading = within(details).getByRole('heading', { level: 3, name: 'Competitive window' })
  expect(payrollHeading.id).toBe('payroll-room')
  expect(windowHeading.id).toBe('competitive-window')
})

test("the full entries after the board hold each figure's reason, how it's read, and every source's headline, publisher, date and link", async () => {
  await openBoard(SAMPLE)
  const details = screen.getByRole('region', { name: 'Where the Riverton Otters stand, in full' })

  // Payroll room: figure, reason and both linked reports from FAKE_CLUB.
  expect(details.textContent).toContain(
    '$42.5M. The Gazette reports the club will hold its payroll and spend what comes off the books, less the closer ' +
      'it signed before the lockout.',
  )
  expect(details.textContent).toContain(
    'Sources: Otters have room to add a bat (Riverton Gazette, November 20, 2026); Otters sign a closer ' +
      '(River Valley Sports, November 28, 2026).',
  )
  expect(within(details).getByRole('link', { name: 'Otters have room to add a bat' }).getAttribute('href')).toBe(
    'https://gazette.example/otters-room',
  )
  expect(within(details).getByRole('link', { name: 'Otters sign a closer' }).getAttribute('href')).toBe(
    'https://rivervalley.example/otters-closer',
  )

  // Competitive window: span, reading label, reason and both linked reports from FAKE_CLUB.
  expect(details.textContent).toContain(
    "2028–31, our reading of the club's public statements. Its best young hitters reach the majors in 2028, and " +
      'its ace is signed through 2031.',
  )
  expect(details.textContent).toContain(
    'Sources: Otters prospects on the doorstep (Riverton Gazette, September 30, 2026); Otters lock up their ace ' +
      '(River Valley Sports, August 14, 2026).',
  )
  expect(within(details).getByRole('link', { name: 'Otters prospects on the doorstep' }).getAttribute('href')).toBe(
    'https://gazette.example/otters-prospects',
  )
  expect(within(details).getByRole('link', { name: 'Otters lock up their ace' }).getAttribute('href')).toBe(
    'https://rivervalley.example/otters-ace',
  )
})

// The fake club, with a competitive window of one season. A club profile may have one: it's only
// rejected when it ends before it starts.
const ONE_SEASON_WINDOW: ClubProfile = {
  ...FAKE_CLUB,
  competitive_window: {
    ...FAKE_CLUB.competitive_window,
    first_season: 2028,
    last_season: 2028,
    reason: 'Its best young hitters reach the majors in 2028, and its ace is signed only through 2028.',
  },
}

test('the board names a competitive window of one season as that season alone, rather than a span of it', async () => {
  await openBoardFor(ONE_SEASON_WINDOW, SAMPLE)
  const situation = screen.getByRole('region', { name: 'Where the Riverton Otters stand' })
  const details = screen.getByRole('region', { name: 'Where the Riverton Otters stand, in full' })

  expect(within(situation).getByRole('link', { name: '2028' }).getAttribute('href')).toBe('#competitive-window')
  expect(details.textContent).toContain("2028, our reading of the club's public statements. ")
})

test('with no positional needs, the board says the club has none, rather than showing an empty table', async () => {
  await openBoard(SAMPLE)

  expect(screen.queryByRole('table', { name: /^Needs guide/ })).toBeNull()
  expect(screen.getByText('The Riverton Otters have no positional needs.')).toBeTruthy()
})

test('the board starts from the pool, its All hitters tab widens it and At a need narrows it with the other filters, a link carries them, and Clear filters turns them off but keeps the list', async () => {
  const { board, url } = await openBoardAt('/', SAMPLE, NEEDS)
  const radio = (name: RegExp) => screen.getByRole<HTMLInputElement>('radio', { name })
  const hitters = () => rowsOf(board).map((row) => row.Hitter)
  expect(hitters()).toEqual(['Wilyer Abreu'])
  expect(radio(/^Targets \(/).checked).toBe(true)

  fireEvent.click(radio(/^All hitters \(/))

  expect(hitters()).toEqual(['CJ Abrams', 'Wilyer Abreu', 'Rodolfo Durán'])
  // At a need is a Position choice (#181); choosing a position turns it off.
  choosePosition('At a need')
  expect(hitters()).toEqual(['Wilyer Abreu', 'Rodolfo Durán'])
  choosePosition('C')
  expect(hitters()).toEqual(['Rodolfo Durán'])
  choosePosition('At a need')
  expect(linkParams(url())).toEqual({ need: 'true', all: 'true' })

  const link = url()
  cleanup()
  const reopened = await openBoardAt(link, SAMPLE, NEEDS)

  expect(rowsOf(reopened.board).map((row) => row.Hitter)).toEqual(['Wilyer Abreu', 'Rodolfo Durán'])
  expect([radio(/^At a need \(/).checked, radio(/^All hitters \(/).checked]).toEqual([true, true])

  // The list is the title bar's to choose, so clearing the filters keeps it.
  fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))

  expect([radio(/^All \(/).checked, radio(/^All hitters \(/).checked]).toEqual([true, true])
  expect(rowsOf(reopened.board).map((row) => row.Hitter)).toEqual(['CJ Abrams', 'Wilyer Abreu', 'Rodolfo Durán'])
  expect(linkParams(reopened.url())).toEqual({ all: 'true' })

  fireEvent.click(radio(/^Targets \(/))

  expect(rowsOf(reopened.board).map((row) => row.Hitter)).toEqual(['Wilyer Abreu'])
  expect(linkParams(reopened.url())).toEqual({})
})

test("a link from before the board started from the pool, with pool=true, shows the pool without a notice", async () => {
  // pool=true asked for what the board now shows by default.
  const { board } = await openBoardAt('/?pool=true', SAMPLE, NEEDS)

  expect(rowsOf(board).map((row) => row.Hitter)).toEqual(['Wilyer Abreu'])
  expect(screen.queryByRole('alert')).toBeNull()
})

// SAMPLE's hitters with contracts: Abreu traded to the Yankees and under team control through
// 2029, Durán a free agent, and Abrams, no club's target, with none.
const CONTRACTED: Snapshot = {
  ...SAMPLE,
  hitters: SAMPLE.hitters.map((hitter) => {
    const contract = ({ 677800: teamControl('NYY', 2029), 660710: freeAgent() } as Record<number, Contract>)[
      hitter.mlbam_id
    ]
    return contract ? underContract(hitter, contract) : { ...hitter, contract: null }
  }),
}

test("Status's Free agents and Under contract list only the free agents or only the hitters under contract, a link carries them, and Clear filters turns them off", async () => {
  const { board, url } = await openBoardAt('/?all=true', CONTRACTED)
  const hitters = () => rowsOf(board).map((row) => row.Hitter)

  chooseStatus('Free agents (')
  expect(hitters()).toEqual(['Rodolfo Durán'])
  chooseStatus('Under contract')
  expect(hitters()).toEqual(['Wilyer Abreu'])
  expect(linkParams(url())).toEqual({ all: 'true', contract: 'under-contract' })

  const link = url()
  cleanup()
  const reopened = await openBoardAt(link, CONTRACTED)

  expect(rowsOf(reopened.board).map((row) => row.Hitter)).toEqual(['Wilyer Abreu'])
  expect(statusChosen()).toBe('Under contract (1)')

  fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))

  expect(statusChosen()).toBe('Any (3)')
  expect(linkParams(reopened.url())).toEqual({ all: 'true' })
})

// A trade report with two cited articles, for testing the board filter, row badge and player card.
const ABREU_TRADE_REPORT: TradeReport = {
  summary: 'New York has reportedly listened on trade offers for Abreu ahead of the lockout.',
  sources: [
    report('abreu-trade-talks'),
    {
      title: 'Outfield market notes',
      publisher: 'Example Sports',
      url: 'https://sports.example.com/outfield-notes',
      published: '2026-11-20',
    },
  ],
}

// CONTRACTED, with Abreu carrying a trade report and an additional under-contract hitter without
// one so filtering, composition, badges and player-card citations can all be checked together.
const MARKET_SNAPSHOT: Snapshot = {
  ...CONTRACTED,
  hitters: [
    ...CONTRACTED.hitters.map((hitter) =>
      hitter.mlbam_id === 677800 ? { ...hitter, trade_report: ABREU_TRADE_REPORT } : hitter,
    ),
    underContract(hitterLike(SAMPLE.hitters[2]!, { mlbam_id: 901, name: 'Quiet Star' }), teamControl('LAD', 2030)),
  ],
}

test("Status's Free agents & in trade talks narrows to free agents and targets in trade talks, In trade talks to the hitters under contract among them, a link reproduces each, and Clear filters resets it", async () => {
  const { board, url } = await openBoardAt('/?all=true', MARKET_SNAPSHOT)
  const hitters = () => rowsOf(board).map((row) => row.Hitter)

  expect(statusChosen()).toBe('Any (4)')
  expect(hitters()).toEqual(['CJ Abrams', 'Quiet Star', 'Wilyer Abreu', 'Rodolfo Durán'])

  // Matches the free agent (Durán) and the hitter with a trade report (Abreu), not Quiet Star or Abrams.
  chooseStatus('Free agents & in trade talks')
  expect(hitters()).toEqual(['Wilyer Abreu', 'Rodolfo Durán'])
  expect(linkParams(url())).toEqual({ all: 'true', market: 'true' })
  // Position offers only the positions with hitters left (#181).
  expect(positionOptions()).toEqual(['All (2)', 'C (1)', 'RF (1)'])

  // In trade talks: under contract and in the market, as links have written it.
  chooseStatus('In trade talks')
  expect(hitters()).toEqual(['Wilyer Abreu'])
  expect(linkParams(url())).toEqual({ all: 'true', market: 'true', contract: 'under-contract' })

  chooseStatus('Free agents (')
  expect(hitters()).toEqual(['Rodolfo Durán'])
  expect(linkParams(url())).toEqual({ all: 'true', contract: 'free-agent' })

  chooseStatus('In trade talks')
  const link = url()
  cleanup()
  const reopened = await openBoardAt(link, MARKET_SNAPSHOT)
  expect(rowsOf(reopened.board).map((row) => row.Hitter)).toEqual(['Wilyer Abreu'])
  expect(statusChosen()).toBe('In trade talks (1)')

  fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
  expect(statusChosen()).toBe('Any (4)')
  expect(linkParams(reopened.url())).toEqual({ all: 'true' })

  // An invalid market value in a link falls back to off with a notice.
  cleanup()
  await openBoardAt('/?market=nope', MARKET_SNAPSHOT)
  expect(statusChosen()).toBe('Any (4)')
  expect(screen.getByRole('alert').textContent).toBe(
    "This link had values the board can't use, so it's ignored them: market=nope.",
  )
})

test('a target with a trade report shows an In trade talks neutral badge stacked in the Team cell on normal and highlighted rows, in both views, without breaking team sort', async () => {
  const board = await openBoard(MARKET_SNAPSHOT)
  const rowOf = (table: HTMLElement, name: string) =>
    within(table).getByRole('rowheader', { name }).closest('tr')!

  // Abreu has a trade report; Quiet Star, Abrams and Durán do not.
  expect(Object.fromEntries(rowsOf(board).map((row) => [row.Hitter, row[TEAM]]))).toEqual({
    'CJ Abrams': 'WSH',
    'Quiet Star': 'LAD',
    'Wilyer Abreu': 'NYY In trade talks',
    'Rodolfo Durán': 'Free agent',
  })
  const abreuBadge = within(rowOf(board, 'Wilyer Abreu')).getByText('In trade talks')
  expect(abreuBadge.getAttribute('data-slot')).toBe('badge')
  expect(abreuBadge.getAttribute('data-variant')).toBe('neutral')
  expect(within(rowOf(board, 'Quiet Star')).queryByText('In trade talks')).toBeNull()
  expect(within(rowOf(board, 'Rodolfo Durán')).queryByText('In trade talks')).toBeNull()

  // Selecting Abreu highlights the row in club primary while keeping the neutral badge.
  fireEvent.click(within(board).getByRole('button', { name: 'Wilyer Abreu' }))
  expect(rowOf(board, 'Wilyer Abreu').className).toContain('bg-primary')
  expect(within(rowOf(board, 'Wilyer Abreu')).getByText('In trade talks').getAttribute('data-variant')).toBe('neutral')

  // Same badge in the 2026 season view.
  fireEvent.click(screen.getByRole('radio', { name: '2026 season' }))
  const season = screen.getByRole('table', { name: 'Hitters, 2026 season' })
  expect(within(rowOf(season, 'Wilyer Abreu')).getByText('In trade talks').getAttribute('data-variant')).toBe('neutral')

  // Sorting by Team still orders by team abbreviation (LAD, NYY, WSH, Free agent).
  fireEvent.click(within(within(season).getByRole('columnheader', { name: TEAM })).getByRole('button'))
  expect(rowsOf(season).map((row) => row.Hitter)).toEqual([
    'Quiet Star',
    'Wilyer Abreu',
    'CJ Abrams',
    'Rodolfo Durán',
  ])
})

test('the player card shows a Trade talks entry with summary and clickable dated citations when a hitter has a trade report, and omits it otherwise', async () => {
  const board = await openBoard(MARKET_SNAPSHOT)

  // Quiet Star has a contract but no trade report: no Trade talks entry.
  fireEvent.click(within(board).getByRole('button', { name: 'Quiet Star' }))
  expect(termsOf(cardContract())).not.toHaveProperty('Trade talks')

  // Abreu has a trade report with two cited sources: Trade talks appears inside ContractDetails.
  fireEvent.click(within(board).getByRole('button', { name: 'Wilyer Abreu' }))
  const contract = cardContract()
  expect(termsOf(contract)).toEqual({
    'Team as of the lockout': `NYY, from ${cited('nyy-roster')}`,
    Status: `Team control through 2029, from ${cited('avoids-arbitration')}`,
    'Trade talks':
      `New York has reportedly listened on trade offers for Abreu ahead of the lockout. ` +
      `From ${cited('abreu-trade-talks')}; Outfield market notes (Example Sports, November 20, 2026).`,
  })
  expect(within(contract).getByRole('link', { name: 'Report: abreu-trade-talks' }).getAttribute('href')).toBe(
    'https://news.example.com/abreu-trade-talks',
  )
  expect(within(contract).getByRole('link', { name: 'Outfield market notes' }).getAttribute('href')).toBe(
    'https://sports.example.com/outfield-notes',
  )
  expect(document.body.textContent).not.toMatch(/available|availability|gettable|bargain|trade candidate|rumor/i)
})

// SAMPLE's hitters and two more, projected through 2032 and valued at the default assumptions:
// $11.23M per Projected WAR (approx.), salary inflation and the discount rate both 5%, and a
// $780,000 minimum salary. Inflation and discounting cancel, so a season's market value,
// discounted to 2027, is its Projected WAR (approx.) × $11.23M. Worked out by hand:
// - Abreu, under team control through 2029 at 2.9 a season: 2027–29 are arbitration years 1–3,
//   paid 12, 19 and 32% of market value, so his surplus value is 2.9 × $11.23M × (0.88 + 0.81 +
//   0.68) = $77.18M.
// - Paid Hitter, $40M for 2027 at 1.0: 2027 is $11.23M − $40M. The club declines the $22M option
//   for 2028, worth $11.79M, and pays the $2M buyout, $1.90M in 2027's dollars. −$30.67M.
// - Durán, a free agent at 0.8: three seasons of 0.8 × $11.23M, discounted, are $26.952M, and
//   the three seasons' discount factors, 1 + 1/1.05 + 1/1.05², sum to 2.8594, so his break-even
//   salary is $9.43M a year.
// - Low Bid, a free agent at 0.0, is worth nothing, below the minimum salary.
// - Abrams has no contract.
const VALUED: Snapshot = (() => {
  const [duran, abreu, abrams] = SAMPLE.hitters
  return {
    ...SAMPLE,
    hitters: [
      { ...projectedThrough2032(duran!, [0.8]), contract: freeAgent() },
      { ...projectedThrough2032(abreu!, [2.9]), contract: teamControl('NYY', 2029) },
      abrams!,
      {
        ...projectedThrough2032(hitterLike(abrams!, { mlbam_id: 1, name: 'Paid Hitter' }), [1.0]),
        contract: guaranteed('NYY', [2027], 40_000_000),
      },
      { ...projectedThrough2032(hitterLike(duran!, { mlbam_id: 2, name: 'Low Bid' }), [0.0]), contract: freeAgent() },
    ],
  }
})()

test("the board values each hitter: surplus value under contract, a free agent's break-even salary, plainly when it's below the minimum salary, and no contract on file otherwise", async () => {
  const board = await openBoard(VALUED)

  expect(rowsOf(board).map((row) => [row.Hitter, row[SURPLUS_VALUE], row[BREAK_EVEN]])).toEqual([
    ['CJ Abrams', NO_CONTRACT, NO_CONTRACT],
    ['Wilyer Abreu', '$77.18M', NO_MEASURE],
    ['Paid Hitter', '−$30.67M', NO_MEASURE],
    ['Rodolfo Durán', NO_MEASURE, 'Up to $9.43M a year'],
    ['Low Bid', NO_MEASURE, 'Below the minimum salary'],
  ])

  fireEvent.click(screen.getByRole('radio', { name: '2026 season' }))

  // The same, beside each hitter's 2026 line.
  const season = screen.getByRole('table', { name: 'Hitters, 2026 season' })
  expect(rowsOf(season).map((row) => [row.Hitter, row[SURPLUS_VALUE], row[BREAK_EVEN]])).toEqual([
    ['CJ Abrams', NO_CONTRACT, NO_CONTRACT],
    ['Wilyer Abreu', '$77.18M', NO_MEASURE],
    ['Paid Hitter', '−$30.67M', NO_MEASURE],
    ['Rodolfo Durán', NO_MEASURE, 'Up to $9.43M a year'],
    ['Low Bid', NO_MEASURE, 'Below the minimum salary'],
  ])
})

test("a hitter with a contract outside the club's pool, another club's target, is valued too once the board lists all hitters", async () => {
  // Only Abreu is the club's target. Durán and Paid Hitter have contracts as other clubs' targets.
  const [, abreu] = VALUED.hitters
  const { board } = await openBoardAt('/?all=true', VALUED, { positional_needs: [], targets: [abreu!.mlbam_id] })

  expect(rowsOf(board).map((row) => [row.Hitter, row[SURPLUS_VALUE], row[BREAK_EVEN]])).toEqual([
    ['CJ Abrams', NO_CONTRACT, NO_CONTRACT],
    ['Wilyer Abreu', '$77.18M', NO_MEASURE],
    ['Paid Hitter', '−$30.67M', NO_MEASURE],
    ['Rodolfo Durán', NO_MEASURE, 'Up to $9.43M a year'],
    ['Low Bid', NO_MEASURE, 'Below the minimum salary'],
  ])
})

test('the board sorts by surplus value or by break-even salary, highest first, then lowest, with the hitters without it last', async () => {
  const board = await openBoard(VALUED)
  const sortBy = (name: string) =>
    fireEvent.click(within(within(board).getByRole('columnheader', { name })).getByRole('button'))
  const hitters = () => rowsOf(board).map((row) => row.Hitter)

  sortBy(SURPLUS_VALUE)

  expect(hitters()).toEqual(['Wilyer Abreu', 'Paid Hitter', 'CJ Abrams', 'Rodolfo Durán', 'Low Bid'])
  expect(screen.getByRole('status').textContent).toBe('Showing 5 of 5 targets, sorted by surplus value, highest first.')
  sortBy(SURPLUS_VALUE)
  expect(hitters()).toEqual(['Paid Hitter', 'Wilyer Abreu', 'CJ Abrams', 'Rodolfo Durán', 'Low Bid'])

  sortBy(BREAK_EVEN)

  expect(hitters()).toEqual(['Rodolfo Durán', 'Low Bid', 'CJ Abrams', 'Wilyer Abreu', 'Paid Hitter'])
  expect(screen.getByRole('status').textContent).toBe(
    'Showing 5 of 5 targets, sorted by break-even salary over 3 years, highest first.',
  )
  sortBy(BREAK_EVEN)
  expect(hitters()).toEqual(['Low Bid', 'Rodolfo Durán', 'CJ Abrams', 'Wilyer Abreu', 'Paid Hitter'])
})

test('the board ranks hitters by 2027 Projected WAR (approx.), highest first, with their projected lines', async () => {
  const board = await openBoard(SAMPLE)

  expect(rowsOf(board)).toEqual([ABRAMS_2027, ABREU_2027, DURAN_2027])
  expect(within(board).getByRole('columnheader', { name: WAR_2027 }).getAttribute('aria-sort')).toBe('descending')
})

test("each hitter's team comes right after their position, whichever season is shown", async () => {
  const projection = await openBoard(SAMPLE)
  expect(headersOf(projection).slice(0, 4)).toEqual(['Hitter', 'Shortlist', 'Position', TEAM])

  fireEvent.click(screen.getByRole('radio', { name: '2026 season' }))

  const season = screen.getByRole('table', { name: 'Hitters, 2026 season' })
  expect(headersOf(season).slice(0, 4)).toEqual(['Hitter', 'Shortlist', 'Position', TEAM])
})

test('the value columns and percentile group come right after 2027 Projected WAR (approx.) whichever season is shown, and wOBA comes right after Reliability in the projection, and first among the stats in the 2026 season', async () => {
  // Surplus value and break-even salary lead, where a laptop shows them, followed by the four
  // percentile columns under their group header, and wOBA leads the stats.
  const projection = await openBoard(SAMPLE)
  expect(headersOf(projection)).toEqual(['Hitter', 'Shortlist', 'Position', TEAM, WAR_2027, SURPLUS_VALUE,
    BREAK_EVEN, 'Projected WAR (approx.)', 'Batting', 'Baserunning', 'Fielding',
    'Age', 'Reliability', 'wOBA', 'PA', 'AB', 'R', 'H', '2B', '3B', 'HR', 'RBI', 'SB', 'CS', 'BB', 'SO'])

  fireEvent.click(screen.getByRole('radio', { name: '2026 season' }))

  const season = screen.getByRole('table', { name: 'Hitters, 2026 season' })
  expect(headersOf(season)).toEqual(['Hitter', 'Shortlist', 'Position', TEAM, WAR_2027, SURPLUS_VALUE, BREAK_EVEN,
    'Projected WAR (approx.)', 'Batting', 'Baserunning', 'Fielding',
    'wOBA', 'G', 'PA', 'AB', 'R', 'H', '2B', '3B', 'HR', 'RBI', 'SB', 'CS', 'BB', 'SO'])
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
const DURAN_2026 = { Hitter: 'Rodolfo Durán', Shortlist: '', Position: 'C', [TEAM]: 'SD',
  [WAR_2027]: '0.8', ...UNVALUED, ...DURAN_PCT, wOBA: '.236', G: '38',
  PA: '91', AB: '82', R: '8', H: '12', '2B': '4', '3B': '0', HR: '3', RBI: '8', SB: '0', CS: '0', BB: '7', SO: '24' }
const ABREU_2026 = { Hitter: 'Wilyer Abreu', Shortlist: '', Position: 'RF', [TEAM]: 'BOS',
  [WAR_2027]: '2.9', ...UNVALUED, ...ABREU_PCT, wOBA: '.335', G: '157',
  PA: '679', AB: '597', R: '81', H: '148', '2B': '38', '3B': '4', HR: '24', RBI: '76', SB: '8', CS: '4', BB: '71', SO: '141' }
const ABRAMS_2026 = { Hitter: 'CJ Abrams', Shortlist: '', Position: 'SS', [TEAM]: 'WSH',
  [WAR_2027]: '3.3', ...UNVALUED, ...ABRAMS_PCT, wOBA: '.357', G: '152',
  PA: '654', AB: '579', R: '93', H: '151', '2B': '30', '3B': '4', HR: '33', RBI: '106', SB: '34', CS: '6', BB: '57', SO: '158' }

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
  expect(screen.getByRole('status').textContent)
    .toBe('Showing 3 of 3 targets, sorted by Age in the 2027 projection, highest first.')
})

test("switching seasons doesn't re-sort by the other season's line of the same stat", async () => {
  const board = await openBoard(SAMPLE)
  // Abrams is projected for the most PA in 2027, but Abreu had the most in 2026.
  fireEvent.click(within(within(board).getByRole('columnheader', { name: 'PA' })).getByRole('button'))

  fireEvent.click(screen.getByRole('radio', { name: '2026 season' }))

  const season = screen.getByRole('table', { name: 'Hitters, 2026 season' })
  expect(rowsOf(season).map((row) => row.Hitter)).toEqual(['CJ Abrams', 'Wilyer Abreu', 'Rodolfo Durán'])
  expect(sortedColumns(season)).toEqual([])
  expect(screen.getByRole('status').textContent)
    .toBe('Showing 3 of 3 targets, sorted by PA in the 2027 projection, highest first.')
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
  expect(screen.getByRole('status').textContent).toBe('Showing 3 of 3 targets, sorted by name, A to Z.')

  fireEvent.click(within(hitter).getByRole('button'))

  expect(rowsOf(board).map((row) => row.Hitter)).toEqual(['Wilyer Abreu', 'Rodolfo Durán', 'CJ Abrams'])
  expect(screen.getByRole('status').textContent).toBe('Showing 3 of 3 targets, sorted by name, Z to A.')
})

test("a hitter with a contract shows their team as of the lockout, a free agent says so, and anyone else shows their 2026 team", async () => {
  const board = await openBoard(CONTRACTED)

  expect(Object.fromEntries(rowsOf(board).map((row) => [row.Hitter, row[TEAM]]))).toEqual({
    'CJ Abrams': 'WSH',
    'Wilyer Abreu': 'NYY',
    'Rodolfo Durán': 'Free agent',
  })
})

test("a hitter with no contract whom Savant has no 2026 team for says it's unknown, rather than leaving it blank", async () => {
  // Savant's baserunning file leaves out a hitter who never had a chance to run.
  const [duran] = SAMPLE.hitters
  const board = await openBoard({ ...SAMPLE, hitters: [{ ...duran!, team: null }] })

  expect(rowsOf(board).map((row) => row[TEAM])).toEqual(['Unknown'])
})

test("the club's own hitters are marked as ours, in words, by the club profile", async () => {
  // Every board test serves the fake club, so Abrams's WSH is just another team.
  const [duran, abreu, abrams] = SAMPLE.hitters
  const ours = { ...hitterLike(abreu!, { mlbam_id: 1, name: 'Our Hitter' }), team: FAKE_CLUB.abbreviation }
  const board = await openBoard({ ...SAMPLE, hitters: [ours, duran!, abreu!, abrams!] })

  expect(Object.fromEntries(rowsOf(board).map((row) => [row.Hitter, row[TEAM]]))).toEqual({
    'CJ Abrams': 'WSH',
    'Wilyer Abreu': 'BOS',
    'Our Hitter': 'RIV (ours)',
    'Rodolfo Durán': 'SD',
  })
})

test('the board sorts by team as it shows it, A to Z, then free agents, then hitters Savant has no team for, and back', async () => {
  const [duran, abreu, abrams] = CONTRACTED.hitters
  const unlisted = { ...hitterLike(abrams!, { mlbam_id: 1, name: 'Unlisted Hitter' }), team: null, contract: null }
  const tiger = { ...hitterLike(abrams!, { mlbam_id: 2, name: 'Ty Tiger' }), team: 'DET', contract: null }
  const board = await openBoard({ ...CONTRACTED, hitters: [unlisted, duran!, abreu!, abrams!, tiger] })
  const team = within(board).getByRole('columnheader', { name: TEAM })

  fireEvent.click(within(team).getByRole('button'))

  // DET, NYY, WSH, a free agent, and Unknown.
  expect(rowsOf(board).map((row) => row.Hitter))
    .toEqual(['Ty Tiger', 'Wilyer Abreu', 'CJ Abrams', 'Rodolfo Durán', 'Unlisted Hitter'])
  expect(team.getAttribute('aria-sort')).toBe('ascending')
  expect(screen.getByRole('status').textContent).toBe('Showing 5 of 5 targets, sorted by team, A to Z.')

  fireEvent.click(within(team).getByRole('button'))

  expect(rowsOf(board).map((row) => row.Hitter))
    .toEqual(['Unlisted Hitter', 'Rodolfo Durán', 'CJ Abrams', 'Wilyer Abreu', 'Ty Tiger'])
  expect(screen.getByRole('status').textContent).toBe('Showing 5 of 5 targets, sorted by team, Z to A.')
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
  expect(screen.getByRole('status').textContent).toBe('Showing 4 of 4 targets, sorted by position, C to DH.')

  fireEvent.click(within(position).getByRole('button'))

  expect(rowsOf(board).map((row) => row.Hitter))
    .toEqual(['Wilyer Abreu', 'CJ Abrams', 'Second Shortstop', 'Rodolfo Durán'])
  expect(screen.getByRole('status').textContent).toBe('Showing 4 of 4 targets, sorted by position, DH to C.')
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

test("the player card leads with name, subtitle, Pin, contract line, ledger and 2027 block, then Profile, Value by season, Contract and History, as a screen reader hears them", async () => {
  // Check the full reading order for all four contract kinds: guaranteed contract (with a trade
  // report), team control, free agent, and no contract on file.
  const cases: Array<{
    kind: string
    contract: Contract | null
    tradeReport?: TradeReport | null
    subtitle: string
    contractLine: string | null
    ledgerMilestones: string[]
    salary2027: string | null
    valueTableName: string
  }> = [
    {
      kind: 'guaranteed contract',
      contract: guaranteedWith('NYY', { seasons: [2027, 2028], dollars: 30_000_000 }),
      tradeReport: ABREU_TRADE_REPORT,
      subtitle: 'SS · NYY · age 27 in 2027',
      contractLine: 'Guaranteed contract through 2028 In trade talks',
      // 2027: MV 3.3 × $11.23M = $37.059M, Sal $30M; 2028: MV $37.059M (in 2027$), Sal $30M/1.05 = $28.5714M.
      // Totals: MV $74.12M, Sal $58.57M, SV $15.55M.
      ledgerMilestones: [
        'Surplus value, 2027–28, in 2027 dollars',
        'Market value$74.12M',
        'Salary Sourced−$58.57M',
        'Surplus value$15.55M',
      ],
      salary2027: 'Salary:$30.0M Sourced, Fits $42.5M payroll room',
      valueTableName: 'Surplus value by season',
    },
    {
      kind: 'team control',
      contract: teamControl('SEA', 2029),
      subtitle: 'SS · SEA · age 27 in 2027',
      contractLine: 'Team control through 2029',
      // 2027–29 are arb 1–3 (12/19/32%): MV 3 × 3.3 × $11.23M = $111.177M → $111.18M;
      // Sal 0.63 × 3.3 × $11.23M = $23.34717M → $23.35M; SV 2.37 × 3.3 × $11.23M = $87.82983M → $87.83M.
      // 2027 salary is 12% of $37.059M = $4.45M.
      ledgerMilestones: [
        'Surplus value, 2027–29, in 2027 dollars',
        'Market value$111.18M',
        'Salary Estimated−$23.35M',
        'Estimated: arbitration years 1–3 at 12, 19 and 32% of market value.',
        'Surplus value$87.83M',
      ],
      salary2027: 'Salary:$4.45M Estimated, Fits $42.5M payroll room',
      valueTableName: 'Surplus value by season',
    },
    {
      kind: 'free agent',
      contract: freeAgent(),
      subtitle: 'SS · Free agent · age 27 in 2027',
      contractLine: null,
      // MV 3 × 3.3 × $11.23M = $111.18M; break-even $111.177M / (1 + 1/1.05 + 1/1.05²) = $38.88M a year.
      ledgerMilestones: [
        'Break-even salary over 3 years, 2027–29',
        'Market value, in 2027 dollars$111.18M',
        'Break-even salaryUp to $38.88M a year',
        'The highest yearly salary at which their surplus value is zero over 3 years.',
      ],
      salary2027: 'Salary:At break-even Break-even, Fits $42.5M payroll room',
      valueTableName: 'Market value by season',
    },
    {
      kind: 'no contract',
      contract: null,
      subtitle: 'SS · WSH · age 27 in 2027',
      contractLine: null,
      ledgerMilestones: ['No contract on file'],
      salary2027: null,
      valueTableName: 'Projected WAR (approx.) by season',
    },
  ]

  for (const { kind, contract, tradeReport, subtitle, contractLine, ledgerMilestones, salary2027, valueTableName } of cases) {
    const base = abramsUnder(contract)
    const snapshot: Snapshot = tradeReport
      ? {
          ...base,
          hitters: base.hitters.map((hitter) => (hitter.mlbam_id === 682928 ? { ...hitter, trade_report: tradeReport } : hitter)),
        }
      : base
    await openBoard(snapshot)
    const card = screen.getByRole('region', { name: 'Player card' })
    const leadBox = card.firstElementChild as HTMLElement

    const heading = within(card).getByRole('heading', { level: 2, name: 'CJ Abrams' })
    const pin = within(card).getByRole('button', { name: 'Pin CJ Abrams' })
    const profileSection = within(card).getByRole('region', { name: 'Profile' })
    const valueSection = within(card).getByRole('region', { name: 'Value by season' })
    const contractSection = within(card).getByRole('region', { name: 'Contract' })
    const historySection = within(card).getByRole('region', { name: 'History' })
    const trend = within(historySection).getByRole('figure', { name: 'wOBA by season, then the 2027 projection' })
    const seasons = within(historySection).getByRole('table', { name: 'Seasons 2022–26 and 2027 projection' })

    // The lead holds no links, and Value by season holds the merged table.
    expect(within(leadBox).queryAllByRole('link'), kind).toEqual([])
    expect(within(valueSection).getByRole('table', { name: valueTableName }), kind).toBeTruthy()

    // Strict DOM / screen-reader reading order across every section in the card:
    // name → subtitle → Pin → Profile → Value by season → Contract → History (chart then seasons).
    const ordered = [
      heading,
      heading.nextElementSibling!,
      pin,
      profileSection,
      valueSection,
      contractSection,
      historySection,
      trend,
      seasons,
    ]
    for (let i = 1; i < ordered.length; i++) {
      expect(
        ordered[i - 1]!.compareDocumentPosition(ordered[i]!) & Node.DOCUMENT_POSITION_FOLLOWING,
        `${kind}: item ${i} follows item ${i - 1}`,
      ).toBeTruthy()
    }

    // What a screen reader hears (excluding aria-hidden visuals) follows the exact same order.
    const spoken = spokenText(card)
    const milestones = [
      'CJ Abrams',
      subtitle,
      'Pin',
      ...(contractLine ? [contractLine] : []),
      ...ledgerMilestones,
      '2027',
      ...(salary2027 ? [salary2027] : []),
      'Projected WAR (approx.):3.3 · 75th percentile among regulars',
      'Reliability:0.86',
      'Profile',
      'Percentiles among regulars (250+ PA in 2026)',
      'Value by season',
      'Contract',
      'History',
      'wOBA by season, then the 2027 projection',
      'Seasons 2022–26 and 2027 projection',
    ]
    let cursor = -1
    for (const phrase of milestones) {
      const at = spoken.indexOf(phrase, cursor + 1)
      expect(at, `${kind}: "${phrase}" after index ${cursor}`).toBeGreaterThan(cursor)
      cursor = at
    }
    if (salary2027 === null) {
      expect(leadBox.textContent).not.toContain('Salary:')
    }
    cleanup()
  }
})

test("the player card's lead handles one-season horizons, negative surplus, rounding notes, club's own hitters, free agents below minimum salary, and hitters who don't play 2027", async () => {
  // One-season guaranteed contract (2027 only, $20M, 3.3 WAR → MV $37.06M, Sal $20.0M, SV $17.06M):
  // horizon reads "2027", no rounding note since $37.06M − $20.0M = $17.06M, and RIV (ours) shows in subtitle.
  await openBoard(abramsUnder(guaranteedWith('RIV', { seasons: [2027], dollars: 20_000_000 })))
  let card = screen.getByRole('region', { name: 'Player card' })
  let lead = card.firstElementChild as HTMLElement
  expect(lead.textContent).toContain('SS · RIV (ours) · age 27 in 2027')
  expect(lead.textContent).toContain('Guaranteed contract through 2027')
  expect(lead.textContent).toContain('Surplus value, 2027, in 2027 dollars')
  expect(lead.textContent).toContain('Market value$37.06M')
  expect(lead.textContent).toContain('Salary Sourced−$20.0M')
  expect(lead.textContent).toContain('Surplus value$17.06M')
  expect(lead.textContent).not.toContain('The figures are rounded')
  expect(lead.textContent).toContain('Salary:$20.0M Sourced, Fits $42.5M payroll room')
  expect(within(lead).getAllByText('Sourced').map((badge) => badge.getAttribute('data-variant'))).toEqual([
    'neutral',
    'neutral',
  ])
  cleanup()

  // Rounding note: 3.3 WAR for 2027–28 on $25M/yr guaranteed.
  // MV: 2 × 3.3 × $11.23M = $74.118M → $74.12M.
  // Sal: $25M + $25M / 1.05 = $48.809524M → $48.81M.
  // SV: $74.118M − $48.809524M = $25.308476M → $25.31M ($74.12M − $48.81M = $25.31M, exact).
  // Try $26M/yr for 2027–29:
  // MV: 3 × 3.3 × $11.23M = $111.177M → $111.18M.
  // Sal: $26M × (1 + 1/1.05 + 1/1.05²) = $74.344671M → $74.34M.
  // SV: $111.177M − $74.344671M = $36.832329M → $36.83M, whereas $111.18M − $74.34M = $36.84M!
  await openBoard(abramsUnder(guaranteedWith('NYY', { seasons: [2027, 2028, 2029], dollars: 26_000_000 })))
  card = screen.getByRole('region', { name: 'Player card' })
  lead = card.firstElementChild as HTMLElement
  expect(lead.textContent).toContain('Market value$111.18M')
  expect(lead.textContent).toContain('Salary Sourced−$74.34M')
  expect(lead.textContent).toContain('Surplus value$36.83M')
  expect(lead.textContent).toContain('The figures are rounded, so they may not add up exactly.')
  cleanup()

  // Free agent worth 0.0 WAR: break-even salary is below the minimum salary, and payroll fit
  // counts the $780,000 minimum salary as their 2027 salary.
  await openBoard(abramsUnder(freeAgent(), [0.0]))
  fireEvent.click(screen.getByRole('button', { name: 'CJ Abrams' }))
  card = screen.getByRole('region', { name: 'Player card' })
  lead = card.firstElementChild as HTMLElement
  expect(lead.textContent).toContain('Break-even salary over 3 years, 2027–29')
  expect(lead.textContent).toContain('Market value, in 2027 dollars$0')
  expect(lead.textContent).toContain('Break-even salaryBelow the minimum salary')
  expect(lead.textContent).toContain('Salary:$780,000 Break-even, Fits $42.5M payroll room')
  expect(within(lead).getByText('Break-even').getAttribute('data-variant')).toBe('caution')
  cleanup()

  // Declined 2027 club option ($20M price, $3M buyout; 1.0 WAR worth $11.23M < $17M):
  // MV $0, Sal $3.0M, negative surplus −$3.0M, and 2027 salary says why they don't play 2027 with no fit.
  await openBoard(
    abramsUnder(
      guaranteedWith('NYY', {
        seasons: [],
        dollars: 0,
        options: [{ season: 2027, kind: 'club', price: 20_000_000, buyout: 3_000_000 }],
      }),
      [1.0],
    ),
  )
  fireEvent.click(screen.getByRole('button', { name: 'CJ Abrams' }))
  card = screen.getByRole('region', { name: 'Player card' })
  lead = card.firstElementChild as HTMLElement
  expect(lead.textContent).toContain('Market value$0')
  expect(lead.textContent).toContain('Salary Sourced−$3.0M')
  expect(lead.textContent).toContain('Surplus value−$3.0M')
  expect(lead.textContent).toContain("Salary:Doesn't play 2027: club option declined")
  expect(lead.textContent).not.toContain('payroll room')
  cleanup()

  // Opt-out after 2026 taken ($5M/yr, 3.3 WAR worth $37.06M > $5M): $0 surplus, doesn't play 2027.
  await openBoard(
    abramsUnder(guaranteedWith('NYY', { seasons: [2027, 2028], dollars: 5_000_000, optOutsAfter: [2026] })),
  )
  card = screen.getByRole('region', { name: 'Player card' })
  lead = card.firstElementChild as HTMLElement
  expect(lead.textContent).toContain('Surplus value$0')
  expect(lead.textContent).toContain("Salary:Doesn't play 2027: opt-out after 2026 taken")
  expect(lead.textContent).not.toContain('payroll room')
})

test("the player card shows the top-ranked hitter, with their 2027 Projected WAR (approx.) in the lead and the runs behind it and their hitting in Profile", async () => {
  await openBoard(SAMPLE)

  const card = screen.getByRole('region', { name: 'Player card' })
  expect(within(card).getByRole('heading', { level: 2 }).textContent).toBe('CJ Abrams')
  expect(card.textContent).toContain('SS · WSH · age 27 in 2027')
  expect(card.textContent).toContain('Projected WAR (approx.):3.3 · 75th percentile among regulars')
  expect(card.textContent).toContain('Reliability:0.86')
  // The pipeline's runs for Abrams: 32.2 in all, which at 9.82 runs per win is 3.3 wins. Each
  // is ranked against the two regulars, Abreu and Abrams himself. Durán had 91 PA in 2026.
  // Projected WAR (approx.) sits in the lead, not duplicated in the percentile table.
  const percentiles = within(card).getByRole('table', { name: 'Percentiles among regulars (250+ PA in 2026)' })
  expect(spokenRows(percentiles)).toEqual([
    'Value',
    'Batting, 11.7, 75th percentile',
    'Baserunning, 3.9, 75th percentile',
    'Fielding, -9.5, 25th percentile',
    'Position, 6.4',
    'Replacement, 19.7',
    'Hitting',
    'wOBA, .340, 75th percentile',
    'K%, 21.6%, 75th percentile',
    'BB%, 7.8%, 25th percentile',
    'ISO, .200, 75th percentile',
  ])
})

/** SAMPLE, with CJ Abrams, the top-ranked hitter and so the one on the player card, under
 * `contract`, and projected through the valuation horizon, or with none. `war` gives his
 * Projected WAR (approx.) for each season from 2027, as `projectedThrough2032` reads it. */
function abramsUnder(contract: Contract | null, war?: number[]): Snapshot {
  const under = (hitter: Hitter) => (contract ? underContract(hitter, contract, war) : { ...hitter, contract })
  return {
    ...SAMPLE,
    hitters: SAMPLE.hitters.map((hitter) => (hitter.mlbam_id === 682928 ? under(hitter) : hitter)),
  }
}

/** The contract on the player card. */
function cardContract() {
  return within(screen.getByRole('region', { name: 'Player card' })).getByRole('region', { name: 'Contract' })
}

/** The Value by season section on the player card. */
function cardValueBySeason() {
  return within(screen.getByRole('region', { name: 'Player card' })).getByRole('region', { name: 'Value by season' })
}

// How a citation of one of tests/contracts.ts's reports reads.
const cited = (slug: string) => `Report: ${slug} (The Daily Example, December 1, 2026)`

test("the player card shows a guaranteed contract: the team as of the lockout, its reports cited once, its seasons at one salary as one row badged as sourced, the options and the opt-outs", async () => {
  await openBoard(abramsUnder(guaranteed('NYY', [2027, 2028], 20_000_000, [2027])))
  const contract = cardContract()

  expect(termsOf(contract)).toEqual({
    'Team as of the lockout': `NYY, from ${cited('nyy-roster')}`,
    Status: `Guaranteed contract, from ${cited('signs-extension')}`,
    'Opt-outs': 'After 2027',
  })
  expect(rowsOf(within(contract).getByRole('table', { name: 'Guaranteed seasons and options' }))).toEqual([
    { Season: '2027–28', Salary: '$20.0M a year Sourced' },
    { Season: '2029', Salary: 'Club option: $22.0M, or a $2.0M buyout' },
  ])
  // The Status line cites the contract's report, and nothing else in the section does.
  const links = within(contract).getAllByRole('link', { name: 'Report: signs-extension' })
  expect(links.map((link) => link.getAttribute('href'))).toEqual(['https://news.example.com/signs-extension'])
})

test('the player card gives a guaranteed contract whose salary changes one row for each run of seasons at the same salary', async () => {
  // Made up: every contract on file counts its average annual value each season (ADR-0002),
  // so none has two salaries today. This one pays $10M for 2027 and 2028, $15M for 2029 and
  // $10M again for 2030, then has guaranteedPaying's club option on 2031: $22M, or a $2M buyout.
  await openBoard(
    abramsUnder(
      guaranteedPaying('NYY', [
        { season: 2027, dollars: 10_000_000 },
        { season: 2028, dollars: 10_000_000 },
        { season: 2029, dollars: 15_000_000 },
        { season: 2030, dollars: 10_000_000 },
      ]),
    ),
  )

  expect(rowsOf(within(cardContract()).getByRole('table', { name: 'Guaranteed seasons and options' }))).toEqual([
    { Season: '2027–28', Salary: '$10.0M a year Sourced' },
    { Season: '2029', Salary: '$15.0M a year Sourced' },
    { Season: '2030', Salary: '$10.0M a year Sourced' },
    { Season: '2031', Salary: 'Club option: $22.0M, or a $2.0M buyout' },
  ])
})

test('the player card shows team control as a report states it, and team control no report states badged as estimated, with its rule', async () => {
  await openBoard(abramsUnder(teamControl('SEA', 2029)))

  expect(termsOf(cardContract())).toEqual({
    'Team as of the lockout': `SEA, from ${cited('sea-roster')}`,
    Status: `Team control through 2029, from ${cited('avoids-arbitration')}`,
  })
  cleanup()

  await openBoard(abramsUnder(estimatedTeamControl('TEX', 2024)))

  expect(termsOf(cardContract())).toEqual({
    'Team as of the lockout': `TEX, from ${cited('tex-roster')}`,
    Status: 'Team control through 2030 Estimated: their MLB debut year, 2024, plus six, because no report states when it ends',
  })
  expect(within(cardContract()).getByText('Estimated').getAttribute('data-slot')).toBe('badge')
})

test("the player card shows a free agent, and says when a hitter has no contract because they aren't any club's target", async () => {
  await openBoard(abramsUnder(freeAgent()))

  expect(termsOf(cardContract())).toEqual({
    'Team as of the lockout': 'None',
    Status: `Free agent, from ${cited('elects-free-agency')}`,
  })
  cleanup()

  await openBoard(abramsUnder(null))

  expect(cardContract().textContent).toBe("ContractNo contract on file: they aren't any club's target.")
  // With no contract, Value by season shows only Projected WAR (approx.) by season, with no money columns.
  const valueSection = cardValueBySeason()
  expect(within(valueSection).queryByRole('table', { name: 'Surplus value by season' })).toBeNull()
  expect(within(valueSection).queryByRole('table', { name: 'Market value by season' })).toBeNull()
  expect(within(valueSection).getByRole('table', { name: 'Projected WAR (approx.) by season' })).toBeTruthy()
})

// The Value by season table's surplus column, which adds up to its Total row, whose label spans the rest.
const SURPLUS = "Surplus in 2027's dollars"
// The headings over the table's groups of seasons, as they head their groups of rows.
const groupHeadings = (table: HTMLElement) =>
  [...table.querySelectorAll('th[scope="rowgroup"]')].map((heading) => heading.textContent)

test('Value by season merges Projected WAR (approx.) with estimated team control, shows second-line details, marks unvalued seasons as Not valued, and ends with Total', async () => {
  // Abrams under team control through 2030, his debut year, 2024, plus six: pre-arbitration in
  // 2027, then arbitration years 1–3. He falls from 3.3 to nothing by 2030; 2031–32 are outside
  // the valuation horizon. At the default assumptions ($11.23M/WAR, 5% inflation & discount, $780k min):
  // - 2027: 3.3 × $11.23M = $37.059M, paid $780,000 min → $36.279M.
  // - 2028: 2.9 × $11.23M × 1.05 = $34.19535M, paid 12% = $4.103442M → $30.091908M ($28.65896M in 2027$).
  // - 2029: 2.0 × $11.23M × 1.05² = $24.76215M, paid 19% = $4.7048085M → $20.0573415M ($18.1926M in 2027$).
  // - 2030: 0.0 WAR → $0, floored at 2030 min $902,947.50 → −$902,947.50 (−$780,000 in 2027$).
  // Total: $82.35056M → $82.35M.
  await openBoard(abramsUnder(estimatedTeamControl('TEX', 2024), [3.3, 2.9, 2.0, 0.0]))
  const valueSection = cardValueBySeason()

  expect(within(valueSection).getByRole('heading', { level: 3 }).textContent).toBe('Value by season')
  const horizon = within(valueSection).getByText(/^Valued /)
  expect(horizon.textContent).toBe('Valued 2027–30, through the end of team control Estimated')
  expect(within(horizon).getByText('Estimated').getAttribute('data-slot')).toBe('badge')

  const table = within(valueSection).getByRole('table', { name: 'Surplus value by season' })
  const rows = rowsOf(table)
  expect(rows.find((row) => row.Season === '2027')).toEqual({
    Season: '2027', [WAR_BY_SEASON]: '3.3', 'Market value': '$37.06M', Salary: '$780,000', [SURPLUS]: '$36.28M',
  })
  expect(rows.find((row) => row.Season === '2028')).toEqual({
    Season: '2028', [WAR_BY_SEASON]: '2.9', 'Market value': '$34.2M', Salary: '$4.1M', [SURPLUS]: '$28.66M',
  })
  expect(rows.find((row) => row.Season === '2029')).toEqual({
    Season: '2029', [WAR_BY_SEASON]: '2.0', 'Market value': '$24.76M', Salary: '$4.7M', [SURPLUS]: '$18.19M',
  })
  expect(rows.find((row) => row.Season === '2030')).toEqual({
    Season: '2030', [WAR_BY_SEASON]: '0.0', 'Market value': '$0', Salary: '$902,948', [SURPLUS]: '−$780,000',
  })
  expect(rows.find((row) => row.Season === 'Total')?.[SURPLUS]).toBe('$82.35M')

  // Second lines carry the basis badge, rule, and nominal surplus for post-2027 seasons.
  expect(table.textContent).toContain('Estimated Pre-arbitration: the minimum salary')
  expect(table.textContent).toContain("Estimated Arbitration year 1: 12% of market value · $30.09M in 2028's dollars")
  expect(table.textContent).toContain("Estimated Arbitration year 2: 19% of market value · $20.06M in 2029's dollars")
  expect(table.textContent).toContain("Estimated Arbitration year 3: the minimum salary · −$902,948 in 2030's dollars")

  // Seasons outside the valuation horizon (2031–32) show a dash and read "Not valued".
  expect(shownRows(table)).toContain('2031, 0.0, —, —, —')
  expect(spokenRows(table)).toContain('2031, 0.0, Not valued, Not valued, Not valued')
  expect(shownRows(table)).toContain('2032, 0.0, —, —, —')
  expect(spokenRows(table)).toContain('2032, 0.0, Not valued, Not valued, Not valued')

  // Bar lengths scale proportionally to the hitter's best season (3.3 WAR → full 1.5rem; 0.0 → 0rem).
  const bars = [...table.querySelectorAll<SVGElement>('tbody svg')].map((svg) => svg.style.width)
  expect(bars[0]).toBe('1.5rem')
  expect(parseFloat(bars[1]!)).toBeCloseTo((2.9 / 3.3) * 1.5, 3)
  expect(bars[3]).toBe('0rem')
})

test("Value by season heads the seasons in the club's competitive window, and those before and after it, in words rather than color", async () => {
  await openBoard(abramsUnder(teamControl('SEA', 2032)))
  const table = within(cardValueBySeason()).getByRole('table', { name: 'Surplus value by season' })

  expect(groupHeadings(table)).toEqual([
    'Before the competitive window',
    'In the competitive window, 2028–31',
    'After the competitive window',
  ])
  expect(rowsOf(table).filter((row) => /^\d{4}$/.test(row.Season ?? '')).map((row) => row.Season)).toEqual([
    '2027', '2028', '2029', '2030', '2031', '2032',
  ])
})

test('Value by season heads a competitive window of one season with that season alone, rather than a span of it', async () => {
  await openBoardFor(ONE_SEASON_WINDOW, abramsUnder(teamControl('SEA', 2032)))
  const table = within(cardValueBySeason()).getByRole('table', { name: 'Surplus value by season' })

  expect(groupHeadings(table)).toEqual([
    'Before the competitive window',
    'In the competitive window, 2028',
    'After the competitive window',
  ])
})

test("Value by season of a guaranteed contract badges each sourced salary and puts a declined club option's buyout and decision on its second line", async () => {
  // Abrams at 1.0 Projected WAR (approx.) a season on $40M for 2027, with a $22M club option for
  // 2028 and a $2M buyout: 2027 surplus −$28.77M, 2028 buyout −$1.905M in 2027$ → −$30.67M.
  await openBoard(abramsUnder(guaranteed('NYY', [2027], 40_000_000), [1.0]))
  fireEvent.click(screen.getByRole('button', { name: 'CJ Abrams' }))
  const valueSection = cardValueBySeason()

  expect(within(valueSection).getByText(/^Valued /).textContent).toBe('Valued 2027–28, through the end of the contract')
  const table = within(valueSection).getByRole('table', { name: 'Surplus value by season' })
  const rows = rowsOf(table)
  expect(rows.find((row) => row.Season === '2027')).toEqual({
    Season: '2027', [WAR_BY_SEASON]: '1.0', 'Market value': '$11.23M', Salary: '$40.0M', [SURPLUS]: '−$28.77M',
  })
  expect(rows.find((row) => row.Season === '2028')).toEqual({
    Season: '2028', [WAR_BY_SEASON]: '1.0', 'Market value': '$11.79M', Salary: '$2.0M', [SURPLUS]: '−$1.9M',
  })
  expect(rows.find((row) => row.Season === 'Total')?.[SURPLUS]).toBe('−$30.67M')
  expect(within(table).getAllByText('Sourced').map((badge) => badge.getAttribute('data-variant'))).toEqual([
    'neutral',
    'neutral',
  ])
  expect(table.textContent).toContain(
    "Sourced Buyout · Market value not counted · Club option declined: market value is below the price minus the buyout. The $2.0M buyout counts. · −$2.0M in 2028's dollars",
  )
  // Seasons after the declined option (2029–32) still show as projected, marked Not valued.
  expect(spokenRows(table)).toContain('2029, 1.0, Not valued, Not valued, Not valued')
})

test('a contract longer than the valuation horizon says Value by season stops at six seasons, and when the contract ends', async () => {
  await openBoard(abramsUnder(guaranteed('NYY', [2027, 2028, 2029, 2030, 2031, 2032, 2033, 2034])))
  const valueSection = cardValueBySeason()

  expect(within(valueSection).getByText(/^Valued /).textContent).toBe(
    'Valued 2027–32, the most the valuation covers; the contract runs through 2035',
  )
  const table = within(valueSection).getByRole('table', { name: 'Surplus value by season' })
  expect(rowsOf(table).filter((row) => /^\d{4}$/.test(row.Season ?? '')).at(-1)?.Season).toBe('2032')
})

test('Value by season names a valuation horizon of one season as that season alone, rather than a span of it', async () => {
  await openBoard(abramsUnder(guaranteedWith('NYY', { seasons: [2027], dollars: 20_000_000 })))

  expect(within(cardValueBySeason()).getByText(/^Valued /).textContent).toBe('Valued 2027, through the end of the contract')
})

test("under the seasons it covers, Value by season says the hitter's team would want about their surplus value back in a trade, which a free agent doesn't", async () => {
  await openBoard(abramsUnder(teamControl('WSH', 2030)))
  const sentence =
    'Surplus value is what a hitter is worth over their salary to any team, their own included, so their team ' +
    'would want about as much back in a trade.'

  expect(within(cardValueBySeason()).getByText(/^Valued /).nextElementSibling?.textContent).toBe(sentence)
  cleanup()

  await openBoard(abramsUnder(freeAgent()))
  expect(within(screen.getByRole('region', { name: 'Player card' })).queryByText(sentence)).toBeNull()
})

test("Value by season gives every option rule decision, and why, on that season's second line: club, player, mutual and vesting options, and opt-outs", async () => {
  const on2028 = (option: Omit<ContractOption, 'season'>) =>
    guaranteedWith('NYY', { seasons: [2027], dollars: 10_000_000, options: [{ season: 2028, ...option }] })
  const cases: Array<[Contract, string]> = [
    [on2028({ kind: 'club', price: 8_000_000, buyout: 1_000_000 }),
      'Club option exercised: market value is above the price minus the buyout.'],
    [on2028({ kind: 'club', price: 15_000_000, buyout: 0 }),
      'Club option declined: market value is below the price.'],
    [on2028({ kind: 'player', price: 15_000_000, buyout: 0 }),
      'Player option exercised: the price is above market value.'],
    [on2028({ kind: 'player', price: 10_000_000, buyout: 0 }),
      'Player option declined: market value is above the price.'],
    [on2028({ kind: 'mutual', price: 10_000_000, buyout: 500_000 }),
      'Mutual option declined: a mutual option is always declined, since both sides would have to want it. ' +
        'The $500,000 buyout counts.'],
    [on2028({ kind: 'vesting', price: 15_000_000, buyout: 1_000_000 }),
      'Vesting option, counted as a club option, declined: market value is below the price minus the buyout. ' +
        'The $1.0M buyout counts.'],
    [guaranteedWith('NYY', { seasons: [2027, 2028], dollars: 5_000_000, optOutsAfter: [2027] }),
      'Opt-out after 2027 taken: market value is above the 2028 salary. Nothing is owed.'],
    [guaranteedWith('NYY', { seasons: [2027, 2028], dollars: 20_000_000, optOutsAfter: [2027] }),
      'Opt-out after 2027 not taken: the 2028 salary is above market value.'],
  ]

  for (const [contract, decision] of cases) {
    await openBoard(abramsUnder(contract, [1.0]))
    fireEvent.click(screen.getByRole('button', { name: 'CJ Abrams' }))
    const table = within(cardValueBySeason()).getByRole('table', { name: 'Surplus value by season' })

    expect(table.textContent).toContain(decision)
    cleanup()
  }
})

test("an exercised option's second line says Option price, as a declined one's says Buyout", async () => {
  await openBoard(abramsUnder(guaranteedWith('NYY', {
    seasons: [2027], dollars: 10_000_000, options: [{ season: 2028, kind: 'club', price: 8_000_000, buyout: 1_000_000 }],
  }), [1.0]))
  fireEvent.click(screen.getByRole('button', { name: 'CJ Abrams' }))
  const table = within(cardValueBySeason()).getByRole('table', { name: 'Surplus value by season' })

  expect(rowsOf(table).find((row) => row.Season === '2028')?.Salary).toBe('$8.0M')
  expect(table.textContent).toContain('Sourced Option price')
})

test('a season he leaves with nothing owed, by a declined option without a buyout or an opt-out, says so on its second line', async () => {
  const contracts = [
    guaranteedWith('NYY', {
      seasons: [2027], dollars: 10_000_000, options: [{ season: 2028, kind: 'club', price: 15_000_000, buyout: 0 }],
    }),
    guaranteedWith('NYY', { seasons: [2027, 2028], dollars: 5_000_000, optOutsAfter: [2027] }),
  ]

  for (const contract of contracts) {
    await openBoard(abramsUnder(contract, [1.0]))
    fireEvent.click(screen.getByRole('button', { name: 'CJ Abrams' }))
    const table = within(cardValueBySeason()).getByRole('table', { name: 'Surplus value by season' })

    expect(rowsOf(table).find((row) => row.Season === '2028')).toEqual({
      Season: '2028', [WAR_BY_SEASON]: '1.0', 'Market value': '$11.79M', Salary: '$0', [SURPLUS]: '$0',
    })
    expect(table.textContent).toContain("Nothing owed · Market value not counted")
    cleanup()
  }
})

test("a free agent's Value by season table shows three columns with unvalued seasons past the contract length, without restating break-even salary", async () => {
  await openBoard(abramsUnder(freeAgent(), [3.3]))
  const valueSection = cardValueBySeason()
  const table = within(valueSection).getByRole('table', { name: 'Market value by season' })

  expect(groupHeadings(table)).toEqual([
    'Before the competitive window',
    'In the competitive window, 2028–31',
    'After the competitive window',
  ])
  expect(shownRows(table)).toEqual([
    `Season, ${WAR_BY_SEASON}, Market value`,
    'Before the competitive window',
    '2027, 3.3, $37.06M',
    'In the competitive window, 2028–31',
    '2028, 3.3, $38.91M',
    '2029, 3.3, $40.86M',
    '2030, 3.3, —',
    '2031, 3.3, —',
    'After the competitive window',
    '2032, 3.3, —',
  ])
  expect(spokenRows(table)).toContain('2030, 3.3, Not valued')
  // Break-even salary is in the lead and not repeated under the table.
  expect(valueSection.textContent).not.toContain('Break-even salary over')
})

test("the player card lists the hitter's last five seasons, then their 2027 projection", async () => {
  await openBoard(SAMPLE)

  const card = screen.getByRole('region', { name: 'Player card' })
  expect(rowsOf(within(card).getByRole('table', { name: 'Seasons 2022–26 and 2027 projection' }))).toEqual([
    { Season: '2022', PA: '302', HR: '2', SB: '7', BB: '5', SO: '50', wOBA: '.267' },
    { Season: '2023', PA: '614', HR: '18', SB: '47', BB: '32', SO: '118', wOBA: '.306' },
    { Season: '2024', PA: '602', HR: '20', SB: '31', BB: '40', SO: '128', wOBA: '.322' },
    { Season: '2025', PA: '635', HR: '19', SB: '31', BB: '37', SO: '125', wOBA: '.323' },
    { Season: '2026', PA: '654', HR: '33', SB: '34', BB: '57', SO: '158', wOBA: '.357' },
    { Season: '2027', PA: '590', HR: '23', SB: '27', BB: '46', SO: '128', wOBA: '.340' },
  ])
})

test('the player card lists only the seasons the hitter played', async () => {
  const [, abreu, abrams] = SAMPLE.hitters
  const seasons = () =>
    rowsOf(
      within(screen.getByRole('region', { name: 'Player card' })).getByRole('table', {
        name: 'Seasons 2022–26 and 2027 projection',
      }),
    ).map(({ Season }) => Season)

  // Abreu debuted in 2023.
  const board = await openBoard(SAMPLE)
  fireEvent.click(within(board).getByRole('button', { name: 'Wilyer Abreu' }))
  expect(seasons()).toEqual(['2023', '2024', '2025', '2026', '2027'])
  cleanup()

  // Out for 2023 and for 2026, as after two surgeries. He's top-ranked, so he's on the card.
  await openBoard({
    ...SAMPLE,
    hitters: [abreu!, { ...abrams!, seasons: abrams!.seasons.filter((s) => s.season !== 2023 && s.season !== 2026) }],
  })
  expect(seasons()).toEqual(['2022', '2024', '2025', '2027'])
})

test('every hitter with a contract in the committed snapshot is valued at the default assumptions, and market value minus salary equals surplus value', () => {
  // The valuation stops at a contract it can't value, rather than value it as zero, and that would
  // take the board down, so CI finds it first. Each surplus-value ledger's totals must subtract to
  // its surplus value before rounding, for every committed club's defaults as well.
  const contracted = committedSnapshot.hitters.filter((hitter) => hitter.contract !== null)
  const unvalued: string[] = []
  const ledgerMismatches: string[] = []
  for (const hitter of contracted) {
    try {
      const valued = valuationOf(hitter, DEFAULT_VALUATION)
      if (valued?.measure === 'surplus value' && Math.abs(valued.marketValue - valued.salary - valued.surplusValue) > 1e-6) {
        ledgerMismatches.push(`${hitter.name}: ${valued.marketValue} - ${valued.salary} != ${valued.surplusValue}`)
      }
    } catch (error) {
      unvalued.push(`${hitter.name}: ${(error as Error).message}`)
    }
  }

  expect(contracted.length).toBeGreaterThan(0)
  expect(unvalued).toEqual([])
  expect(ledgerMismatches).toEqual([])
})

test('the committed snapshot covers the seasons the player card shows, and no others', () => {
  // The pipeline decides which seasons the snapshot covers, and the card which it shows, each by its SEASONS_SHOWN.
  const { season, league } = committedSnapshot
  expect(league.map((context) => context.season)).toEqual(
    Array.from({ length: SEASONS_SHOWN }, (_, i) => firstSeasonShown(season) + i),
  )
})

test('the player card charts the trend in wOBA, with caption without reliability and a screen-reader list of values', async () => {
  const board = await openBoard(SAMPLE)

  const card = () => screen.getByRole('region', { name: 'Player card' })
  within(card()).getByRole('figure', { name: 'wOBA by season, then the 2027 projection' })
  within(card()).getByRole('img', {
    name:
      'wOBA by season for CJ Abrams: 2022, .267; 2023, .306; 2024, .322; 2025, .323; 2026, .357; ' +
      'then the 2027 projection, .340, at reliability 0.86.',
  })

  // Reliability is in the 2027 block (badged Low when low); the chart caption stays concise.
  fireEvent.click(within(board).getByRole('button', { name: 'Rodolfo Durán' }))
  within(card()).getByRole('figure', { name: 'wOBA by season, then the 2027 projection' })
  within(card()).getByRole('img', {
    name: 'wOBA by season for Rodolfo Durán: 2026, .236; then the 2027 projection, .293, at reliability 0.27, which is low.',
  })
})

test("the trend is drawn in the data palette's first color, with the projection's point left open", async () => {
  await openBoard(SAMPLE)

  const card = screen.getByRole('region', { name: 'Player card' })
  const chart = within(card).getByRole('img', { name: /^wOBA by season/ })
  // data-1, Okabe and Ito's blue, on the white page.
  expect(hex(getComputedStyle(chart.querySelector('path')!).stroke)).toBe('#0072B2')
  expect(
    [...chart.querySelectorAll('circle')].map((point) => {
      const { stroke, fill } = getComputedStyle(point)
      return `${point.querySelector('title')?.textContent}: ${hex(stroke)} around ${hex(fill)}`
    }),
  ).toEqual([
    '2022, .267: #0072B2 around #0072B2',
    '2023, .306: #0072B2 around #0072B2',
    '2024, .322: #0072B2 around #0072B2',
    '2025, .323: #0072B2 around #0072B2',
    '2026, .357: #0072B2 around #0072B2',
    '2027 projection, .340: #0072B2 around #FFFFFF',
  ])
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
  const rows = rowsOf(within(card).getByRole('table', { name: 'Projected WAR (approx.) by season' }))
  expect(rows.filter((row) => /^\d{4}$/.test(row.Season ?? ''))).toEqual([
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
  expect(card.textContent).toContain('C · SD · age 29 in 2027')
  expect(card.textContent).toContain('Reliability:0.27 Low')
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

// The column headers come before the hitters, each a Tab stop of its own, so Skip to hitters, at
// the end of the board's title bar, takes the keyboard past them.
test("Tab moves from the top of the page through the figures, the assumptions summary, the seven filters, the board's title bar and Skip to hitters", async () => {
  await openBoard(SAMPLE)
  const boardNav = within(screen.getByRole('navigation', { name: 'Site' })).getByRole('link', { name: 'Board' })
  boardNav.focus()

  const visited = [focusedControl()]
  for (let i = 0; i < 18; i++) {
    tab()
    visited.push(focusedControl())
  }

  // With no filter set, Clear filters isn't there (#181). The title bar's list, Compare the
  // shortlist and the season shown come before Skip to hitters and the first column header.
  expect(visited).toEqual([
    'Board',
    'Methodology',
    'Data & Sources',
    '$42.5M',
    '2028–31',
    'Assumptions',
    'Search by name',
    'All (3)',
    'Status',
    'Flagged',
    'Fits payroll room ($42.5M)',
    'Minimum age in 2027',
    'Maximum age in 2027',
    'Minimum 2026 PA',
    'Targets (3)',
    'Compare the shortlist',
    '2027 projection',
    'Skip to hitters',
    'Hitter',
  ])
})

test('with no filter set, Tab from the last filter crosses the title bar, and Skip to hitters then Enter reach the hitter on the player card', async () => {
  const board = await openBoard(SAMPLE)
  screen.getByRole('spinbutton', { name: 'Minimum 2026 PA' }).focus()

  const visited = [1, 2, 3, 4].map(() => {
    tab()
    return focusedControl()
  })
  expect(visited).toEqual(['Targets (3)', 'Compare the shortlist', '2027 projection', 'Skip to hitters'])
  follow()

  expect(document.activeElement).toBe(within(board).getByRole('button', { name: 'CJ Abrams' }))
})

test('with a filter set, Tab from the last filter goes through Clear filters and the title bar to Skip to hitters, and on to the hitter on the player card', async () => {
  const board = await openBoard(SAMPLE)
  // Durán had 91 PA in 2026, so this leaves Abrams and Abreu. Abreu is chosen, not top.
  enter('Minimum 2026 PA', '250')
  fireEvent.click(within(board).getByRole('button', { name: 'Wilyer Abreu' }))
  screen.getByRole('spinbutton', { name: 'Minimum 2026 PA' }).focus()

  const visited = [1, 2, 3, 4, 5].map(() => {
    tab()
    return focusedControl()
  })
  expect(visited).toEqual(['Clear filters', 'Targets (3)', 'Compare the shortlist', '2027 projection', 'Skip to hitters'])
  follow()

  expect(document.activeElement).toBe(within(board).getByRole('button', { name: 'Wilyer Abreu' }))
})

// A keyboard user pins hitters on the board, and Compare the shortlist, before the column headers,
// is back past every one of them, so the link comes again after the board.
test('from the hitter on the player card, two Tabs, past their pin, reach Compare the shortlist', async () => {
  const board = await openBoard(SAMPLE)
  fireEvent.click(within(board).getByRole('button', { name: 'Wilyer Abreu' }))
  within(board).getByRole('button', { name: 'Wilyer Abreu' }).focus()

  tab()
  expect(document.activeElement).toBe(within(board).getByRole('button', { name: 'Pin Wilyer Abreu' }))
  tab()

  expect(focusedName()).toBe('Compare the shortlist')
})

test('Tab moves from the board hitter to the second Compare the shortlist, then through the player card in reading order (Pin, then contract citations)', async () => {
  // Abrams on a guaranteed contract with a trade report: the lead, Profile and Value by season
  // have no links, so Tab hits Pin first inside the card, then Contract's citations (team, status,
  // trade talks), then leaves the card for the full club-situation entries.
  const base = abramsUnder(guaranteed('NYY', [2027, 2028], 20_000_000))
  const snapshot: Snapshot = {
    ...base,
    hitters: base.hitters.map((hitter) =>
      hitter.mlbam_id === 682928 ? { ...hitter, trade_report: ABREU_TRADE_REPORT } : hitter,
    ),
  }
  const board = await openBoard(snapshot)
  within(board).getByRole('button', { name: 'CJ Abrams' }).focus()

  const visited: Array<string | null | undefined> = []
  for (let i = 0; i < 8; i++) {
    tab()
    const active = document.activeElement
    visited.push(active?.getAttribute('aria-label') ?? active?.textContent?.trim())
  }

  expect(visited).toEqual([
    'Pin CJ Abrams',
    'Compare the shortlist',
    'Pin CJ Abrams',
    'Report: nyy-roster',
    'Report: signs-extension',
    'Report: abreu-trade-talks',
    'Outfield market notes',
    'Otters have room to add a bat',
  ])
  cleanup()

  // With no contract, Pin is the only Tab stop inside the card.
  const noContractBoard = await openBoard(SAMPLE)
  within(noContractBoard).getByRole('button', { name: 'CJ Abrams' }).focus()

  const visitedNoContract: Array<string | null | undefined> = []
  for (let i = 0; i < 4; i++) {
    tab()
    const active = document.activeElement
    visitedNoContract.push(active?.getAttribute('aria-label') ?? active?.textContent?.trim())
  }
  expect(visitedNoContract).toEqual([
    'Pin CJ Abrams',
    'Compare the shortlist',
    'Pin CJ Abrams',
    'Otters have room to add a bat',
  ])
})

test('the Compare the shortlist after the board links where the first does', async () => {
  // Sorted by name, showing the 2026 season and with an assumption changed, which the comparison
  // carries along with the shortlist and the hitters chosen to compare.
  const { board } = await openBoardAt('/?sort=name&order=asc&view=season&perWar=12.5', SAMPLE, undefined, 'Hitters, 2026 season')
  fireEvent.click(within(board).getByRole('button', { name: 'Pin Wilyer Abreu' }))
  fireEvent.click(within(board).getByRole('button', { name: 'Pin Rodolfo Durán' }))

  const [first, second] = screen.getAllByRole('link', { name: 'Compare the shortlist' })

  expect(second!.getAttribute('href')).toBe(first!.getAttribute('href'))
})

test('↓ and ↑ move to the next and previous hitter, and the player card follows', async () => {
  const board = await openBoard(SAMPLE)
  within(board).getByRole('button', { name: 'CJ Abrams' }).focus()

  press('ArrowDown')

  expect(focusedName()).toBe('Wilyer Abreu')
  expect(playerCardHitter()).toBe('Wilyer Abreu')

  press('ArrowDown')
  // The last hitter: there's nowhere further down to go.
  press('ArrowDown')

  expect(focusedName()).toBe('Rodolfo Durán')
  expect(playerCardHitter()).toBe('Rodolfo Durán')

  press('ArrowUp')

  expect(focusedName()).toBe('Wilyer Abreu')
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
  expect(focusedName()).toBe('Hitter 11')
  // Fewer than ten are left, so it stops at the last.
  press('PageDown')
  expect(focusedName()).toBe('Hitter 12')
  press('PageUp')
  expect(focusedName()).toBe('Hitter 2')
  press('End')
  expect(focusedName()).toBe('Hitter 12')
  press('Home')
  expect(focusedName()).toBe('Hitter 1')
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

test('searching by name narrows the board to the hitters it matches', async () => {
  const board = await openBoard(SAMPLE)

  search('abr')

  expect(rowsOf(board).map((row) => row.Hitter)).toEqual(['CJ Abrams', 'Wilyer Abreu'])
})

test('the name search ignores accents and case', async () => {
  const board = await openBoard(SAMPLE)

  search('DURAN')

  expect(rowsOf(board).map((row) => row.Hitter)).toEqual(['Rodolfo Durán'])
})

test('each word searched for has to start a word of the name, in any order', async () => {
  const board = await openBoard(SAMPLE)

  search('ab cj')

  expect(rowsOf(board).map((row) => row.Hitter)).toEqual(['CJ Abrams'])

  // In the middle of "Abreu" and "Durán", but at the start of neither.
  search('re')

  expect(rowsOf(board)).toEqual([])
})

test('the name search finds names with hyphens, apostrophes or initials, part by part or whole', async () => {
  const [, , abrams] = SAMPLE.hitters
  const board = await openBoard({
    ...SAMPLE,
    hitters: [
      hitterLike(abrams!, { mlbam_id: 1, name: 'Pete Crow-Armstrong' }),
      hitterLike(abrams!, { mlbam_id: 2, name: "Ryan O'Hearn" }),
      hitterLike(abrams!, { mlbam_id: 3, name: 'J. T. Realmuto' }),
    ],
  })
  const found = (text: string) => {
    search(text)
    return rowsOf(board).map((row) => row.Hitter)
  }

  expect(found('armstrong')).toEqual(['Pete Crow-Armstrong'])
  expect(found('crow-armstrong')).toEqual(['Pete Crow-Armstrong'])
  expect(found('hearn')).toEqual(["Ryan O'Hearn"])
  expect(found('ohearn')).toEqual(["Ryan O'Hearn"])
  expect(found("o'hearn")).toEqual(["Ryan O'Hearn"])
  expect(found('jt')).toEqual(['J. T. Realmuto'])
  expect(found('j.t.')).toEqual(['J. T. Realmuto'])
  expect(found('j t real')).toEqual(['J. T. Realmuto'])
})

test('choosing a position shows only the hitters who play it', async () => {
  const board = await openBoard(SAMPLE)

  choosePosition('SS')

  expect(rowsOf(board).map((row) => row.Hitter)).toEqual(['CJ Abrams'])

  choosePosition('All')

  expect(rowsOf(board).map((row) => row.Hitter)).toEqual(['CJ Abrams', 'Wilyer Abreu', 'Rodolfo Durán'])
})

test('each position says how many hitters the other filters leave there', async () => {
  await openBoard(SAMPLE)

  // In scorebook order, catcher to DH, only the positions with hitters (#181).
  expect(positionOptions()).toEqual(['All (3)', 'C (1)', 'SS (1)', 'RF (1)'])

  // Choosing a position leaves the counts as they are: each is what choosing it would show.
  choosePosition('SS')

  expect(positionOptions()).toEqual(['All (3)', 'C (1)', 'SS (1)', 'RF (1)'])

  search('abr')

  expect(positionOptions()).toEqual(['All (2)', 'SS (1)', 'RF (1)'])

  // Durán, the catcher, is 29 in 2027, and had 91 PA in 2026.
  search('')
  enter('Maximum age in 2027', '28')

  expect(positionOptions()).toEqual(['All (2)', 'SS (1)', 'RF (1)'])

  enter('Maximum age in 2027', '')
  enter('Minimum 2026 PA', '100')

  expect(positionOptions()).toEqual(['All (2)', 'SS (1)', 'RF (1)'])
})

test('the age filter keeps the hitters whose 2027 age is in its range', async () => {
  // Durán is 29 in 2027, Abreu 28 and Abrams 27.
  const board = await openBoard(SAMPLE)

  enter('Minimum age in 2027', '28')

  expect(rowsOf(board).map((row) => row.Hitter)).toEqual(['Wilyer Abreu', 'Rodolfo Durán'])

  enter('Maximum age in 2027', '28')

  expect(rowsOf(board).map((row) => row.Hitter)).toEqual(['Wilyer Abreu'])

  enter('Minimum age in 2027', '')

  expect(rowsOf(board).map((row) => row.Hitter)).toEqual(['CJ Abrams', 'Wilyer Abreu'])
})

test('the PA filter keeps the hitters with at least that many PA in 2026', async () => {
  // Abreu had 679 PA in 2026, Abrams 654 and Durán 91.
  const board = await openBoard(SAMPLE)

  enter('Minimum 2026 PA', '250')

  expect(rowsOf(board).map((row) => row.Hitter)).toEqual(['CJ Abrams', 'Wilyer Abreu'])
})

test('a hitter without a 2026 line counts as having 0 PA in it', async () => {
  // Abrams, projected from earlier seasons, without a game in 2026.
  const [duran, , abrams] = SAMPLE.hitters
  const board = await openBoard({
    ...SAMPLE,
    hitters: [duran!, { ...abrams!, seasons: abrams!.seasons.filter((s) => s.season !== 2026) }],
  })

  enter('Minimum 2026 PA', '0')

  expect(rowsOf(board).map((row) => row.Hitter)).toEqual(['CJ Abrams', 'Rodolfo Durán'])

  enter('Minimum 2026 PA', '1')

  expect(rowsOf(board).map((row) => row.Hitter)).toEqual(['Rodolfo Durán'])
})

// Five shortstops and a right fielder. Abrams passes every filter in filterToAbrams, and each
// other hitter fails just one of them.
const FILTERED = {
  ...SAMPLE,
  hitters: [
    SAMPLE.hitters[2]!,
    SAMPLE.hitters[1]!,
    hitterLike(SAMPLE.hitters[2]!, { mlbam_id: 1, name: 'Other Shortstop' }),
    hitterLike(SAMPLE.hitters[2]!, { mlbam_id: 2, name: 'Abe Veteran', age: 33 }),
    hitterLike(SAMPLE.hitters[2]!, { mlbam_id: 3, name: 'Abe Bench', pa: 91 }),
    hitterLike(SAMPLE.hitters[2]!, { mlbam_id: 4, name: 'Abe Young', age: 25 }),
  ],
}

/** Narrows FILTERED to Abrams: a search for "ab", shortstops aged 26 to 30, with 250 PA or more. */
function filterToAbrams() {
  search('ab')
  choosePosition('SS')
  enter('Minimum age in 2027', '26')
  enter('Maximum age in 2027', '30')
  enter('Minimum 2026 PA', '250')
}

test('the name search and the position, age and PA filters work together', async () => {
  const board = await openBoard(FILTERED)

  filterToAbrams()

  expect(rowsOf(board).map((row) => row.Hitter)).toEqual(['CJ Abrams'])
})

test('the board says how many of the hitters it shows, and how they are sorted', async () => {
  await openBoard(SAMPLE)

  expect(screen.getByRole('status').textContent)
    .toBe('Showing 3 of 3 targets, sorted by 2027 Projected WAR (approx.), highest first.')

  choosePosition('SS')

  expect(screen.getByRole('status').textContent)
    .toBe('Showing 1 of 3 targets, filtered to: SS, sorted by 2027 Projected WAR (approx.), highest first.')
})

test('when no hitter matches, the board says so and no one is on the player card', async () => {
  const board = await openBoard(SAMPLE)

  search('zzz')

  expect(rowsOf(board)).toEqual([])
  expect(screen.getByText('No hitters match these filters.')).toBeTruthy()
  expect(screen.queryByRole('region', { name: 'Player card' })).toBeNull()
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Clear filters' }).disabled).toBe(false)
  // With no hitter to skip to, there's no Skip to hitters. Compare the shortlist still comes
  // after the board.
  expect(screen.queryByRole('link', { name: 'Skip to hitters' })).toBeNull()
  expect(screen.getAllByRole('link', { name: 'Compare the shortlist' })).toHaveLength(2)
})

// Each change leaves Abe Young on the board, but not as its top hitter.
test.each([
  ['the name search', () => search('abe'), 'Abe Veteran'],
  ['the position', () => choosePosition('SS'), 'CJ Abrams'],
  ['the minimum age', () => enter('Minimum age in 2027', '20'), 'CJ Abrams'],
  ['the maximum age', () => enter('Maximum age in 2027', '30'), 'CJ Abrams'],
  ['the minimum PA', () => enter('Minimum 2026 PA', '250'), 'CJ Abrams'],
])('changing %s puts the new top hitter on the player card', async (_, change, top) => {
  const board = await openBoard(FILTERED)
  fireEvent.click(within(board).getByRole('button', { name: 'Abe Young' }))

  change()

  expect(playerCardHitter()).toBe(top)
  expect(currentHitters(board)).toEqual([top])
})

test("choosing a hitter for the player card leaves the board's link as it was", async () => {
  // The link reproduces the view, not whoever the reader last looked at.
  const { board, url } = await openBoardAt('/?position=SS', FILTERED)

  fireEvent.click(within(board).getByRole('button', { name: 'Abe Young' }))

  expect(url()).toBe('/?position=SS')
})

test("the board's link names only what differs from the default view, in words a reader can follow", async () => {
  const { board, url } = await openBoardAt('/', FILTERED)
  expect(url()).toBe('/')

  filterToAbrams()
  // A to Z is the way a name sorts first, so the link needn't say it.
  fireEvent.click(within(board).getByRole('button', { name: 'Hitter' }))
  fireEvent.click(screen.getByRole('radio', { name: '2026 season' }))

  expect(linkParams(url())).toEqual({
    q: 'ab', position: 'SS', minAge: '26', maxAge: '30', minPa: '250', sort: 'name', view: 'season',
  })

  fireEvent.click(within(board).getByRole('button', { name: 'Hitter' }))

  expect(linkParams(url())).toMatchObject({ sort: 'name', order: 'desc' })

  // Back to the default view, a step at a time.
  search('')
  choosePosition('All')
  enter('Minimum age in 2027', '')
  enter('Maximum age in 2027', '')
  enter('Minimum 2026 PA', '')
  fireEvent.click(within(board).getByRole('button', { name: WAR_2027 }))
  fireEvent.click(screen.getByRole('radio', { name: '2027 projection' }))

  expect(url()).toBe('/')
})

test("a link's values the board can't use fall back to the defaults, with a notice naming them", async () => {
  // The search and the PA minimum are fine; the rest aren't.
  await openBoardAt('/?q=abr&position=XX&minAge=abc&minPa=250&maxAge=-3&sort=nope&order=up&view=1', SAMPLE)

  expect(boardView()).toMatchObject({
    hitters: ['CJ Abrams', 'Wilyer Abreu'],
    caption: 'Hitters, 2027 projection',
    sort: 'Showing 2 of 3 targets, filtered to: at least 250 PA in 2026; names matching "abr", sorted by 2027 Projected WAR (approx.), highest first.',
    position: 'All (2)',
    minAge: '',
    maxAge: '',
    minPa: '250',
  })
  expect(screen.getByRole('alert').textContent).toBe(
    "This link had values the board can't use, so it's ignored them: " +
      'position=XX, minAge=abc, maxAge=-3, sort=nope, order=up, and view=1.',
  )
})

test("a link's unlikely values are used and its empty ones mean the default, without a notice", async () => {
  // No hitter is that old, but 60 is a whole number.
  await openBoardAt('/?minAge=60&maxAge=&position=', SAMPLE)

  expect(boardView()).toMatchObject({ hitters: [], minAge: '60', maxAge: '', position: 'All (0)' })
  expect(screen.queryByRole('alert')).toBeNull()
})

test('the site navigation marks the board as the current page, whatever its filters', async () => {
  await openBoardAt('/?position=SS&q=ab', SAMPLE)

  const navigation = screen.getByRole('navigation', { name: 'Site' })
  expect(within(navigation).getByRole('link', { name: 'Board' }).getAttribute('aria-current')).toBe('page')
})

test('the next change drops the values the board ignored from its link, and the notice with them', async () => {
  const { url } = await openBoardAt('/?q=abr&position=XX&minPa=250', SAMPLE)

  choosePosition('SS')

  expect(screen.queryByRole('alert')).toBeNull()
  expect(linkParams(url())).toEqual({ q: 'abr', minPa: '250', position: 'SS' })
})

test('Back leaves the board, rather than undoing its filters a step at a time', async () => {
  const { back } = renderRoute('/methodology', SAMPLE)
  fireEvent.click(await screen.findByRole('link', { name: 'Board' }))
  await screen.findByRole('table', { name: 'Hitters, 2027 projection' })
  search('a')
  search('ab')
  choosePosition('SS')

  back()

  expect(await screen.findByRole('heading', { level: 1, name: 'Methodology' })).toBeTruthy()
})

test('a link carries the name search exactly as typed, whatever it looks like', async () => {
  // Text that reads as a value of another kind: true, or a number.
  const { url } = await openBoardAt('/', SAMPLE)

  search('true')

  expect(linkParams(url())).toEqual({ q: 'true' })
  search('7')
  expect(linkParams(url())).toEqual({ q: '7' })
  cleanup()
  await openBoardAt('/?q=true', SAMPLE)

  expect(boardView().search).toBe('true')
  expect(screen.queryByRole('alert')).toBeNull()
})

test('a link that spells out a default loses it at the next change', async () => {
  // Projected WAR (approx.), most first, is the default sort; A to Z is the way names sort first.
  const { url } = await openBoardAt('/?sort=war&order=desc&view=projection', SAMPLE)

  choosePosition('SS')

  expect(url()).toBe('/?position=SS')
  cleanup()
  const second = await openBoardAt('/?sort=name&order=asc', SAMPLE)

  choosePosition('SS')

  expect(linkParams(second.url())).toEqual({ sort: 'name', position: 'SS' })
})

test('rendering the board from a copied link reproduces the view', async () => {
  const { url } = await openBoardAt('/', FILTERED)
  filterToAbrams()
  // Undo the age filter's minimum, so more than one hitter is left to sort.
  enter('Minimum age in 2027', '')
  const board = screen.getByRole('table', { name: /^Hitters, / })
  fireEvent.click(within(board).getByRole('button', { name: 'Hitter' }))
  fireEvent.click(within(board).getByRole('button', { name: 'Hitter' }))
  fireEvent.click(screen.getByRole('radio', { name: '2026 season' }))
  const view = boardView()
  expect(view.hitters).toEqual(['CJ Abrams', 'Abe Young'])

  const link = url()
  cleanup()
  await openBoardAt(link, FILTERED, everyoneTargeted(FILTERED), 'Hitters, 2026 season')

  expect(boardView()).toEqual(view)
})

test("the board credits Baseball Savant for the 2026 lines and every season's run values", async () => {
  await openBoard(SAMPLE)

  // Savant's data is MLB Advanced Media's.
  const credit = screen.getByRole('contentinfo')
  expect(credit.textContent).toContain(
    "2026 stats, and every season's fielding and baserunning run values, from Baseball Savant, © MLB Advanced " +
      'Media, L.P.',
  )
  expect(within(credit).getByRole('link', { name: 'Baseball Savant' }).getAttribute('href'))
    .toBe('https://baseballsavant.mlb.com/')
})

test("the Savant credit follows the snapshot's season", async () => {
  await openBoard({ ...SAMPLE, season: 2027, hitters: [] })

  expect(screen.getByRole('contentinfo').textContent).toContain("2027 stats, and every season's fielding")
})

test('the board says when its data was built and which schema version it uses', async () => {
  // Late evening of November 30 in Washington, but already December 1 in UTC.
  await openBoard({ ...SAMPLE, built_at: '2026-12-01T02:30:00Z' })

  expect(screen.getByRole('contentinfo').textContent).toContain('Data built December 1, 2026 (UTC) · schema v16')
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

/** `hitter` under `contract`. A hitter with a contract is valued, so is projected through the
 * valuation horizon, with `war` as `projectedThrough2032` reads it. */
function underContract(hitter: Hitter, contract: Contract, war?: number[]): Hitter {
  return { ...projectedThrough2032(hitter, war), contract }
}

/** A copy of `hitter` with another ID and name, and optionally another 2027 age or 2026 PA. */
function hitterLike(
  hitter: Hitter,
  { mlbam_id, name, age, pa }: Pick<Hitter, 'mlbam_id' | 'name'> & { age?: number; pa?: number },
): Hitter {
  const [projected, ...later] = hitter.projection.seasons
  return {
    ...hitter,
    mlbam_id,
    name,
    seasons: hitter.seasons.map((line) => (line.season === 2026 && pa !== undefined ? { ...line, pa } : line)),
    projection: { ...hitter.projection, seasons: [{ ...projected!, age: age ?? projected!.age }, ...later] },
  }
}

/** The board's leaf column headers, in order (excluding the group header row above them). */
function headersOf(board: HTMLElement) {
  const headRows = (board as HTMLTableElement).tHead!.rows
  return within(headRows[headRows.length - 1]!).getAllByRole('columnheader').map((header) => header.textContent)
}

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

/** Types `text` into the board's name search, replacing what was there. */
function search(text: string) {
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search by name' }), { target: { value: text } })
}

/** Chooses `position`, or All, on the board's position toolbar. Each option names its count. */
function choosePosition(position: string) {
  const toolbar = screen.getByRole('group', { name: 'Position' })
  fireEvent.click(within(toolbar).getByRole('radio', { name: new RegExp(`^${position} \\(`) }))
}

/** Chooses the Status choice whose text starts with `label`. */
function chooseStatus(label: string) {
  const box = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Status' })
  fireEvent.change(box, { target: { value: [...box.options].find((option) => option.text.startsWith(label))!.value } })
}

/** The Status choice chosen, as it reads. */
function statusChosen() {
  return screen.getByRole<HTMLSelectElement>('combobox', { name: 'Status' }).selectedOptions[0]?.text
}

/** The options on the board's position toolbar, by the label each reads as. */
function positionOptions() {
  return within(screen.getByRole('group', { name: 'Position' }))
    .getAllByRole<HTMLInputElement>('radio')
    .map(labelOf)
}


/** Types `value` into the board's number box named `name`, replacing what was there. */
function enter(name: string, value: string) {
  fireEvent.change(screen.getByRole('spinbutton', { name }), { target: { value } })
}

/** Presses `key` on whatever has focus. */
function press(key: string) {
  fireEvent.keyDown(document.activeElement ?? document.body, { key })
}

/** Follows the focused link, as Enter does: Enter on a link clicks it. */
function follow() {
  ;(document.activeElement as HTMLElement).click()
}

/** The name on whatever has focus. */
function focusedName() {
  return document.activeElement?.textContent
}

/** What the focused control is named, roughly as assistive technology names it: its aria-label,
 * or its label's text without the control's own, or its text. */
function focusedControl() {
  const control = document.activeElement as HTMLInputElement | null
  const label = control?.labels?.[0]
  const name = control?.getAttribute('aria-label') ?? (label ? label.textContent!.replace(control!.textContent ?? '', '') : control?.textContent)
  return name?.trim()
}

/** The text of `root` as assistive technology hears it, skipping `aria-hidden="true"` nodes. */
function spokenText(root: Node): string {
  if (root instanceof Element && root.getAttribute('aria-hidden') === 'true') return ''
  if (root instanceof Element) return [...root.childNodes].map(spokenText).join('')
  return root.textContent ?? ''
}

/** The hitter the player card shows. */
function playerCardHitter() {
  return within(screen.getByRole('region', { name: 'Player card' })).getByRole('heading', { level: 2 }).textContent
}

/** Renders the app at the board's URL, with the club's `pool`, every hitter in `snapshot` unless
 * it's given, and returns the board, named for the season it projects. */
async function openBoard(snapshot: Snapshot, pool: Pool = everyoneTargeted(snapshot)) {
  const { board } = await openBoardAt('/', snapshot, pool)
  return board
}

/** Renders the app at the board's URL for `club` rather than the fake club, with every hitter in
 * `snapshot` targeted, and returns the board. */
async function openBoardFor(club: ClubProfile, snapshot: Snapshot) {
  const { board } = await openBoardAt('/', snapshot, undefined, undefined, club)
  return board
}

/** Renders the app at `path`, a link to the board, for `club`, the fake club unless it's given,
 * with the club's `pool`, every hitter in `snapshot` unless it's given, and returns the board, by
 * its caption, and the page's URL as it stands. */
async function openBoardAt(
  path: string,
  snapshot: Snapshot,
  pool: Pool = everyoneTargeted(snapshot),
  caption = `Hitters, ${snapshot.season + 1} projection`,
  club: ClubProfile = FAKE_CLUB,
) {
  const { url } = renderRoute(path, snapshot, club, pool)
  return { board: await screen.findByRole('table', { name: caption }), url }
}

/** The parameters in `url`, a link to the board, as text. */
function linkParams(url: string) {
  return Object.fromEntries(new URL(url, 'https://board.example').searchParams)
}

/** Everything a link to the board should reproduce, as the reader sees it: the hitters in
 * order, the season shown, the sort, and every filter. */
function boardView() {
  const board = screen.getByRole('table', { name: /^Hitters, / })
  const checked = (group: HTMLElement) => {
    const radio = within(group).getAllByRole<HTMLInputElement>('radio').find((option) => option.checked)
    return radio && labelOf(radio)
  }
  const value = (name: string) => screen.getByRole<HTMLInputElement>('spinbutton', { name }).value
  return {
    hitters: rowsOf(board).map((row) => row.Hitter),
    caption: board.querySelector('caption')?.textContent,
    sort: screen.getByRole('status').textContent,
    season: checked(screen.getByRole('group', { name: 'Show' })),
    search: screen.getByRole<HTMLInputElement>('searchbox', { name: 'Search by name' }).value,
    position: checked(screen.getByRole('group', { name: 'Position' })),
    minAge: value('Minimum age in 2027'),
    maxAge: value('Maximum age in 2027'),
    minPa: value('Minimum 2026 PA'),
  }
}
