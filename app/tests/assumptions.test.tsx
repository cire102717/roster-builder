/** Seam 4: the assumptions, set on the board and kept in the link, in the board and comparison
 * routes rendered whole from a sample snapshot. */

import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import type { Position } from '../src/positions.ts'
import type { Contract, Hitter, Snapshot } from '../src/snapshot/snapshot.gen.ts'
import { freeAgent, guaranteedWith, teamControl } from './contracts.ts'
import { projectedThrough2032 } from './projections.ts'
import { renderRoute, rowsOf, SNAPSHOT_WITHOUT_DATA, tab, termsOf } from './routes.tsx'

/** A hitter with `war` Projected WAR (approx.) in each season from 2027 to 2032, and `contract`.
 * Their lines are filler, the same for every hitter. */
function hitter(mlbam_id: number, name: string, position: Position, war: number, contract: Contract | null): Hitter {
  const counts = { g: 140, pa: 560, ab: 500, r: 70, h: 135, doubles: 27, triples: 3, hr: 18, rbi: 70, sb: 10, cs: 3,
    bb: 50, so: 120, ibb: 3, hbp: 6, sh: 1, sf: 3, gidp: 10, woba: 0.33 }
  return projectedThrough2032({
    mlbam_id,
    contract,
    trade_report: null,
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
      seasons: [{ season: 2027, age: 28, ...counts, batting_runs: 0, baserunning_runs: 0, fielding_runs: 0,
        positional_runs: 0, replacement_runs: 16, war }],
    },
  })
}

// Five hitters, one of each kind the board values, worked out by hand at the defaults: $11.23M
// per Projected WAR (approx.), 5% salary inflation and discount rate, arbitration at 12/19/32% of
// market value, a $780,000 minimum salary and a three-year free-agent contract.
// - Gil Guarantee is owed $30M in 2027 and 2028. Market value is 3.0 × $11.23M = $33.69M in 2027
//   and $35.37M in 2028, so his surplus is $3.69M, then $5.37M, $5.12M in 2027's dollars:
//   $8.81M in all.
// - Tess Control is under team control through 2028, so 2027 is her second arbitration year and
//   2028 her third. Her market value is $22.46M, then $23.58M, and she's paid 19% of it, $4.27M,
//   then 32%, $7.55M: surplus of $18.19M and $16.04M, $15.27M in 2027's dollars, $33.47M in all.
// - Fran Agent is a free agent worth $11.23M a season once discounted, so over three years her
//   break-even salary is 3 × $11.23M over the three seasons' discounts, 1 + 1/1.05 + 1/1.05²:
//   $11.78M a year.
// - Low Bid is a free agent at replacement level, whose break-even salary is below the minimum.
// - Nate Nocontract has no contract.
const SAMPLE: Snapshot = {
  ...SNAPSHOT_WITHOUT_DATA,
  hitters: [
    hitter(1, 'Gil Guarantee', '3B', 3.0, guaranteedWith('SEA', { seasons: [2027, 2028], dollars: 30_000_000 })),
    hitter(2, 'Tess Control', '2B', 2.0, teamControl('MIA', 2028)),
    hitter(3, 'Fran Agent', '1B', 1.0, freeAgent()),
    hitter(4, 'Nate Nocontract', 'C', 0.5, null),
    hitter(5, 'Low Bid', 'DH', 0.0, freeAgent()),
  ],
}

const SURPLUS_VALUE = 'Surplus value'
const BREAK_EVEN = 'Break-even salary (3 years)'
const NO_MEASURE = '—None'
const NO_CONTRACT = 'No contract on file'
const PER_WAR = 'Dollars per Projected WAR (approx.), in millions of dollars'
const CONTRACT_LENGTH = 'Free-agent contract length, in years'

// Every hitter on the board at the default assumptions, ranked by 2027 Projected WAR (approx.).
const BOARD_AT_DEFAULTS = [
  ['Gil Guarantee', '$8.81M', NO_MEASURE],
  ['Tess Control', '$33.47M', NO_MEASURE],
  ['Fran Agent', NO_MEASURE, 'Up to $11.78M a year'],
  ['Nate Nocontract', NO_CONTRACT, NO_CONTRACT],
  ['Low Bid', NO_MEASURE, 'Below the minimum salary'],
]

/** A link's parameters, by name, whatever order it writes them in. */
function paramsOf(url: string) {
  return Object.fromEntries(new URLSearchParams(url.split('?')[1]))
}

