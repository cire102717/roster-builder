/** Seam 4: the needs guide that opens the board (#158, #170), rendered whole from a sample snapshot
 * with the fake club and a fake pool, and across every committed club's pool. */

import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import type { Pool } from '../src/club.ts'
import type { Position } from '../src/positions.ts'
import { committedSnapshot } from '../src/snapshot/committed.ts'
import type { Contract, Hitter, Snapshot, TradeReport } from '../src/snapshot/snapshot.gen.ts'
import { WHAT_A_TRADE_COSTS } from '../src/valuation-text.ts'
import { committedClubPools } from './committed-clubs.ts'
import { estimatedTeamControl, freeAgent, guaranteed, guaranteedWith, teamControl } from './contracts.ts'
import { projectedThrough2032 } from './projections.ts'
import { renderRoute, rowsOf, SNAPSHOT_WITHOUT_DATA, spokenRows, tab, unqualifiedWar } from './routes.tsx'

/** A trade report citing one or more fake-outlet reports, for tests. */
function tradeReport(
  summary: string,
  sources: Array<{ publisher: string; published: string; title?: string; url?: string }>,
): TradeReport {
  return {
    summary,
    sources: sources.map(({ publisher, published, title, url }, i) => ({
      title: title ?? `${publisher} trade report`,
      publisher,
      published,
      url: url ?? `https://example.test/trade-${i + 1}`,
    })),
  }
}

/** A hitter with `war` Projected WAR (approx.) in each season from 2027 to 2032, `contract`, and an
 * optional `trade_report`. Their lines are filler, the same for every hitter. */
function hitter(
  mlbam_id: number,
  name: string,
  position: Position,
  war: number,
  contract: Contract | null,
  trade_report: TradeReport | null = null,
): Hitter {
  const counts = {
    g: 140, pa: 560, ab: 500, r: 70, h: 135, doubles: 27, triples: 3, hr: 18, rbi: 70, sb: 10, cs: 3,
    bb: 50, so: 120, ibb: 3, hbp: 6, sh: 1, sf: 3, gidp: 10, woba: 0.33,
  }
  return projectedThrough2032({
    mlbam_id,
    contract,
    trade_report,
    statcast: null,
    upside_flags: [],
    lahman_id: null,
    name,
    position,
    team: null,
    seasons: [{ season: 2026, source: 'savant', ...counts }],
    projection: {
      reliability: 0.8,
      baserunning_runs_per_full_season: 0,
      fielding_runs_per_full_season: 0,
      seasons: [{
        season: 2027, age: 28, ...counts, batting_runs: 0, baserunning_runs: 0, fielding_runs: 0,
        positional_runs: 0, replacement_runs: 16, war,
      }],
    },
  })
}

