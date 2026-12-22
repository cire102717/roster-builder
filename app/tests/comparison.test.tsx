/** Seam 4: the comparison, in its route rendered whole from a sample snapshot. */

import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import type { Position } from '../src/positions.ts'
import type { Contract, Hitter, Snapshot } from '../src/snapshot/snapshot.gen.ts'
import { TAB_STOPS } from '../smoke/tab-stops.ts'
import { labelsAndPlaces, labelsOf, placeOf } from './charts.ts'
import { estimatedTeamControl, freeAgent, guaranteed, teamControl } from './contracts.ts'
import { projectedThrough2032 } from './projections.ts'
import { labelOf, renderRoute, rowsOf, SNAPSHOT_WITHOUT_DATA, tab, termsOf, unqualifiedWar } from './routes.tsx'

/** What a sample hitter's 2027 projection says, picked by hand. */
interface Projected {
  war: number
  age: number
  reliability: number
  pa: number
  hr: number
  sb: number
  bb: number
  so: number
  woba: number
}

/** A hitter as the pipeline writes one, with their projection and the wOBA of each season they
 * played picked by hand. The rest is filler, the same for every hitter. */
function hitter(
  mlbam_id: number,
  name: string,
  position: Position,
  projected: Projected,
  wobas: Record<number, number>,
): Hitter {
  const { war, age, reliability, ...line } = projected
  const counts = { g: 140, ab: 500, r: 70, h: 135, doubles: 27, triples: 3, rbi: 70, cs: 3, ibb: 3, hbp: 6, sh: 1,
    sf: 3, gidp: 10 }
  return {
    mlbam_id,
    contract: null,
    lahman_id: null,
    name,
    position,
    team: null,
    seasons: Object.entries(wobas).map(([season, woba]) => ({
      season: Number(season),
      source: Number(season) === 2026 ? ('savant' as const) : ('lahman' as const),
      ...counts,
      pa: 560,
      hr: 18,
      sb: 10,
      bb: 50,
      so: 120,
      woba,
    })),
    projection: {
      reliability,
      baserunning_runs_per_full_season: 0,
      fielding_runs_per_full_season: 0,
      seasons: [
        { season: 2027, age, ...counts, ...line, batting_runs: 2, baserunning_runs: 0, fielding_runs: 0,
          positional_runs: 0, replacement_runs: 16, war },
      ],
    },
  }
}

const SAMPLE: Snapshot = {
  ...SNAPSHOT_WITHOUT_DATA,
  hitters: [
    hitter(1, 'Ana Ace', 'SS',
      { war: 5.2, age: 27, reliability: 0.86, pa: 640, hr: 28, sb: 15, bb: 60, so: 120, woba: 0.36 },
      { 2022: 0.33, 2023: 0.345, 2024: 0.35, 2025: 0.365, 2026: 0.37 }),
    hitter(2, 'Ben Bat', '1B',
      { war: 3.1, age: 31, reliability: 0.82, pa: 600, hr: 32, sb: 2, bb: 70, so: 150, woba: 0.35 },
      { 2022: 0.38, 2023: 0.37, 2024: 0.36, 2025: 0.355, 2026: 0.35 }),
    hitter(3, 'Cy Mask', 'C',
      { war: 2.4, age: 29, reliability: 0.75, pa: 480, hr: 15, sb: 1, bb: 40, so: 100, woba: 0.315 },
      { 2022: 0.3, 2023: 0.31, 2024: 0.32, 2025: 0.31, 2026: 0.32 }),
    hitter(4, 'Dee Glove', 'SS',
      { war: 1.8, age: 24, reliability: 0.55, pa: 450, hr: 8, sb: 25, bb: 30, so: 90, woba: 0.3 },
      { 2025: 0.29, 2026: 0.305 }),
    hitter(5, 'Eve Eye', '2B',
      { war: 2, age: 33, reliability: 0.88, pa: 560, hr: 12, sb: 5, bb: 75, so: 80, woba: 0.325 },
      { 2022: 0.34, 2023: 0.335, 2024: 0.33, 2025: 0.325, 2026: 0.33 }),
  ],
}