/** The board's table of hitters, once the board has rendered. */
async function boardTable() {
  return screen.findByRole('table', { name: 'Hitters, 2027 projection' })
}

/** Each hitter on `board`, with their surplus value and break-even salary, in the board's order. */
function values(board: HTMLElement) {
  return rowsOf(board).map((row) => [row.Hitter, row[SURPLUS_VALUE], row[BREAK_EVEN]])
}

test('changing an assumption values every hitter again at once, and the board re-sorts by the new values', async () => {
  const { url } = renderRoute('/?sort=surplus-value', SAMPLE)
  const board = await boardTable()
  expect(values(board)).toEqual([
    ['Tess Control', '$33.47M', NO_MEASURE],
    ['Gil Guarantee', '$8.81M', NO_MEASURE],
    ['Fran Agent', NO_MEASURE, 'Up to $11.78M a year'],
    ['Nate Nocontract', NO_CONTRACT, NO_CONTRACT],
    ['Low Bid', NO_MEASURE, 'Below the minimum salary'],
  ])

  // At $20M a win, Gil's 3.0 is worth $60M in 2027 and $63M in 2028 against his $30M: $61.43M in
  // 2027's dollars. Tess's 2.0 is worth $40M and $42M, of which she's paid 19%, then 32%: $59.6M.
  // Fran's break-even salary is 3 × $20M over the same discounts: $20.98M.
  fireEvent.change(screen.getByRole('spinbutton', { name: PER_WAR }), { target: { value: '20' } })

  expect(values(board)).toEqual([
    ['Gil Guarantee', '$61.43M', NO_MEASURE],
    ['Tess Control', '$59.6M', NO_MEASURE],
    ['Fran Agent', NO_MEASURE, 'Up to $20.98M a year'],
    ['Nate Nocontract', NO_CONTRACT, NO_CONTRACT],
    ['Low Bid', NO_MEASURE, 'Below the minimum salary'],
  ])
  expect(url()).toBe('/?perWar=20&sort=surplus-value')
})

test('rendering the board from a copied link reproduces its assumptions, in the values and in the panel', async () => {
  // Over four years at $20M a win, Fran's break-even salary is 4 × $20M over the four seasons'
  // discounts, 1 + 1/1.05 + 1/1.05² + 1/1.05³: $21.49M a year.
  renderRoute('/?perWar=20&contractYears=4', SAMPLE)
  const board = await boardTable()

  expect(rowsOf(board).map((row) => [row.Hitter, row[SURPLUS_VALUE], row['Break-even salary (4 years)']])).toEqual([
    ['Gil Guarantee', '$61.43M', NO_MEASURE],
    ['Tess Control', '$59.6M', NO_MEASURE],
    ['Fran Agent', NO_MEASURE, 'Up to $21.49M a year'],
    ['Nate Nocontract', NO_CONTRACT, NO_CONTRACT],
    ['Low Bid', NO_MEASURE, 'Below the minimum salary'],
  ])
  expect(screen.getByRole<HTMLInputElement>('spinbutton', { name: PER_WAR }).value).toBe('20')
  expect(screen.getByRole<HTMLInputElement>('spinbutton', { name: CONTRACT_LENGTH }).value).toBe('4')
})

test('rendering the comparison from a copied link reproduces its assumptions', async () => {
  renderRoute('/compare?shortlist=1,3&compare=1,3&perWar=20&contractYears=4', SAMPLE)
  const table = await screen.findByRole('table', { name: '2027 projection' })

  const row = (label: string) =>
    within(within(table).getByRole('rowheader', { name: label }).closest('tr')!)
      .getAllByRole('cell')
      .map((cell) => cell.textContent)
  expect(row(SURPLUS_VALUE)).toEqual(['$61.43M', NO_MEASURE])
  expect(row('Break-even salary (4 years)')).toEqual([NO_MEASURE, 'Up to $21.49M a year'])
})