// Default assumptions: $11.23M per Projected WAR (approx.), 5% salary inflation and 5% discount
// rate (so inflation and discounting cancel: each season's discounted market value is war ×
// $11.23M), arbitration at 12/19/32% of market value, $780,000 minimum salary, 3-year free-agent
// contract length (discount sum 1 + 1/1.05 + 1/1.05² = 2.85941043), and FAKE_CLUB's $42.5M
// payroll room for 2027.
//
// Worked out by hand at the defaults:
// At 3B (gap 1.9 - 0.0 = 1.9; 5 targets, 4 fit $42.5M; 4 have trade reports → top 3 + "+1 more"):
// - Toby Control (2.0 WAR, team control through 2030: pre-arb 2027, arb1–3 2028–30; trade report
//   citing Example Gazette and Example Sports in 2026):
//   2027: 22.46 - 0.78 = $21.68M; 2028–30: 22.46 × (0.88 + 0.81 + 0.68) = $53.2302M.
//   Total surplus: $74.91M. 2027 salary $780,000 fits.
// - Eva Estimated (2.5 WAR, estimated team control, debut 2023 → through 2029, arb1–3 2027–29;
//   trade report citing Example Tribune in 2026):
//   2.5 × 11.23 × (0.88 + 0.81 + 0.68) = $66.54M. 2027 salary 0.12 × 28.075 = $3.37M fits.
// - Gina Guaranteed (3.0 WAR, $20M/yr 2027–29 + $25M club option 2030 with $2M buyout; trade report
//   citing Example Gazette twice in 2026 → deduplicated to "Example Gazette, 2026"):
//   2027: 33.69 - 20 = $13.69M; 2028: (35.3745 - 20)/1.05 = $14.6424M;
//   2029: (37.1432 - 20)/1.05² = $15.5494M; 2030 option ($39.0004M > $23M, exercised):
//   (39.0004 - 25)/1.05³ = $12.0941M. Total surplus: $55.98M. 2027 salary $20M fits.
//   Last guaranteed season is 2029 (the 2030 option is not guaranteed).
// - Fourth Surplus (1.5 WAR, $25M for 2027; trade report citing Example Gazette in 2026):
//   16.845 - 25 = −$8.16M. 2027 salary $25M fits. Beyond top 3 → "+1 more in trade talks".
// - Expensive Vet (1.0 WAR, $50M for 2027; NO trade report): 11.23 - 50 = −$38.77M. 2027 salary
//   $50M doesn't fit. Excluded from the targets column and from the overflow count, still counted
//   in Fit payroll room (4 of 5).
// - Outside Target (5.0 WAR, team control through 2031; HAS a trade report, NOT in pool.targets):
//   excluded because they aren't in the club's pool.
//
// At C (gap 1.9 - 1.0 = 0.9; tied with 2B, C comes first in scorebook order; 4 targets, 4 fit):
// - Quiet Catcher (3.5 WAR, team control through 2029, arb1–3; NO trade report): higher surplus than
//   Carl Catcher and fits $42.5M, excluded from the targets column while still counted in Fit.
// - Carl Catcher (2.0 WAR, team control through 2028, arb2–3; trade report citing Example Gazette):
//   22.46 × (0.81 + 0.68) = $33.47M. 2027 salary 0.19 × 22.46 = $4.27M fits.
// - Faye Lower (1.0 WAR, free agent, listed before Freddie in input to test sorting):
//   3 × 11.23 / 2.85941043 = $11.78M/yr. Fits $42.5M.
// - Freddie Free (2.5 WAR, free agent): 3 × 28.075 / 2.85941043 = $29.46M/yr. Fits $42.5M.
//
// At 2B (gap 2.2 - 1.3 = 0.9; tied with C despite IEEE-754 2.2 - 1.3 > 1.9 - 1.0; 2 targets, 0 fit):
// - Big Deal (4.0 WAR, $45M/yr 2027–28; trade report citing Example Gazette):
//   2027: 44.92 - 45 = −$0.08M; 2028: (47.166 - 45)/1.05 = $2.0629M. Total surplus: $1.98M.
//   2027 salary $45M doesn't fit.
// - Star Agent (4.0 WAR, free agent): 3 × 44.92 / 2.85941043 = $47.13M/yr. Over $42.5M.
//
// At 1B (gap 1.4 - 1.1 = 0.3; 2 targets, 2 fit; NO free agents and NO trade reports → "None reported"):
// - One First (1.5 WAR, team control through 2028, arb2–3; no trade report):
//   2027 salary 0.19 × 16.845 = $3.2M fits.
// - Two First (1.2 WAR, team control through 2027, arb3; no trade report):
//   2027 salary 0.32 × 13.476 = $4.31M fits.
const SAMPLE: Snapshot = {
  ...SNAPSHOT_WITHOUT_DATA,
  hitters: [
    hitter(
      1,
      'Gina Guaranteed',
      '3B',
      3.0,
      guaranteedWith('SEA', {
        seasons: [2027, 2028, 2029],
        dollars: 20_000_000,
        options: [{ season: 2030, kind: 'club', price: 25_000_000, buyout: 2_000_000 }],
      }),
      tradeReport('Seattle has listened to offers for Gina Guaranteed this offseason.', [
        { publisher: 'Example Gazette', published: '2026-11-14', url: 'https://example.test/gina-1' },
        { publisher: 'Example Gazette', published: '2026-11-30', url: 'https://example.test/gina-2' },
      ]),
    ),
    hitter(
      2,
      'Toby Control',
      '3B',
      2.0,
      teamControl('MIA', 2030),
      tradeReport('Miami is open to discussing Toby Control in trades.', [
        { publisher: 'Example Gazette', published: '2026-11-10', url: 'https://example.test/toby-1' },
        { publisher: 'Example Sports', published: '2026-11-22', url: 'https://example.test/toby-2' },
      ]),
    ),
    hitter(
      3,
      'Eva Estimated',
      '3B',
      2.5,
      estimatedTeamControl('TEX', 2023),
      tradeReport('Texas has drawn trade interest in Eva Estimated.', [
        { publisher: 'Example Tribune', published: '2026-11-25' },
      ]),
    ),
    hitter(
      4,
      'Fourth Surplus',
      '3B',
      1.5,
      guaranteedWith('BOS', { seasons: [2027], dollars: 25_000_000 }),
      tradeReport('Boston is shopping Fourth Surplus.', [{ publisher: 'Example Gazette', published: '2026-11-18' }]),
    ),
    hitter(5, 'Expensive Vet', '3B', 1.0, guaranteedWith('NYY', { seasons: [2027], dollars: 50_000_000 })),
    hitter(
      6,
      'Outside Target',
      '3B',
      5.0,
      teamControl('LAD', 2031),
      tradeReport('Los Angeles has fielded calls on Outside Target.', [
        { publisher: 'Example Gazette', published: '2026-11-20' },
      ]),
    ),
    hitter(14, 'Quiet Catcher', 'C', 3.5, teamControl('SF', 2029)),
    hitter(
      7,
      'Carl Catcher',
      'C',
      2.0,
      teamControl('ARI', 2028),
      tradeReport('Arizona has listened to offers for Carl Catcher.', [
        { publisher: 'Example Gazette', published: '2026-11-16' },
      ]),
    ),
    hitter(9, 'Faye Lower', 'C', 1.0, freeAgent()),
    hitter(8, 'Freddie Free', 'C', 2.5, freeAgent()),
    hitter(
      10,
      'Big Deal',
      '2B',
      4.0,
      guaranteedWith('CHC', { seasons: [2027, 2028], dollars: 45_000_000 }),
      tradeReport('Chicago is open to moving Big Deal.', [{ publisher: 'Example Gazette', published: '2026-11-12' }]),
    ),
    hitter(11, 'Star Agent', '2B', 4.0, freeAgent()),
    hitter(12, 'One First', '1B', 1.5, teamControl('PHI', 2028)),
    hitter(13, 'Two First', '1B', 1.2, teamControl('MIL', 2027)),
  ],
}

