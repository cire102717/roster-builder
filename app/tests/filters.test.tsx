/** Seam 4: the board's filters (#181), in the board route rendered whole from a sample snapshot: the
 * list tabs on the board's title bar, the seven filters above it, and the status line that says what
 * they're set to. */

import { fireEvent, screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import type { Pool } from '../src/club.ts'
import type { Position } from '../src/positions.ts'
import type { Contract, Hitter, Snapshot, TradeReport } from '../src/snapshot/snapshot.gen.ts'
import { freeAgent, guaranteed, report, teamControl } from './contracts.ts'
import { projectedThrough2032 } from './projections.ts'
import { TAB_STOPS } from '../smoke/tab-stops.ts'
import { renderRoute, rowsOf, SNAPSHOT_WITHOUT_DATA, tab } from './routes.tsx'

/** A hitter with `war` Projected WAR (approx.) in each season from 2027 to 2032, which ranks the
 * board, and `contract` and `trade_report`. Their lines are filler, the same for every hitter. */
function hitter(
  mlbam_id: number,
  name: string,
  position: Position,
  war: number,
  contract: Contract | null = null,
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

const TALKS: TradeReport = { summary: 'Their team has reportedly listened on trade offers.', sources: [report('talks')] }

// Five hitters, ranked as listed. The club's three targets are at its two needs, 3B and CF: a free
// agent, a hitter in trade talks and one under contract. The other two aren't targets.
const DEE = hitter(4, 'Dee Catcher', 'C', 5)
const ANN = hitter(1, 'Ann Free', '3B', 4, freeAgent())
const BEN = hitter(2, 'Ben Talks', '3B', 3, teamControl('SEA', 2029), TALKS)
const CAL = hitter(3, 'Cal Signed', 'CF', 2, guaranteed('NYY', [2027, 2028]))
const EVE = hitter(5, 'Eve Center', 'CF', 1)
const SAMPLE: Snapshot = { ...SNAPSHOT_WITHOUT_DATA, hitters: [DEE, ANN, BEN, CAL, EVE] }
const POOL: Pool = {
  positional_needs: [
    { position: '3B', club_best: 0.5, regulars_median: 2 },
    { position: 'CF', club_best: 1, regulars_median: 1.5 },
  ],
  targets: [ANN.mlbam_id, BEN.mlbam_id, CAL.mlbam_id],
}

test('the tabs on the board choose its list, the targets, all hitters or the shortlist, each with its count', async () => {
  const { url } = renderRoute('/?shortlist=4', SAMPLE, undefined, POOL)
  const list = await screen.findByRole('group', { name: 'List' })
  const tabs = within(list).getAllByRole<HTMLInputElement>('radio')
  expect(tabs.map((tab) => [tab.labels?.[0]?.textContent, tab.checked])).toEqual([
    ['Targets (3)', true],
    ['All hitters (5)', false],
    ['Shortlist (1)', false],
  ])
  expect(hitters()).toEqual(['Ann Free', 'Ben Talks', 'Cal Signed'])

  fireEvent.click(within(list).getByRole('radio', { name: 'All hitters (5)' }))
  expect(linkParams(url())).toEqual({ shortlist: '4', all: 'true' })
  expect(hitters()).toEqual(['Dee Catcher', 'Ann Free', 'Ben Talks', 'Cal Signed', 'Eve Center'])

  // The shortlist is every pinned hitter, a target or not.
  fireEvent.click(within(list).getByRole('radio', { name: 'Shortlist (1)' }))
  expect(linkParams(url())).toEqual({ shortlist: '4', shortlistOnly: 'true' })
  expect(hitters()).toEqual(['Dee Catcher'])

  fireEvent.click(within(list).getByRole('radio', { name: 'Targets (3)' }))
  expect(linkParams(url())).toEqual({ shortlist: '4' })
})

test('a link written before the tabs opens on the list it named: Shortlist only, with or without all hitters, is the shortlist', async () => {
  renderRoute('/?shortlist=4,1&shortlistOnly=true', SAMPLE, undefined, POOL)
  const list = await screen.findByRole('group', { name: 'List' })

  expect(within(list).getByRole<HTMLInputElement>('radio', { name: 'Shortlist (2)' }).checked).toBe(true)
  expect(hitters()).toEqual(['Dee Catcher', 'Ann Free'])
})

test('Position offers only the positions with hitters in the list, and At a need with the targets and all hitters', async () => {
  const { url } = renderRoute('/?shortlist=4,1', SAMPLE, undefined, POOL)
  // The targets: two at 3B and one at CF, both needs.
  expect(await positionChoices()).toEqual([
    ['All (3)', true],
    ['At a need (3)', false],
    ['3B (2)', false],
    ['CF (1)', false],
  ])

  // All hitters: Dee at C and Eve at CF too. At a need, 3B and CF, lists four.
  fireEvent.click(screen.getByRole('radio', { name: 'All hitters (5)' }))
  expect(await positionChoices()).toEqual([
    ['All (5)', true],
    ['At a need (4)', false],
    ['C (1)', false],
    ['3B (2)', false],
    ['CF (2)', false],
  ])
  fireEvent.click(screen.getByRole('radio', { name: 'At a need (4)' }))
  expect(linkParams(url())).toEqual({ shortlist: '4,1', all: 'true', need: 'true' })
  expect(hitters()).toEqual(['Ann Free', 'Ben Talks', 'Cal Signed', 'Eve Center'])
  // Choosing a position turns At a need off: they're one control.
  fireEvent.click(screen.getByRole('radio', { name: 'C (1)' }))
  expect(linkParams(url())).toEqual({ shortlist: '4,1', all: 'true', position: 'C' })
  fireEvent.click(screen.getByRole('radio', { name: 'All (5)' }))
  expect(linkParams(url())).toEqual({ shortlist: '4,1', all: 'true' })

  // The shortlist: Dee at C and Ann at 3B. At a need isn't offered.
  fireEvent.click(screen.getByRole('radio', { name: 'Shortlist (2)' }))
  expect(await positionChoices()).toEqual([['All (2)', true], ['C (1)', false], ['3B (1)', false]])
})

test('a position or At a need a link chose shows, even where the list has no one there', async () => {
  renderRoute('/?position=SS', SAMPLE, undefined, POOL)
  expect(await positionChoices()).toEqual([
    ['All (3)', false],
    ['At a need (3)', false],
    ['3B (2)', false],
    ['SS (0)', true],
    ['CF (1)', false],
  ])
  expect(screen.getByText('No hitters match these filters.')).toBeTruthy()
})

test('Status merges the contract and market filters into one choice, each with its count, and writes them as links always have', async () => {
  const { url } = renderRoute('/', SAMPLE, undefined, POOL)
  const box = await screen.findByRole<HTMLSelectElement>('combobox', { name: 'Status' })
  // Among the targets: Ann a free agent; Ben under contract in trade talks; Cal under contract.
  expect(options(box)).toEqual([
    'Any (3)',
    'Free agents & in trade talks (2)',
    'Free agents (1)',
    'In trade talks (1)',
    'Under contract (2)',
  ])

  const choose = (label: string, params: Record<string, string>, listed: string[]) => {
    fireEvent.change(box, { target: { value: [...box.options].find((option) => option.text.startsWith(label))!.value } })
    expect(linkParams(url())).toEqual(params)
    expect(hitters()).toEqual(listed)
  }
  choose('Free agents & in trade talks', { market: 'true' }, ['Ann Free', 'Ben Talks'])
  choose('Free agents (', { contract: 'free-agent' }, ['Ann Free'])
  choose('In trade talks', { contract: 'under-contract', market: 'true' }, ['Ben Talks'])
  choose('Under contract', { contract: 'under-contract' }, ['Ben Talks', 'Cal Signed'])
  choose('Any', {}, ['Ann Free', 'Ben Talks', 'Cal Signed'])
})

test("Status leaves out a choice with no one in the list, unless a link chose it, and a link's contract and market filters choose it", async () => {
  // At CF, only Cal, under contract.
  renderRoute('/?position=CF&contract=free-agent&market=true', SAMPLE, undefined, POOL)
  const box = await screen.findByRole<HTMLSelectElement>('combobox', { name: 'Status' })

  // A link with both lists the free agents, every one of whom is in the market.
  expect(box.selectedOptions[0]?.text).toBe('Free agents (0)')
  expect(options(box)).toEqual(['Any (1)', 'Free agents (0)', 'Under contract (1)'])
})

// Links written before the filters were one row (#181) list the same hitters. Among them: Ann, a free
// agent at 3B; Ben, under contract at 3B, in trade talks; Cal under contract at CF; Eve, with no
// contract, at CF; and Dee, with none, at C, which isn't a need.
test.each([
  ['/?all=true&need=true&contract=under-contract', ['Ben Talks', 'Cal Signed'], 'At a need (2)', 'Under contract (2)'],
  ['/?all=true&market=true&position=3B', ['Ann Free', 'Ben Talks'], '3B (2)', 'Free agents & in trade talks (2)'],
  ['/?contract=free-agent&market=true', ['Ann Free'], 'All (1)', 'Free agents (1)'],
  ['/?all=true&need=true&position=C', [], 'C (0)', 'Any (0)'],
  ['/?shortlist=4,1&shortlistOnly=true&all=true&contract=free-agent', ['Ann Free'], 'All (1)', 'Free agents (1)'],
])('a link written before the one row, %s, lists the hitters it did and shows its filters', async (path, listed, position, status) => {
  renderRoute(path, SAMPLE, undefined, POOL)
  const box = await screen.findByRole<HTMLSelectElement>('combobox', { name: 'Status' })

  expect(hitters()).toEqual(listed)
  expect((await positionChoices()).find(([, chosen]) => chosen)?.[0]).toBe(position)
  expect(box.selectedOptions[0]?.text).toBe(status)
})

test('the status line names the list and each filter set, as the printout does, and Clear filters shows only while one is', async () => {
  renderRoute('/', SAMPLE, undefined, POOL)
  const status = await screen.findByRole('status')
  expect(status.textContent).toBe('Showing 3 of 3 targets, sorted by 2027 Projected WAR (approx.), highest first.')
  expect(screen.queryByRole('button', { name: 'Clear filters' })).toBeNull()

  // At the defaults, Ann Free's break-even salary is 4 × $11.23M = $44.92M a year (inflation and
  // discounting cancel), more than the fake club's $42.5M. Ben Talks's 2027 salary, $780,000, fits.
  fireEvent.click(screen.getByRole('radio', { name: '3B (2)' }))
  fireEvent.click(screen.getByRole('checkbox', { name: /^Fits payroll room/ }))
  expect(status.textContent).toBe(
    'Showing 1 of 3 targets, filtered to: 3B; fits payroll room ($42.5M), sorted by 2027 Projected WAR (approx.), highest first.',
  )

  // Clearing leaves the list, and focus goes to the name search.
  fireEvent.click(screen.getByRole('radio', { name: 'All hitters (5)' }))
  fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
  expect(status.textContent).toBe('Showing 5 of 5 hitters, sorted by 2027 Projected WAR (approx.), highest first.')
  expect(document.activeElement).toBe(screen.getByRole('searchbox', { name: 'Search by name' }))
  expect(screen.queryByRole('button', { name: 'Clear filters' })).toBeNull()

  fireEvent.click(screen.getByRole('radio', { name: 'Shortlist (0)' }))
  expect(status.textContent).toBe('Showing 0 of 0 pinned hitters, sorted by 2027 Projected WAR (approx.), highest first.')
})

test('Tab goes through the filters, then the title bar, then past the column headers', async () => {
  renderRoute('/?shortlist=1&minAge=20', SAMPLE, undefined, POOL)
  await screen.findByRole('group', { name: 'List' })
  const order = [...document.querySelectorAll<HTMLElement>(TAB_STOPS)]
  const names = order.map(nameOf)
  const from = names.indexOf('Search by name')

  expect(names.slice(from, from + 14)).toEqual([
    'Search by name',
    'All (3)',
    'Status',
    'Flagged',
    'Fits payroll room ($42.5M)',
    'Minimum age in 2027',
    'Maximum age in 2027',
    'Minimum 2026 PA',
    'Clear filters',
    'Targets (3)',
    'Compare the shortlist',
    '2027 projection',
    'Skip to hitters',
    'Hitter',
  ])
})

test('the second Compare the shortlist, after the board, shows only while it has focus, two Tabs from the hitter on the player card', async () => {
  renderRoute('/?shortlist=1', SAMPLE, undefined, POOL)
  const links = await screen.findAllByRole('link', { name: 'Compare the shortlist' })
  expect(links.map((link) => link.classList.contains('sr-only'))).toEqual([false, true])
  expect(links[1]!.className).toContain('focus:not-sr-only')

  screen.getByRole('button', { name: 'Ann Free' }).focus()
  tab()
  tab()
  expect(document.activeElement).toBe(links[1])
})

/** Each choice Position offers, as it reads, and whether it's chosen. */
async function positionChoices() {
  const group = await screen.findByRole('group', { name: 'Position' })
  return within(group)
    .getAllByRole<HTMLInputElement>('radio')
    .map((radio) => [radio.labels?.[0]?.textContent, radio.checked])
}

/** What `control` is named, roughly as assistive technology names it: its aria-label, or its
 * label's text without the control's own, or its text. */
function nameOf(control: HTMLElement) {
  const label = (control as HTMLInputElement).labels?.[0]
  const name = control.getAttribute('aria-label') ?? (label ? label.textContent!.replace(control.textContent ?? '', '') : control.textContent)
  return name?.trim()
}

/** Each choice in `box`, as it reads. */
function options(box: HTMLSelectElement) {
  return [...box.options].map((option) => option.text)
}

/** The hitters the board lists, in order. */
function hitters() {
  return rowsOf(screen.getByRole('table', { name: /^Hitters, / })).map((row) => row.Hitter)
}

/** The parameters in `url`, a link to the board, as text. */
function linkParams(url: string) {
  return Object.fromEntries(new URL(url, 'https://board.example').searchParams)
}