test("the player card's lead follows the defaults and updates with assumptions changed in the link, including payroll room and arbitration shares", async () => {
  const leadOf = () => screen.getByRole('region', { name: 'Player card' }).firstElementChild as HTMLElement

  // At the defaults ($11.23M/WAR, 5% inflation & discount, 12/19/32% arb, $780k min, 3-yr FA, $42.5M payroll room):
  // - Gil Guarantee (3.0 WAR, $30M/yr 2027–28): MV 2×33.69 = $67.38M, Sal 30 + 30/1.05 = $58.57M, SV $8.81M.
  //   2027 salary $30.0M Sourced fits $42.5M.
  // - Tess Control (2.0 WAR, team control through 2028, arb2–3): MV 2×22.46 = $44.92M, Sal 0.19×22.46 + 0.32×22.46 = $11.45M, SV $33.47M.
  //   2027 salary $4.27M Estimated fits $42.5M.
  // - Fran Agent (1.0 WAR, free agent): MV 3×11.23 = $33.69M, break-even $11.78M/yr, 2027 At break-even fits $42.5M.
  // - Low Bid (0.0 WAR, free agent): MV $0, Below the minimum salary, 2027 $780,000 Break-even fits $42.5M.
  // - Nate Nocontract: No contract on file.
  renderRoute('/', SAMPLE)
  let board = await boardTable()
  expect(leadOf().textContent).toContain('Guaranteed contract through 2028')
  expect(leadOf().textContent).toContain('Surplus value, 2027–28, in 2027 dollars')
  expect(leadOf().textContent).toContain('Market value$67.38M')
  expect(leadOf().textContent).toContain('Salary Sourced−$58.57M')
  expect(leadOf().textContent).toContain('Surplus value$8.81M')
  expect(leadOf().textContent).toContain('Salary:$30.0M Sourced, Fits $42.5M payroll room')

  fireEvent.click(within(board).getByRole('button', { name: 'Tess Control' }))
  expect(leadOf().textContent).toContain('Team control through 2028')
  expect(leadOf().textContent).toContain('Market value$44.92M')
  expect(leadOf().textContent).toContain('Salary Estimated−$11.45M')
  expect(leadOf().textContent).toContain('Estimated: arbitration years 2 and 3 at 19% and 32% of market value.')
  expect(leadOf().textContent).toContain('Surplus value$33.47M')
  expect(leadOf().textContent).toContain('Salary:$4.27M Estimated, Fits $42.5M payroll room')

  fireEvent.click(within(board).getByRole('button', { name: 'Fran Agent' }))
  expect(leadOf().textContent).toContain('Break-even salary over 3 years, 2027–29')
  expect(leadOf().textContent).toContain('Market value, in 2027 dollars$33.69M')
  expect(leadOf().textContent).toContain('Break-even salaryUp to $11.78M a year')
  expect(leadOf().textContent).toContain('Salary:At break-even Break-even, Fits $42.5M payroll room')

  fireEvent.click(within(board).getByRole('button', { name: 'Low Bid' }))
  expect(leadOf().textContent).toContain('Break-even salaryBelow the minimum salary')
  expect(leadOf().textContent).toContain('Salary:$780,000 Break-even, Fits $42.5M payroll room')

  fireEvent.click(within(board).getByRole('button', { name: 'Nate Nocontract' }))
  expect(leadOf().textContent).toContain('No contract on file')
  expect(leadOf().textContent).not.toContain('Salary:')
  cleanup()

  // With perWar=20, contractYears=4, minSalary=900000, arb2=30, arb3=50, payroll=20 in the link:
  // - Gil Guarantee: MV 2×60 = $120.0M, Sal $58.57M, SV $61.43M; $30.0M is Over $20.0M payroll room.
  // - Tess Control: MV 2×40 = $80.0M, Sal (0.3 + 0.5)×40 = $32.0M, SV $48.0M;
  //   rule line updates to 30% and 50%; 2027 salary $12.0M Fits $20.0M payroll room.
  // - Fran Agent: MV 4×20 = $80.0M, break-even $21.49M/yr → Over $20.0M payroll room.
  // - Low Bid: still below minimum salary, so payroll fit counts $900,000, Fits $20.0M payroll room.
  renderRoute('/?perWar=20&contractYears=4&minSalary=900000&arb2=30&arb3=50&payroll=20', SAMPLE)
  board = await boardTable()
  expect(leadOf().textContent).toContain('Market value$120.0M')
  expect(leadOf().textContent).toContain('Surplus value$61.43M')
  expect(leadOf().textContent).toContain('Salary:$30.0M Sourced, Over $20.0M payroll room')

  fireEvent.click(within(board).getByRole('button', { name: 'Tess Control' }))
  expect(leadOf().textContent).toContain('Market value$80.0M')
  expect(leadOf().textContent).toContain('Salary Estimated−$32.0M')
  expect(leadOf().textContent).toContain('Estimated: arbitration years 2 and 3 at 30% and 50% of market value.')
  expect(leadOf().textContent).toContain('Surplus value$48.0M')
  expect(leadOf().textContent).toContain('Salary:$12.0M Estimated, Fits $20.0M payroll room')

  fireEvent.click(within(board).getByRole('button', { name: 'Fran Agent' }))
  expect(leadOf().textContent).toContain('Break-even salary over 4 years, 2027–30')
  expect(leadOf().textContent).toContain('Market value, in 2027 dollars$80.0M')
  expect(leadOf().textContent).toContain('Break-even salaryUp to $21.49M a year')
  expect(leadOf().textContent).toContain('Salary:At break-even Break-even, Over $20.0M payroll room')

  fireEvent.click(within(board).getByRole('button', { name: 'Low Bid' }))
  expect(leadOf().textContent).toContain('Break-even salaryBelow the minimum salary')
  expect(leadOf().textContent).toContain('Salary:$900,000 Break-even, Fits $20.0M payroll room')
})