// Intentionally unsorted in the pool so widest-gap-first ordering and scorebook tie-breaking are tested.
const POOL: Pool = {
  positional_needs: [
    { position: '2B', club_best: 1.3, regulars_median: 2.2 },
    { position: '1B', club_best: 1.1, regulars_median: 1.4 },
    { position: '3B', club_best: 0.0, regulars_median: 1.9 },
    { position: 'C', club_best: 1.0, regulars_median: 1.9 },
  ],
  // Every hitter except Outside Target (6).
  targets: [1, 2, 3, 4, 5, 7, 8, 9, 10, 11, 12, 13, 14],
}

const GUIDE_CAPTION = 'Needs guide for the Riverton Otters, by 2027 Projected WAR (approx.)'

/** Renders the board at `path` with `snapshot` and `pool`, and returns the needs guide table, the
 * board table, and the current URL reader. */
async function openGuide(path = '/', snapshot: Snapshot = SAMPLE, pool: Pool = POOL) {
  const { url } = renderRoute(path, snapshot, undefined, pool)
  const guide = await screen.findByRole('table', { name: GUIDE_CAPTION })
  const board = screen.getByRole('table', { name: /^Hitters, / })
  return { guide, board, url }
}

/** The body row for `position` in `guide`. */
function guideRow(guide: HTMLElement, position: Position) {
  return within(guide).getByRole('rowheader', { name: position }).closest('tr')!
}

test('the needs guide lists every positional need widest gap first, breaks ties in position order, shows how far short, counts all pool targets fitting payroll room, and names when none fit', async () => {
  const { guide } = await openGuide()

  // Fit payroll room still counts every target in the club's pool at that need, including those
  // without a trade report (Expensive Vet at 3B, Quiet Catcher at C, and both targets at 1B).
  expect(
    rowsOf(guide).map((row) => ({
      Position: row.Position,
      "Club's best": row["Club's best"],
      "Regulars' median": row["Regulars' median"],
      'Short by': row['Short by'],
      'Fit payroll room': row['Fit payroll room'],
    })),
  ).toEqual([
    { Position: '3B', "Club's best": '0.0', "Regulars' median": '1.9', 'Short by': '1.9', 'Fit payroll room': '4 of 5' },
    { Position: 'C', "Club's best": '1.0', "Regulars' median": '1.9', 'Short by': '0.9', 'Fit payroll room': '4 of 4' },
    {
      Position: '2B',
      "Club's best": '1.3',
      "Regulars' median": '2.2',
      'Short by': '0.9',
      'Fit payroll room': 'None of the 2 fit $42.5M',
    },
    { Position: '1B', "Club's best": '1.1', "Regulars' median": '1.4', 'Short by': '0.3', 'Fit payroll room': '2 of 2' },
  ])
})