// SAMPLE, with two hitters valued at the default assumptions, worked out by hand. Ana Ace and Cy Mask are under team
// control through 2029, so 2027–29 are arbitration years 1–3, paid 40, 60 and 80% of market value: Ana's surplus value
// is 5.2 × $11.23M × (0.6 + 0.4 + 0.2) = $70.08M, and Cy's is 2.4 × $11.23M × 1.2 = $32.34M. The rest have no contract,
// so no surplus value.
const VALUED: Snapshot = {
  ...SAMPLE,
  hitters: SAMPLE.hitters.map((hitter) =>
    hitter.mlbam_id === 1 || hitter.mlbam_id === 3
      ? { ...projectedThrough2032(hitter), contract: teamControl('NYY', 2029) }
      : hitter,
  ),
}

test('checking two hitters from the shortlist shows their projections side by side, and the link lists them', async () => {
  const { url } = renderRoute('/compare?shortlist=2,1,3', SAMPLE)
  const chooser = await screen.findByRole('group', { name: 'Choose two to four hitters from the shortlist' })
  // The shortlist, in the order it was pinned.
  expect(choices(chooser)).toEqual(['Ben Bat', 'Ana Ace', 'Cy Mask'])
  expect(screen.getByRole('status').textContent).toBe('Choose two hitters to compare.')

  fireEvent.click(within(chooser).getByRole('checkbox', { name: 'Ana Ace' }))
  fireEvent.click(within(chooser).getByRole('checkbox', { name: 'Ben Bat' }))

  // In the order they were chosen.
  expect(gridOf(screen.getByRole('table', { name: '2027 projection' }))).toEqual([
    ['', 'Ana Ace', 'Ben Bat'],
    ['Position', 'SS', '1B'],
    ['Age in 2027', '27', '31'],
    ['Projected WAR (approx.)', '5.2', '3.1'],
    // Neither has a contract, so each has one cell across both value rows.
    ['Surplus value', 'No contract on file', 'No contract on file'],
    ['Break-even salary (3 years)'],
    ['Reliability', '0.86', '0.82'],
    ['PA', '640', '600'],
    ['HR', '28', '32'],
    ['SB', '15', '2'],
    ['BB', '60', '70'],
    ['SO', '120', '150'],
    ['wOBA', '.360', '.350'],
  ])
  expect(url()).toBe('/compare?shortlist=2,1,3&compare=1,2')
})

test("the comparison shows each chosen hitter's contract side by side, with sourced and estimated badges, and each contract's reports cited once", async () => {
  // Ana Ace on a guaranteed contract, and Ben Bat under team control no report states.
  const contracts: Record<number, Contract> = {
    1: guaranteed('NYY', [2027]),
    2: estimatedTeamControl('TEX', 2024),
  }
  // A hitter with a contract is valued, so is projected through the valuation horizon.
  const snapshot = {
    ...SAMPLE,
    hitters: SAMPLE.hitters.map((hitter) => {
      const contract = contracts[hitter.mlbam_id]
      return contract ? { ...projectedThrough2032(hitter), contract } : hitter
    }),
  }
  renderRoute('/compare?shortlist=1,2,3&compare=1,2', snapshot)
  const section = await screen.findByRole('region', { name: 'Contracts' })
  const cited = (slug: string) => `Report: ${slug} (The Daily Example, December 1, 2026)`

  // In the order they were chosen.
  expect(within(section).getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent)).toEqual([
    'Ana Ace',
    'Ben Bat',
  ])
  const ana = within(section).getByRole('region', { name: 'Ana Ace' })
  expect(termsOf(ana)).toEqual({
    'Team as of the lockout': `NYY, from ${cited('nyy-roster')}`,
    Status: `Guaranteed contract, from ${cited('signs-extension')}`,
  })
  // One guaranteed season reads as itself.
  expect(rowsOf(within(ana).getByRole('table', { name: 'Guaranteed seasons and options' }))).toEqual([
    { Season: '2027', Salary: '$20.0M a year Sourced' },
    { Season: '2028', Salary: 'Club option: $22.0M, or a $2.0M buyout' },
  ])
  // The Status line cites the contract's report, and nothing else in the section does.
  expect(
    within(ana)
      .getAllByRole('link', { name: 'Report: signs-extension' })
      .map((link) => link.getAttribute('href')),
  ).toEqual(['https://news.example.com/signs-extension'])
  expect(termsOf(within(section).getByRole('region', { name: 'Ben Bat' }))).toEqual({
    'Team as of the lockout': `TEX, from ${cited('tex-roster')}`,
    Status: 'Team control through 2030 Estimated: their MLB debut year, 2024, plus six, because no report states when it ends',
  })
})