test("the player card's Value by season table follows the assumptions, for a hitter under contract and for a free agent", async () => {
  renderRoute('/?perWar=20&contractYears=4', SAMPLE)
  const board = await boardTable()
  const card = screen.getByRole('region', { name: 'Player card' })

  // Gil, the top-ranked hitter, at $20M a win: $30M of surplus in 2027, then $33M ($31.43M in
  // 2027's dollars) in 2028; 2029–32 are outside the valuation horizon and marked Not valued.
  const breakdown = within(card).getByRole('table', { name: 'Surplus value by season' })
  const rows = rowsOf(breakdown)
  expect(rows.find((row) => row.Season === '2027')?.["Surplus in 2027's dollars"]).toBe('$30.0M')
  expect(rows.find((row) => row.Season === '2028')?.["Surplus in 2027's dollars"]).toBe('$31.43M')
  expect(rows.find((row) => row.Season === 'Total')?.["Surplus in 2027's dollars"]).toBe('$61.43M')
  expect(breakdown.textContent).toContain("$33.0M in 2028's dollars")

  // Fran Agent over 4 years: 2027–30 valued at $20M grown 5% a year; 2031–32 marked Not valued.
  fireEvent.click(within(board).getByRole('button', { name: 'Fran Agent' }))
  const market = within(card).getByRole('table', { name: 'Market value by season' })
  const marketRows = rowsOf(market)
  expect(marketRows.find((row) => row.Season === '2027')?.['Market value']).toBe('$20.0M')
  expect(marketRows.find((row) => row.Season === '2030')?.['Market value']).toBe('$23.15M')
  expect(marketRows.find((row) => row.Season === '2031')?.['Market value']).toBe('—Not valued')
})

test("a link's assumptions that aren't numbers, or are outside what each accepts, fall back to the defaults, with the notice naming them", async () => {
  // Arbitration takes 0–100% of market value, the contract length whole years from 1 to 6, and
  // payroll room $0–$500M. An empty value means the default, without a notice.
  const { url } = renderRoute('/?perWar=abc&arb1=150&discount=&contractYears=2.5&payroll=-5', SAMPLE)
  const board = await boardTable()

  expect(screen.getByRole('alert').textContent).toBe(
    "This link had values the board can't use, so it's ignored them: perWar=abc, arb1=150, contractYears=2.5, and payroll=-5.",
  )
  expect(values(board)).toEqual(BOARD_AT_DEFAULTS)
  expect(screen.getByRole<HTMLInputElement>('spinbutton', { name: PER_WAR }).value).toBe('11.23')

  // The next change drops them from the link, and the notice with them.
  fireEvent.click(screen.getByRole('radio', { name: /^All hitters \(/ }))
  expect(url()).toBe('/?all=true')
  expect(screen.queryByRole('alert')).toBeNull()
})

test("the comparison falls back to the defaults for a link's assumptions it can't use, with its notice naming them", async () => {
  // Dollars per Projected WAR (approx.) takes $1M–$50M.
  renderRoute('/compare?shortlist=1,3&compare=1,3&perWar=0.5', SAMPLE)
  const table = await screen.findByRole('table', { name: '2027 projection' })

  expect(screen.getByRole('alert').textContent).toBe(
    "This link had values the comparison can't use, so it's ignored them: perWar=0.5.",
  )
  const surplus = within(within(table).getByRole('rowheader', { name: SURPLUS_VALUE }).closest('tr')!)
  expect(surplus.getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['$8.81M', NO_MEASURE])
})


test('the board lists each assumption that differs from its default, and Reset assumptions returns every one to it', async () => {
  const { url } = renderRoute(
    '/?perWar=20&arb1=35&payroll=60&all=true&sort=surplus-value&shortlist=1,2&compare=1,2',
    SAMPLE,
  )
  const board = await boardTable()
  const changed = screen.getByRole('region', { name: 'Changed assumptions' })

  expect(within(changed).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
    'Dollars per Projected WAR (approx.): $20.0M, default $11.23M',
    'Arbitration year 1: 35% of market value, default 12% of market value',
    'Payroll room for 2027: $60.0M, default $42.5M',
  ])

  fireEvent.click(within(changed).getByRole('button', { name: 'Reset assumptions' }))

  // The filters, the sort, the shortlist and the comparison's choice stay as they were.
  expect(paramsOf(url())).toEqual({ all: 'true', sort: 'surplus-value', shortlist: '1,2', compare: '1,2' })
  expect(values(board)).toEqual([
    ['Tess Control', '$33.47M', NO_MEASURE],
    ['Gil Guarantee', '$8.81M', NO_MEASURE],
    ['Fran Agent', NO_MEASURE, 'Up to $11.78M a year'],
    ['Nate Nocontract', NO_CONTRACT, NO_CONTRACT],
    ['Low Bid', NO_MEASURE, 'Below the minimum salary'],
  ])
  expect(screen.queryByRole('region', { name: 'Changed assumptions' })).toBeNull()
  // The button has gone, so focus goes to the panel, where the assumptions are set.
  expect(document.activeElement?.textContent).toBe('Assumptions')
})