test('each row names up to three targets with a trade report ranked by surplus value with contract facts and source cues, notes overflow, excludes targets without a trade report, and shows None reported when neither exists', async () => {
  const { guide } = await openGuide()

  // 3B has four targets with trade reports, one target without a trade report (Expensive Vet), and
  // a non-pool hitter with a trade report (Outside Target). Only the top three targets with trade
  // reports show, with contract facts, the Estimated badge, deduplicated source cues, and "+1 more
  // in trade talks" for the fourth.
  const thirdBase = guideRow(guide, '3B')
  expect(within(thirdBase).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
    'Toby Control $74.91M Team control through 2030 In trade talks · Example Gazette, 2026; Example Sports, 2026',
    'Eva Estimated $66.54M Team control through 2029 Estimated In trade talks · Example Tribune, 2026',
    'Gina Guaranteed $55.98M Guaranteed contract through 2029 In trade talks · Example Gazette, 2026',
  ])
  expect(within(thirdBase).getByText('Estimated').getAttribute('data-slot')).toBe('badge')
  expect(thirdBase.textContent).toContain('+1 more in trade talks')
  expect(thirdBase.textContent).not.toContain('Fourth Surplus')
  expect(thirdBase.textContent).not.toContain('Expensive Vet')
  expect(thirdBase.textContent).not.toContain('Outside Target')

  // C has Quiet Catcher (higher surplus, no trade report) and Carl Catcher (trade report); only
  // Carl Catcher shows in the trade-talks list.
  const catcher = guideRow(guide, 'C')
  expect(within(catcher).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
    'Carl Catcher $33.47M Team control through 2028 In trade talks · Example Gazette, 2026',
  ])
  expect(catcher.textContent).not.toContain('Quiet Catcher')
  expect(catcher.textContent).not.toContain('more in trade talks')

  // 2B shows its single target with a trade report even though no target fits payroll room.
  expect(within(guideRow(guide, '2B')).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
    'Big Deal $1.98M Guaranteed contract through 2028 In trade talks · Example Gazette, 2026',
  ])

  // 1B has two targets in the pool, neither a free agent nor with a trade report: shows "None
  // reported" plainly instead of falling back to unreported targets.
  const firstBase = guideRow(guide, '1B')
  expect(rowsOf(guide).find((row) => row.Position === '1B')?.['Free agents & in trade talks']).toBe('None reported')
  expect(within(firstBase).queryAllByRole('listitem')).toEqual([])
  expect(firstBase.textContent).not.toContain('One First')
  expect(firstBase.textContent).not.toContain('Two First')
})

test('every free agent at a need is listed highest break-even salary first, noting when one exceeds payroll room, and omitted where none exists', async () => {
  const { guide } = await openGuide()

  // C has two free agents (Faye $11.78M listed before Freddie $29.46M in input); both show, with
  // Freddie first, and both fit $42.5M.
  const catcher = guideRow(guide, 'C')
  const catcherText = catcher.textContent ?? ''
  const freddieIndex = catcherText.indexOf('Free agent: Freddie Free, worth up to $29.46M a year')
  const fayeIndex = catcherText.indexOf('Free agent: Faye Lower, worth up to $11.78M a year')
  expect(freddieIndex).toBeGreaterThanOrEqual(0)
  expect(fayeIndex).toBeGreaterThan(freddieIndex)
  expect(catcherText).not.toContain('over ')

  // 2B's free agent (Star Agent $47.13M) exceeds $42.5M payroll room, so the line says so.
  const secondBase = guideRow(guide, '2B')
  expect(secondBase.textContent).toContain('Free agent: Star Agent, worth up to $47.13M a year (over $42.5M payroll room)')

  // 3B and 1B have no free agents, so neither gets a free-agent line.
  expect(guideRow(guide, '3B').textContent).not.toContain('Free agent:')
  expect(guideRow(guide, '1B').textContent).not.toContain('Free agent:')
})