test("the comparison shows each hitter's value as the board does: surplus value, or a free agent's break-even salary, and no contract on file otherwise", async () => {
  // At the default assumptions, worked out by hand:
  // - Ana Ace, under team control through 2029 at 5.2 a season: 2027–29 are arbitration years
  //   1–3, paid 40, 60 and 80% of market value, so her surplus value is 5.2 × $11.23M × (0.6 +
  //   0.4 + 0.2) = $70.08M.
  // - Ben Bat, a free agent at 3.1: three seasons of 3.1 × $11.23M, discounted, are $104.439M,
  //   over the discount factors' sum, 1 + 1/1.05 + 1/1.05², 2.85941: $36.52M a year.
  // - Cy Mask has no contract.
  // - Dee Glove, a free agent worth nothing, is below the minimum salary.
  const valued: Record<number, (hitter: Hitter) => Hitter> = {
    1: (hitter) => ({ ...projectedThrough2032(hitter), contract: teamControl('NYY', 2029) }),
    2: (hitter) => ({ ...projectedThrough2032(hitter), contract: freeAgent() }),
    4: (hitter) => ({ ...projectedThrough2032(hitter, [0.0]), contract: freeAgent() }),
  }
  const snapshot = { ...SAMPLE, hitters: SAMPLE.hitters.map((hitter) => valued[hitter.mlbam_id]?.(hitter) ?? hitter) }
  renderRoute('/compare?shortlist=1,2,3,4&compare=1,2,3,4', snapshot)
  const table = await screen.findByRole('table', { name: '2027 projection' })

  // Right after Projected WAR (approx.). Cy Mask's one cell spans both rows, so the second row
  // has none of his.
  expect(gridOf(table).slice(3, 6)).toEqual([
    ['Projected WAR (approx.)', '5.2', '3.1', '2.4', '0.0'],
    ['Surplus value', '$70.08M', '—None', 'No contract on file', '—None'],
    ['Break-even salary (3 years)', '—None', 'Up to $36.52M a year', 'Below the minimum salary'],
  ])
  const noContract = within(table).getByRole('cell', { name: 'No contract on file' }) as HTMLTableCellElement
  expect(noContract.rowSpan).toBe(2)
})

test("under its table, the comparison says once that a hitter's team would want about their surplus value back in a trade, when a hitter it compares has surplus value", async () => {
  const sentence =
    'Surplus value is what a hitter is worth over their salary to any team, their own included, so their team ' +
    'would want about as much back in a trade.'
  // Both hitters have surplus value, under team control, and it's said for the table, not for each.
  renderRoute('/compare?shortlist=1,3&compare=1,3', VALUED)
  const table = await screen.findByRole('table', { name: '2027 projection' })

  expect(screen.getAllByText(sentence)).toHaveLength(1)
  expect(table.nextElementSibling?.textContent).toBe(sentence)
  cleanup()

  // Neither Ben Bat nor Dee Glove has a contract, so neither has surplus value.
  renderRoute('/compare?shortlist=2,4&compare=2,4', VALUED)
  await screen.findByRole('table', { name: '2027 projection' })
  expect(screen.queryByText(sentence)).toBeNull()
})