test("at the defaults, even spelled out in a link, the board doesn't say any assumption has changed", async () => {
  renderRoute('/?perWar=11.23&payroll=42.5', SAMPLE)
  const board = await boardTable()

  expect(values(board)).toEqual(BOARD_AT_DEFAULTS)
  expect(screen.queryByRole('region', { name: 'Changed assumptions' })).toBeNull()
})

test('the comparison lists each assumption that differs from its default too, and its reset keeps the comparison', async () => {
  const { url } = renderRoute('/compare?shortlist=1,3&compare=1,3&contractYears=4', SAMPLE)
  const table = await screen.findByRole('table', { name: '2027 projection' })
  const changed = screen.getByRole('region', { name: 'Changed assumptions' })

  expect(within(changed).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
    'Free-agent contract length: 4 years, default 3 years',
  ])

  fireEvent.click(within(changed).getByRole('button', { name: 'Reset assumptions' }))

  expect(url()).toBe('/compare?shortlist=1,3&compare=1,3')
  expect(within(table).getByRole('rowheader', { name: BREAK_EVEN })).toBeTruthy()
  expect(screen.queryByRole('region', { name: 'Changed assumptions' })).toBeNull()
  // The button has gone, so focus goes to the top of the page.
  expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1, name: 'Comparison' }))
})