test('a free agent whose break-even salary is below the minimum salary is stated plainly, noting if even the minimum exceeds payroll room', async () => {
  // Low Bid is at 0.0 WAR, so break-even salary is below the $780,000 minimum salary. At $42.5M
  // payroll room he fits; at $500,000 he doesn't.
  const snapshot: Snapshot = {
    ...SNAPSHOT_WITHOUT_DATA,
    hitters: [hitter(1, 'Low Bid', 'DH', 0.0, freeAgent())],
  }
  const pool: Pool = { positional_needs: [{ position: 'DH', club_best: 0.0, regulars_median: 1.0 }], targets: [1] }

  const { guide } = await openGuide('/', snapshot, pool)
  expect(guideRow(guide, 'DH').textContent).toContain('Free agent: Low Bid, below the minimum salary')
  expect(guideRow(guide, 'DH').textContent).not.toContain('over ')
  cleanup()

  const over = await openGuide('/?payroll=0.5', snapshot, pool)
  expect(guideRow(over.guide, 'DH').textContent).toContain(
    'Free agent: Low Bid, below the minimum salary (over $500,000 payroll room)',
  )
})

test('changing assumptions in the link re-ranks trade-talk targets by dollars per WAR and recounts fit by payroll room, with the board notice covering it', async () => {
  // At $16M per WAR (worked out by hand):
  // - Gina Guaranteed (3.0 WAR, $20M/yr 2027–29 + $25M option 2030): 2027: 48 - 20 = $28.0M;
  //   2028: (50.4 - 20)/1.05 = $28.9524M; 2029: (52.92 - 20)/1.05² = $29.8594M;
  //   2030 ($55.566M > $23M, exercised): (55.566 - 25)/1.05³ = $26.4041M → $113.22M.
  // - Toby Control (2.0 WAR, team control through 2030): 2027: 32 - 0.78 = $31.22M;
  //   2028–30: 32 × 2.37 = $75.84M → $107.06M.
  // - Eva Estimated (2.5 WAR, est. team control through 2029): 40 × 2.37 = $94.8M.
  // Gina rises from 3rd to 1st.
  // At $70M payroll room, both 2B targets ($45M and $67.15M at $16M/WAR) fit.
  // At $20M payroll room and default $11.23M/WAR, Freddie Free ($29.46M) exceeds payroll room while
  // Quiet Catcher ($4.72M), Carl Catcher ($4.27M), and Faye Lower ($11.78M) fit, so C drops from
  // 4 of 4 to 3 of 4 and names Freddie's overage without flagging Faye.
  const { guide } = await openGuide('/?perWar=16&payroll=70')

  expect(within(guideRow(guide, '3B')).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
    'Gina Guaranteed $113.22M Guaranteed contract through 2029 In trade talks · Example Gazette, 2026',
    'Toby Control $107.06M Team control through 2030 In trade talks · Example Gazette, 2026; Example Sports, 2026',
    'Eva Estimated $94.8M Team control through 2029 Estimated In trade talks · Example Tribune, 2026',
  ])
  expect(rowsOf(guide).find((row) => row.Position === '2B')?.['Fit payroll room']).toBe('2 of 2')
  expect(guideRow(guide, '2B').textContent).not.toContain('over ')
  // The board's existing Changed assumptions notice shows, and the guide adds no second notice.
  const changed = screen.getByRole('region', { name: 'Changed assumptions' })
  expect(within(changed).getAllByRole('listitem')).toHaveLength(2)
  expect(screen.getAllByRole('region', { name: 'Changed assumptions' })).toHaveLength(1)
  cleanup()

  const tighter = await openGuide('/?payroll=20')
  expect(rowsOf(tighter.guide).find((row) => row.Position === 'C')?.['Fit payroll room']).toBe('3 of 4')
  expect(guideRow(tighter.guide, 'C').textContent).toContain(
    'Free agent: Freddie Free, worth up to $29.46M a year (over $20.0M payroll room)',
  )
  expect(guideRow(tighter.guide, 'C').textContent).toContain('Free agent: Faye Lower, worth up to $11.78M a year')
  expect(guideRow(tighter.guide, 'C').textContent).not.toContain('Faye Lower, worth up to $11.78M a year (over ')
})