test('rendering the comparison from a copied link reproduces it', async () => {
  const { url } = renderRoute('/compare?shortlist=2,1,3,4', SAMPLE)
  const chooser = await screen.findByRole('group', { name: 'Choose two to four hitters from the shortlist' })
  fireEvent.click(within(chooser).getByRole('checkbox', { name: 'Dee Glove' }))
  fireEvent.click(within(chooser).getByRole('checkbox', { name: 'Cy Mask' }))
  fireEvent.click(within(chooser).getByRole('checkbox', { name: 'Ana Ace' }))
  const link = url()
  cleanup()

  renderRoute(link, SAMPLE)

  const reopened = await screen.findByRole('group', { name: 'Choose two to four hitters from the shortlist' })
  expect(choices(reopened)).toEqual(['Ben Bat', 'Ana Ace', 'Cy Mask', 'Dee Glove'])
  expect(choices(reopened, isChecked)).toEqual(['Ana Ace', 'Cy Mask', 'Dee Glove'])
  expect(comparedHitters()).toEqual(['Dee Glove', 'Cy Mask', 'Ana Ace'])
})

test("a low reliability is badged, and Projected WAR (approx.) always says it's approximate", async () => {
  renderRoute('/compare?shortlist=4,3&compare=4,3', SAMPLE)

  const table = await screen.findByRole('table', { name: '2027 projection' })
  expect(gridOf(table).find(([label]) => label === 'Reliability')).toEqual(['Reliability', '0.55 Low', '0.75'])
  expect(unqualifiedWar(document.body.textContent!)).toEqual([])
})

test('every trend chart in a comparison is drawn on one set of scales, so the same wOBA sits at the same height in each', async () => {
  renderRoute('/compare?shortlist=1,2,3,4&compare=1,2,3,4', SAMPLE)

  const trends = await screen.findByRole('region', { name: 'Trends' })
  expect(within(trends).getAllByRole('heading', { level: 3 }).map((name) => name.textContent)).toEqual([
    'Ana Ace',
    'Ben Bat',
    'Cy Mask',
    'Dee Glove',
  ])
  const [ana, ben, cy, dee] = within(trends).getAllByRole('figure')
  // From Dee's lowest, .290 in 2025, to Ben's highest, .380 in 2022, rounded out to ticks .020 apart.
  expect(labelsOf(ana!)).toEqual(
    ['.280', '.300', '.320', '.340', '.360', '.380', '2022', '2023', '2024', '2025', '2026', '2027'],
  )
  for (const chart of [ben, cy, dee]) expect(labelsAndPlaces(chart!)).toEqual(labelsAndPlaces(ana!))
  // Ana's 2024 and Ben's 2026 were both .350, and Cy's 2022 and Dee's projection are both .300.
  expect(placeOf(ben!, '2026, .350')![1]).toBe(placeOf(ana!, '2024, .350')![1])
  expect(placeOf(dee!, '2027 projection, .300')![1]).toBe(placeOf(cy!, '2022, .300')![1])
})

test("once four hitters are checked, the rest of the shortlist can't be until one is unchecked", async () => {
  const { url } = renderRoute('/compare?shortlist=1,2,3,4,5&compare=1,2,3', SAMPLE)
  const chooser = await screen.findByRole('group', { name: 'Choose two to four hitters from the shortlist' })
  expect(choices(chooser, isDisabled)).toEqual([])

  fireEvent.click(within(chooser).getByRole('checkbox', { name: 'Dee Glove' }))

  expect(choices(chooser, isDisabled)).toEqual(['Eve Eye'])
  expect(url()).toBe('/compare?shortlist=1,2,3,4,5&compare=1,2,3,4')

  fireEvent.click(within(chooser).getByRole('checkbox', { name: 'Ben Bat' }))

  expect(choices(chooser, isDisabled)).toEqual([])
  fireEvent.click(within(chooser).getByRole('checkbox', { name: 'Eve Eye' }))
  expect(comparedHitters()).toEqual(['Ana Ace', 'Cy Mask', 'Dee Glove', 'Eve Eye'])
})