test("the assumptions and the comparison's choice go with the AGM from the comparison to the board and back", async () => {
  const { url } = renderRoute('/compare?shortlist=1,2,3&compare=1,3&perWar=20', SAMPLE)
  await screen.findByRole('table', { name: '2027 projection' })

  // Choosing another hitter keeps the assumptions.
  fireEvent.click(screen.getByRole('checkbox', { name: 'Tess Control' }))
  expect(paramsOf(url())).toEqual({ shortlist: '1,2,3', compare: '1,3,2', perWar: '20' })

  fireEvent.click(screen.getByRole('link', { name: 'Back to the shortlist' }))
  const board = await boardTable()
  expect(paramsOf(url())).toEqual({ shortlist: '1,2,3', shortlistOnly: 'true', compare: '1,3,2', perWar: '20' })
  expect(values(board)).toEqual([
    ['Gil Guarantee', '$61.43M', NO_MEASURE],
    ['Tess Control', '$59.6M', NO_MEASURE],
    ['Fran Agent', NO_MEASURE, 'Up to $20.98M a year'],
  ])

  // A change on the board keeps them too. The first Compare the shortlist, before the board.
  fireEvent.click(screen.getByRole('radio', { name: /^All hitters \(/ }))
  fireEvent.click(screen.getAllByRole('link', { name: 'Compare the shortlist' })[0]!)
  const table = await screen.findByRole('table', { name: '2027 projection' })
  expect(paramsOf(url())).toEqual({ shortlist: '1,2,3', compare: '1,3,2', perWar: '20' })
  expect(within(table).getAllByRole('columnheader').map((header) => header.textContent)).toEqual([
    'Gil Guarantee',
    'Fran Agent',
    'Tess Control',
  ])
  const surplus = within(within(table).getByRole('rowheader', { name: SURPLUS_VALUE }).closest('tr')!)
  expect(surplus.getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['$61.43M', NO_MEASURE, '$59.6M'])
})

test("the comparison's links to the board carry the assumptions when too few hitters are pinned to compare", async () => {
  renderRoute('/compare?shortlist=1&perWar=20', SAMPLE)
  expect((await screen.findByRole('link', { name: 'the board' })).getAttribute('href')).toBe('/?shortlist=1&perWar=20')
  expect(screen.getByRole('link', { name: 'Back to the shortlist' }).getAttribute('href')).toBe(
    '/?shortlist=1&shortlistOnly=true&perWar=20',
  )
})

test('with no one pinned, the link from the comparison to the board carries the assumptions', async () => {
  renderRoute('/compare?contractYears=4', SAMPLE)
  expect((await screen.findByRole('link', { name: 'the board' })).getAttribute('href')).toBe('/?contractYears=4')
})

test('unpinning a hitter on the board takes them out of the comparison too', async () => {
  const { url } = renderRoute('/?shortlist=1,2,3&compare=1,3', SAMPLE)
  const board = await boardTable()

  fireEvent.click(within(board).getByRole('button', { name: 'Pin Gil Guarantee' }))

  expect(paramsOf(url())).toEqual({ shortlist: '2,3', compare: '3' })
})

test("the board shows the payroll room in use, marked as changed from the default, whose reports it still cites", async () => {
  renderRoute('/?payroll=60', SAMPLE)
  await boardTable()
  const situation = screen.getByRole('region', { name: 'Where the Riverton Otters stand' })
  const details = screen.getByRole('region', { name: 'Where the Riverton Otters stand, in full' })

  expect(termsOf(situation)).toMatchObject({
    'Payroll room for 2027':
      '$60.0M Changed, changed from the default of $42.5M Sources: Riverton Gazette, November 20, 2026; River Valley ' +
      'Sports, November 28, 2026.',
  })
  expect(within(situation).getByRole('link', { name: '$60.0M' }).getAttribute('href')).toBe('#payroll-room')
  expect(within(situation).getByText('Changed').getAttribute('data-slot')).toBe('badge')

  expect(details.textContent).toContain('$60.0M Changed, changed from the default of $42.5M.')
  expect(details.textContent).toContain(
    'Sources: Otters have room to add a bat (Riverton Gazette, November 20, 2026); Otters sign a closer ' +
      '(River Valley Sports, November 28, 2026).',
  )
})

const PAYROLL_ROOM = 'Payroll room for 2027, in millions of dollars'

/** The hitters on `board`, in its order. */
function names(board: HTMLElement) {
  return rowsOf(board).map((row) => row.Hitter)
}

test("the payroll-fit filter keeps the hitters whose 2027 salary, or break-even salary, fits within payroll room, and follows it as it changes", async () => {
  const { url } = renderRoute('/', SAMPLE)
  const board = await boardTable()

  fireEvent.click(screen.getByRole('checkbox', { name: 'Fits payroll room ($42.5M)' }))

  // At $42.5M, everyone with a contract fits: Gil's $30M, Tess's estimated $4.27M, Fran's
  // break-even salary of $11.78M, and Low Bid, who would cost the $780,000 minimum salary at least.
  // Nate has no contract, so no salary that could fit.
  expect(names(board)).toEqual(['Gil Guarantee', 'Tess Control', 'Fran Agent', 'Low Bid'])
  expect(url()).toBe('/?fits=true')

  const payrollRoom = screen.getByRole('spinbutton', { name: PAYROLL_ROOM })
  fireEvent.change(payrollRoom, { target: { value: '20' } })
  expect(names(board)).toEqual(['Tess Control', 'Fran Agent', 'Low Bid'])
  expect(screen.getByRole('checkbox', { name: 'Fits payroll room ($20.0M)' })).toBeTruthy()

  fireEvent.change(payrollRoom, { target: { value: '10' } })
  expect(names(board)).toEqual(['Tess Control', 'Low Bid'])

  fireEvent.change(payrollRoom, { target: { value: '4' } })
  expect(names(board)).toEqual(['Low Bid'])

  // Less than the minimum salary: no one fits.
  fireEvent.change(payrollRoom, { target: { value: '0.5' } })
  expect(names(board)).toEqual([])
})

test('the payroll-fit filter follows the valuation: at a higher price for a win, an estimated salary and a break-even salary can outgrow payroll room', async () => {
  renderRoute('/?fits=true&payroll=15', SAMPLE)
  const board = await boardTable()
  expect(names(board)).toEqual(['Tess Control', 'Fran Agent', 'Low Bid'])

  // At $40M a win, Tess's 2027 salary is 19% of $80M, $15.2M, and Fran's break-even salary $41.97M.
  fireEvent.change(screen.getByRole('spinbutton', { name: PER_WAR }), { target: { value: '40' } })

  expect(names(board)).toEqual(['Low Bid'])
})

test('the payroll-fit filter works with the other filters, each position counts the hitters it leaves, and Clear filters turns it off', async () => {
  const { url } = renderRoute('/?fits=true&payroll=20', SAMPLE)
  const board = await boardTable()
  const positions = screen.getByRole('group', { name: 'Position' })
  const counted = () => within(positions).getAllByRole('radio').map((radio) => radio.parentElement?.textContent?.trim())

  // Only the positions with hitters left (#181).
  expect(counted()).toEqual(['All (3)', '1B (1)', '2B (1)', 'DH (1)'])

  const status = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Status' })
  fireEvent.change(status, { target: { value: [...status.options].find((option) => option.text.startsWith('Free agents ('))!.value } })
  expect(names(board)).toEqual(['Fran Agent', 'Low Bid'])

  fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
  expect(names(board)).toEqual(['Gil Guarantee', 'Tess Control', 'Fran Agent', 'Nate Nocontract', 'Low Bid'])
  // Payroll room is an assumption, not a filter, so it stays.
  expect(url()).toBe('/?payroll=20')
})

/** What describes `box`: each element its aria-describedby names, in order, separated by spaces. */
function descriptionOf(box: HTMLElement) {
  return (box.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent)
    .join(' ')
}

/** The assumptions panel, opened as the AGM opens it, by its summary. */
function openPanel() {
  fireEvent.click(screen.getByText('Assumptions', { selector: 'summary' }))
  return screen.getByRole('group', { name: 'Assumptions' })
}

test('each box in the panel is labelled with its unit, and gives its default', async () => {
  renderRoute('/?perWar=20', SAMPLE)
  await boardTable()
  const panel = openPanel()

  expect(
    within(panel)
      .getAllByRole<HTMLInputElement>('spinbutton')
      .map((box) => [box.labels?.[0]?.textContent, box.value, descriptionOf(box)]),
  ).toEqual([
    ['Minimum salary, in dollars', '780000', 'Default: $780,000'],
    [PER_WAR, '20', 'Default: $11.23M'],
    ['Salary inflation, in percent a year', '5', 'Default: 5% a year'],
    ['Arbitration year 1, in percent of market value', '12', 'Default: 12% of market value'],
    ['Arbitration year 2, in percent of market value', '19', 'Default: 19% of market value'],
    ['Arbitration year 3, in percent of market value', '32', 'Default: 32% of market value'],
    ['Discount rate, in percent a year', '5', 'Default: 5% a year'],
    [CONTRACT_LENGTH, '3', 'Default: 3 years'],
    [PAYROLL_ROOM, '42.5', 'Default: $42.5M'],
  ])
})

test("while a box holds what the board can't use, the board keeps the last value it could, the box says what it accepts, and leaving it puts that value back", async () => {
  const { url } = renderRoute('/?sort=surplus-value', SAMPLE)
  const board = await boardTable()
  const perWar = screen.getByRole<HTMLInputElement>('spinbutton', { name: PER_WAR })
  const atDefaults = values(board)
  perWar.focus()

  // Emptied, on the way to typing another value.
  fireEvent.change(perWar, { target: { value: '' } })
  expect(values(board)).toEqual(atDefaults)
  expect(url()).toBe('/?sort=surplus-value')
  expect(perWar.value).toBe('')
  expect(perWar.getAttribute('aria-invalid')).toBe('true')
  expect(descriptionOf(perWar)).toBe('Default: $11.23M Enter a number from 1 to 50.')

  // More than it accepts.
  fireEvent.change(perWar, { target: { value: '75' } })
  expect(values(board)).toEqual(atDefaults)
  expect(perWar.value).toBe('75')

  fireEvent.blur(perWar)

  expect(perWar.value).toBe('11.23')
  expect(perWar.getAttribute('aria-invalid')).toBeNull()
  expect(descriptionOf(perWar)).toBe('Default: $11.23M')

  // The contract length takes whole years only.
  const contractLength = screen.getByRole<HTMLInputElement>('spinbutton', { name: CONTRACT_LENGTH })
  fireEvent.change(contractLength, { target: { value: '2.5' } })
  expect(descriptionOf(contractLength)).toBe('Default: 3 years Enter a whole number from 1 to 6.')
  expect(url()).toBe('/?sort=surplus-value')
})

test('the panel works by keyboard: Tab goes from its summary through each box, then to its reset', async () => {
  renderRoute('/?perWar=20', SAMPLE)
  await boardTable()
  const panel = openPanel()
  const summary = screen.getByText('Assumptions', { selector: 'summary' })
  summary.focus()

  const visited = Array.from({ length: 10 }, () => {
    tab()
    const focused = document.activeElement as HTMLInputElement
    return focused.labels?.[0]?.textContent ?? focused.textContent
  })

  expect(visited).toEqual([
    'Minimum salary, in dollars',
    PER_WAR,
    'Salary inflation, in percent a year',
    'Arbitration year 1, in percent of market value',
    'Arbitration year 2, in percent of market value',
    'Arbitration year 3, in percent of market value',
    'Discount rate, in percent a year',
    CONTRACT_LENGTH,
    PAYROLL_ROOM,
    'Reset assumptions',
  ])
  expect(panel.contains(document.activeElement)).toBe(true)

  fireEvent.click(document.activeElement!)

  expect(screen.getByRole<HTMLInputElement>('spinbutton', { name: PER_WAR }).value).toBe('11.23')
  // At the defaults the reset is off, so focus goes back to the summary.
  expect(document.activeElement).toBe(summary)
})

test('closed, the panel is one Tab stop, its summary, and its boxes are out of the way', async () => {
  renderRoute('/', SAMPLE)
  await boardTable()
  const summary = screen.getByText('Assumptions', { selector: 'summary' })
  summary.focus()

  tab()

  expect(document.activeElement).toBe(screen.getByRole('searchbox', { name: 'Search by name' }))
})

test('a link leaves an assumption out at its default: one spelled out goes at the next change, and typing the default back takes it out', async () => {
  const { url } = renderRoute('/?perWar=11.23&inflation=4', SAMPLE)
  await boardTable()

  fireEvent.click(screen.getByRole('radio', { name: /^All hitters \(/ }))
  expect(url()).toBe('/?inflation=4&all=true')

  fireEvent.change(screen.getByRole('spinbutton', { name: 'Salary inflation, in percent a year' }), {
    target: { value: '5' },
  })
  expect(url()).toBe('/?all=true')
})

test("a hitter who doesn't play 2027 under their contract doesn't fit payroll room, whatever it's left owing", async () => {
  // At $11.23M a win, each is worth more in 2027 than their contract would keep them for, so each
  // leaves before it starts.
  // - Opal Option's club option on 2027, at $20M with a $3M buyout, is declined: her $11.23M market
  //   value is below the price less the buyout, $17M. The $3M buyout is owed, but she's gone.
  // - Nell Nobuyout's club option on 2027, at $20M with no buyout, is declined, and nothing is owed.
  // - Otto Optout is owed $5M in 2027 and 2028, and takes the opt-out after 2026: his 3.0 is worth
  //   $33.69M in 2027.
  // Rey Regular is owed $4M in 2027, which fits $5M of payroll room.
  const option = (buyout: number) => ({ season: 2027, kind: 'club' as const, price: 20_000_000, buyout })
  const leaving: Snapshot = {
    ...SNAPSHOT_WITHOUT_DATA,
    hitters: [
      hitter(1, 'Otto Optout', 'SS', 3.0,
        guaranteedWith('SEA', { seasons: [2027, 2028], dollars: 5_000_000, optOutsAfter: [2026] })),
      hitter(2, 'Opal Option', '1B', 1.0, guaranteedWith('SEA', { seasons: [], dollars: 0, options: [option(3_000_000)] })),
      hitter(3, 'Nell Nobuyout', '2B', 1.0, guaranteedWith('SEA', { seasons: [], dollars: 0, options: [option(0)] })),
      hitter(4, 'Rey Regular', '3B', 0.5, guaranteedWith('SEA', { seasons: [2027], dollars: 4_000_000 })),
    ],
  }
  renderRoute('/?fits=true&payroll=5', leaving)
  const board = await boardTable()

  expect(names(board)).toEqual(['Rey Regular'])
})