test('each position links to the board at that position sorted by surplus value, keeping the shortlist, view and assumptions', async () => {
  const { guide, url } = await openGuide('/?shortlist=1,7&view=season&perWar=8&q=carl&all=true')

  const link = within(guideRow(guide, '3B')).getByRole('link', { name: '3B' })
  const params = Object.fromEntries(new URL(link.getAttribute('href')!, 'https://board.example').searchParams)
  expect(params).toEqual({
    position: '3B',
    sort: 'surplus-value',
    view: 'season',
    shortlist: '1,7',
    perWar: '8',
  })

  fireEvent.click(link)

  // Opens the board at 3B, sorted by surplus value highest first at $8M/WAR, keeping the season view
  // and shortlist while clearing the previous name search and all-hitters toggle — showing all 5
  // targets in the pool at 3B, including Expensive Vet who has no trade report.
  expect(Object.fromEntries(new URL(url(), 'https://board.example').searchParams)).toEqual(params)
  const board = screen.getByRole('table', { name: 'Hitters, 2026 season' })
  expect(rowsOf(board).map((row) => row.Hitter)).toEqual([
    'Toby Control',
    'Eva Estimated',
    'Gina Guaranteed',
    'Fourth Surplus',
    'Expensive Vet',
  ])
  expect(within(board).getByRole('columnheader', { name: 'Surplus value' }).getAttribute('aria-sort')).toBe(
    'descending',
  )
})

test('the guide never uses banned wording and states the positional-need definition, trade cost, and trade-report scope under the table', async () => {
  await openGuide()
  const situation = screen.getByRole('region', { name: 'Where the Riverton Otters stand' })

  expect(situation.textContent).not.toMatch(/available|availability|gettable|bargain|trade candidate|rumor/i)
  expect(situation.textContent).toContain(
    "A positional need is a position where the club's best 2027 Projected WAR (approx.) is below the median of " +
      'regulars there. Where the club has no hitter, its best is 0, replacement level.',
  )
  expect(situation.textContent).toContain(WHAT_A_TRADE_COSTS)
  expect(situation.textContent).toContain(
    'Free agents & in trade talks lists only free agents and targets with cited current-offseason trade reports;',
  )
  expect(unqualifiedWar(situation.textContent ?? '')).toEqual([])
})

test('a screen reader hears the guide caption and row headers, and Tab visits the position links in reading order before the figures', async () => {
  const { guide } = await openGuide()

  // Caption names the table, and each position is a row header in widest-gap-first order.
  expect(within(guide).getAllByRole('rowheader').map((header) => header.textContent)).toEqual(['3B', 'C', '2B', '1B'])
  const spoken = spokenRows(guide)
  expect(spoken[0]).toBe(
    "Position, Club's best, Regulars' median, Short by, Fit payroll room, Free agents & in trade talks",
  )
  expect(spoken[1]).toContain('3B, 0.0, 1.9, 1.9, 4 of 5, ')
  expect(spoken[1]).toContain(
    'Toby Control $74.91M Team control through 2030 In trade talks · Example Gazette, 2026; Example Sports, 2026',
  )
  expect(spoken[4]).toBe('1B, 1.1, 1.4, 0.3, 2 of 2, None reported')

  // Tab order: site nav → guide's position links (3B, C, 2B, 1B) → figure links → Assumptions.
  const boardNav = within(screen.getByRole('navigation', { name: 'Site' })).getByRole('link', { name: 'Board' })
  boardNav.focus()
  const visited = [document.activeElement?.textContent?.trim()]
  for (let i = 0; i < 9; i++) {
    tab()
    visited.push(document.activeElement?.textContent?.trim())
  }
  expect(visited).toEqual([
    'Board',
    'Methodology',
    'Data & Sources',
    '3B',
    'C',
    '2B',
    '1B',
    '$42.5M',
    '2028–31',
    'Assumptions',
  ])
})