test("a link's unknown or malformed IDs, and hitters not on the shortlist, are left out of the comparison, with a notice naming them", async () => {
  // 999 is no hitter's ID, and Eve Eye, 5, isn't pinned. The shortlist's own bad ID is named too.
  const { url } = renderRoute('/compare?shortlist=1,2,3,x&compare=1,abc,999,5,3', SAMPLE)

  await screen.findByRole('group', { name: 'Choose two to four hitters from the shortlist' })
  expect(screen.getByRole('alert').textContent).toBe(
    "This link had values the comparison can't use, so it's ignored them: shortlist=x, compare=abc, and compare=999." +
      "This link chose hitters who aren't on the shortlist, so the comparison leaves them out: Eve Eye.",
  )
  expect(comparedHitters()).toEqual(['Ana Ace', 'Cy Mask'])

  fireEvent.click(screen.getByRole('checkbox', { name: 'Ben Bat' }))

  expect(screen.queryByRole('alert')).toBeNull()
  expect(url()).toBe('/compare?shortlist=1,2,3&compare=1,3,2')
})

test('a link that chooses more than four hitters compares the first four, with a notice naming who it left out', async () => {
  const { url } = renderRoute('/compare?shortlist=1,2,3,4,5&compare=5,4,3,2,1', SAMPLE)

  const chooser = await screen.findByRole('group', { name: 'Choose two to four hitters from the shortlist' })
  expect(screen.getByRole('alert').textContent).toBe(
    'This link chose more than four hitters, and a comparison takes at most four, so it leaves out Ana Ace.',
  )
  expect(comparedHitters()).toEqual(['Eve Eye', 'Dee Glove', 'Cy Mask', 'Ben Bat'])
  expect(choices(chooser, isChecked)).toEqual(['Ben Bat', 'Cy Mask', 'Dee Glove', 'Eve Eye'])
  expect(choices(chooser, isDisabled)).toEqual(['Ana Ace'])

  fireEvent.click(within(chooser).getByRole('checkbox', { name: 'Cy Mask' }))

  expect(screen.queryByRole('alert')).toBeNull()
  expect(url()).toBe('/compare?shortlist=1,2,3,4,5&compare=5,4,2')
})

test('a link that chooses one hitter says to choose another, and leads back to the shortlist', async () => {
  renderRoute('/compare?shortlist=1,2,3&compare=2', SAMPLE)

  const chooser = await screen.findByRole('group', { name: 'Choose two to four hitters from the shortlist' })
  expect(choices(chooser, isChecked)).toEqual(['Ben Bat'])
  expect(screen.queryByRole('table', { name: '2027 projection' })).toBeNull()
  expect(screen.getByRole('status').textContent).toBe('Choose one more hitter to compare.')
  // It keeps the choice, for the way back.
  expect(screen.getByRole('link', { name: 'Back to the shortlist' }).getAttribute('href')).toBe(
    '/?shortlist=1,2,3&shortlistOnly=true&compare=2',
  )

  fireEvent.click(within(chooser).getByRole('checkbox', { name: 'Cy Mask' }))

  expect(screen.getByRole('status').textContent).toBe('')
  expect(comparedHitters()).toEqual(['Ben Bat', 'Cy Mask'])
})

test('with one hitter on the shortlist, the comparison leads to the board to pin another', async () => {
  renderRoute('/compare?shortlist=3', SAMPLE)

  await screen.findByRole('group', { name: 'Choose two to four hitters from the shortlist' })
  expect(screen.getByRole('status').textContent).toBe(
    'Only one hitter is pinned to the shortlist. Pin at least one more on the board to compare.',
  )
  // The whole board, where another can be pinned, rather than the shortlist alone.
  expect(screen.getByRole('link', { name: 'the board' }).getAttribute('href')).toBe('/?shortlist=3')
})

test('with no one on the shortlist, the comparison leads to the board to pin hitters', async () => {
  renderRoute('/compare', SAMPLE)

  await screen.findByRole('heading', { level: 1, name: 'Comparison' })
  expect(screen.queryByRole('group', { name: 'Choose two to four hitters from the shortlist' })).toBeNull()
  expect(screen.getByRole('status').textContent).toBe(
    'No hitters are pinned to the shortlist. Pin them on the board, then choose two to four here.',
  )
  expect(screen.getByRole('link', { name: 'the board' }).getAttribute('href')).toBe('/')
  expect(screen.queryByRole('link', { name: 'Back to the shortlist' })).toBeNull()
})