test('the board renders the focused needs guide for every committed club pool with only free agents and cited trade-report targets', async () => {
  const seen = new Map<string, string[]>()
  const hittersById = new Map(committedSnapshot.hitters.map((entry) => [entry.mlbam_id, entry]))

  for (const { club, pool } of committedClubPools()) {
    renderRoute('/', committedSnapshot, club, pool)
    const guide = await screen.findByRole('table', {
      name: `Needs guide for the ${club.name}, by ${committedSnapshot.season + 1} Projected WAR (approx.)`,
    })
    const situation = screen.getByRole('region', { name: `Where the ${club.name} stand` })
    const positions = within(guide).getAllByRole('rowheader').map((header) => header.textContent! as Position)
    seen.set(club.abbreviation, positions)

    // Publisher names in citations (such as "MLB Trade Rumors") may contain "Rumors"; the guide's
    // own prose and chrome never use banned words.
    expect(situation.textContent).not.toMatch(/available|availability|gettable|bargain|trade candidate/i)
    expect(unqualifiedWar(situation.textContent ?? '')).toEqual([])

    const targetSet = new Set(pool.targets)
    for (const position of positions) {
      const link = within(guide).getByRole('link', { name: position })
      expect(link.getAttribute('href')).toBe(`/?position=${position}&sort=surplus-value`)

      const row = guideRow(guide, position)
      const rowTargets = committedSnapshot.hitters.filter(
        (entry) => targetSet.has(entry.mlbam_id) && entry.position === position,
      )
      const freeAgents = rowTargets.filter((entry) => entry.contract?.terms.kind === 'free agent')
      const withTradeReport = rowTargets.filter((entry) => entry.trade_report !== null)
      const unreported = rowTargets.filter(
        (entry) => entry.contract?.terms.kind !== 'free agent' && entry.trade_report === null,
      )

      for (const fa of freeAgents) expect(row.textContent).toContain(`Free agent: ${fa.name}`)
      const items = within(row).queryAllByRole('listitem')
      expect(items).toHaveLength(Math.min(3, withTradeReport.length))
      for (const item of items) expect(item.textContent).toContain('In trade talks · ')
      if (withTradeReport.length > 3) {
        expect(row.textContent).toContain(`+${withTradeReport.length - 3} more in trade talks`)
      } else {
        expect(row.textContent).not.toContain('more in trade talks')
      }
      if (freeAgents.length === 0 && withTradeReport.length === 0) {
        expect(rowsOf(guide).find((entry) => entry.Position === position)?.['Free agents & in trade talks']).toBe(
          'None reported',
        )
      }
      // Every pool target at this position without a trade report and not a free agent is excluded.
      for (const excluded of unreported) {
        expect(row.textContent).not.toContain(excluded.name)
      }
      // Sanity check that hittersById resolves every target ID.
      expect(rowTargets.every((entry) => hittersById.has(entry.mlbam_id))).toBe(true)
    }
    cleanup()
  }

  // Detroit Tigers: three needs (3B gap 1.9, CF gap 0.4, RF gap 0.2).
  // Washington Nationals: five needs (C and 3B tied at 0.9 with C first in scorebook order, then 1B 0.8, 2B 0.2, DH 0.1).
  expect(seen.get('DET')).toEqual(['3B', 'CF', 'RF'])
  expect(seen.get('WSH')).toEqual(['C', '3B', '1B', '2B', 'DH'])
})

test('guaranteed contracts with a later option season report the last guaranteed season, not the option season', async () => {
  // Using guaranteed() from tests/contracts.ts: salaries 2027–2028 + club option 2029.
  const snapshot: Snapshot = {
    ...SNAPSHOT_WITHOUT_DATA,
    hitters: [
      hitter(
        1,
        'Opt Optioned',
        'RF',
        3.0,
        guaranteed('SD', [2027, 2028], 10_000_000),
        tradeReport('San Diego has discussed Opt Optioned in trade talks.', [
          { publisher: 'Example Gazette', published: '2026-11-20' },
        ]),
      ),
    ],
  }
  const pool: Pool = { positional_needs: [{ position: 'RF', club_best: 0.0, regulars_median: 1.5 }], targets: [1] }

  const { guide } = await openGuide('/', snapshot, pool)

  expect(within(guideRow(guide, 'RF')).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
    // 2027: 33.69 - 10 = 23.69; 2028: (35.3745 - 10)/1.05 = 24.1662; 2029 option ($37.1432M > $20M,
    // exercised): (37.1432 - 22)/1.05² = 13.7354 → $61.59M. Last guaranteed season is 2028.
    'Opt Optioned $61.59M Guaranteed contract through 2028 In trade talks · Example Gazette, 2026',
  ])
})