test('a comparison reached from a board sorted by surplus value, showing the 2026 season, goes back to the shortlist sorted and shown the same way', async () => {
  const { url } = renderRoute('/?shortlist=1,2,3,5&sort=surplus-value&order=asc&view=season&perWar=12.5', VALUED)
  // The first Compare the shortlist, before the board.
  fireEvent.click((await screen.findAllByRole('link', { name: 'Compare the shortlist' }))[0]!)
  const chooser = await screen.findByRole('group', { name: 'Choose two to four hitters from the shortlist' })
  fireEvent.click(within(chooser).getByRole('checkbox', { name: 'Ana Ace' }))
  fireEvent.click(within(chooser).getByRole('checkbox', { name: 'Cy Mask' }))
  fireEvent.click(screen.getByRole('button', { name: 'Reset assumptions' }))

  // Each change the comparison makes to its own link keeps the board's sort and the season it showed.
  expect(url()).toBe('/compare?shortlist=1,2,3,5&compare=1,3&sort=surplus-value&order=asc&view=season')

  fireEvent.click(screen.getByRole('link', { name: 'Back to the shortlist' }))

  const board = await screen.findByRole('table', { name: 'Hitters, 2026 season' })
  // The lowest surplus value first, then the hitters without one, the highest Projected WAR (approx.) first.
  expect(rowsOf(board).map((row) => row.Hitter)).toEqual(['Cy Mask', 'Ana Ace', 'Ben Bat', 'Eve Eye'])
  expect(screen.getByRole('status').textContent).toBe('Showing 4 of 5 hitters, sorted by surplus value, lowest first.')
})

test("the next-step line's links to the board keep how it was sorted and whose lines it showed", async () => {
  renderRoute('/compare?shortlist=3&sort=surplus-value&order=asc&view=season', SAMPLE)

  await screen.findByRole('group', { name: 'Choose two to four hitters from the shortlist' })
  expect(screen.getByRole('link', { name: 'the board' }).getAttribute('href')).toBe(
    '/?shortlist=3&sort=surplus-value&order=asc&view=season',
  )
  cleanup()

  renderRoute('/compare?sort=surplus-value&order=asc&view=season', SAMPLE)

  await screen.findByRole('heading', { level: 1, name: 'Comparison' })
  expect(screen.getByRole('link', { name: 'the board' }).getAttribute('href')).toBe(
    '/?sort=surplus-value&order=asc&view=season',
  )
})

test("a sort the board can't use, in a comparison's link, is named by the board's notice after going back to the shortlist, and the board sorts by its default", async () => {
  renderRoute('/compare?shortlist=1,2&sort=nope', SAMPLE)

  // The comparison doesn't sort, so it leaves the sort to the board.
  await screen.findByRole('group', { name: 'Choose two to four hitters from the shortlist' })
  expect(screen.queryByRole('alert')).toBeNull()

  fireEvent.click(screen.getByRole('link', { name: 'Back to the shortlist' }))

  await screen.findByRole('table', { name: 'Hitters, 2027 projection' })
  expect(screen.getByRole('alert').textContent).toBe(
    "This link had values the board can't use, so it's ignored them: sort=nope.",
  )
  expect(screen.getByRole('status').textContent).toBe(
    'Showing 2 of 5 hitters, sorted by 2027 Projected WAR (approx.), highest first.',
  )
})

test('the comparison works by keyboard: Tab reaches each hitter that can be chosen, and Space chooses one, keeping focus', async () => {
  renderRoute('/compare?shortlist=1,2,3,4,5&compare=1,2,3', SAMPLE)
  const chooser = await screen.findByRole('group', { name: 'Choose two to four hitters from the shortlist' })
  screen.getByRole('link', { name: 'Back to the shortlist' }).focus()

  tab()
  tab()
  tab()
  tab()

  const dee = within(chooser).getByRole('checkbox', { name: 'Dee Glove' })
  expect(document.activeElement).toBe(dee)

  // Space on a checkbox clicks it.
  fireEvent.click(dee)

  expect(document.activeElement).toBe(dee)
  expect(comparedHitters()).toEqual(['Ana Ace', 'Ben Bat', 'Cy Mask', 'Dee Glove'])
  // Eve Eye can't be chosen now, so Tab passes her by.
  expect(tabStopsIn(screen.getByRole('main'))).toEqual(['Back to the shortlist', 'Ana Ace', 'Ben Bat', 'Cy Mask', 'Dee Glove'])
})

test('the five-minute flow: sort and filter the board, pin hitters to the shortlist, compare four, and go back to the shortlist as it was sorted', async () => {
  const { url } = renderRoute('/', VALUED)
  const board = await screen.findByRole('table', { name: 'Hitters, 2027 projection' })

  fireEvent.click(within(board).getByRole('button', { name: 'Surplus value' }))
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Minimum age in 2027' }), { target: { value: '25' } })
  for (const name of ['Eve Eye', 'Ana Ace', 'Cy Mask', 'Ben Bat']) {
    fireEvent.click(within(board).getByRole('button', { name: `Pin ${name}` }))
  }
  // The first Compare the shortlist, before the board.
  fireEvent.click(screen.getAllByRole('link', { name: 'Compare the shortlist' })[0]!)

  const chooser = await screen.findByRole('group', { name: 'Choose two to four hitters from the shortlist' })
  expect(choices(chooser)).toEqual(['Eve Eye', 'Ana Ace', 'Cy Mask', 'Ben Bat'])
  for (const name of ['Ana Ace', 'Ben Bat', 'Cy Mask', 'Eve Eye']) {
    fireEvent.click(within(chooser).getByRole('checkbox', { name }))
  }

  expect(comparedHitters()).toEqual(['Ana Ace', 'Ben Bat', 'Cy Mask', 'Eve Eye'])
  expect(within(screen.getByRole('region', { name: 'Trends' })).getAllByRole('figure')).toHaveLength(4)
  expect(url()).toBe('/compare?shortlist=5,1,3,2&compare=1,2,3,5&sort=surplus-value')

  fireEvent.click(screen.getByRole('link', { name: 'Back to the shortlist' }))

  // The highest surplus value first, then the hitters without one, the highest Projected WAR (approx.) first.
  const shortlist = await screen.findByRole('table', { name: 'Hitters, 2027 projection' })
  expect(rowsOf(shortlist).map((row) => row.Hitter)).toEqual(['Ana Ace', 'Cy Mask', 'Ben Bat', 'Eve Eye'])
  expect(screen.getByRole('status').textContent).toBe('Showing 4 of 5 hitters, sorted by surplus value, highest first.')
})

/** The hitters `chooser` offers, in order, by their checkboxes' labels: every one, or those `which` picks. */
function choices(chooser: HTMLElement, which: (box: HTMLInputElement) => boolean = () => true) {
  return within(chooser).getAllByRole<HTMLInputElement>('checkbox').filter(which).map(labelOf)
}

/** Whether a hitter's checkbox is checked. */
function isChecked(box: HTMLInputElement) {
  return box.checked
}

/** Whether a hitter's checkbox can't be checked. */
function isDisabled(box: HTMLInputElement) {
  return box.disabled
}

/** The hitters the comparison sets side by side, in order. */
function comparedHitters() {
  const [header] = gridOf(screen.getByRole('table', { name: '2027 projection' }))
  return header!.slice(1)
}

/** What Tab reaches in `region`, in order, each by its name: a link by its text, and a checkbox by its label. */
function tabStopsIn(region: HTMLElement) {
  return [...region.querySelectorAll<HTMLElement>(TAB_STOPS)].map((control) =>
    control instanceof HTMLInputElement ? labelOf(control) : control.textContent,
  )
}

/** Each row of `table` as the text of its cells, header cells included. */
function gridOf(table: HTMLElement) {
  return within(table)
    .getAllByRole('row')
    .map((row) => [...row.children].map((cell) => cell.textContent))
}
