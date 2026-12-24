/** Seam 4: the Data & Sources page, rendered whole from a sample snapshot. */

import { readFileSync } from 'node:fs'
import { fireEvent, screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { seasonSpan } from '../src/format.ts'
import { committedSnapshot } from '../src/snapshot/committed.ts'
import type { Snapshot } from '../src/snapshot/snapshot.gen.ts'
import { renderRoute, SNAPSHOT_WITHOUT_DATA, unqualifiedWar } from './routes.tsx'

// The seasons as the pipeline writes them: 2022–25 from Lahman, and 2026 from Savant. The
// page only reads where each season came from, so the numbers are left as they are.
const LEAGUE = { runs_per_out: 0.17, woba_scale: 1.2, woba: 0.315 }
const WEIGHTS = { ubb: 0.7, hbp: 0.7, singles: 0.9, doubles: 1.25, triples: 1.6, hr: 2.0 }
const SAMPLE: Snapshot = {
  ...SNAPSHOT_WITHOUT_DATA,
  league: [
    { season: 2022, ...LEAGUE, weights: WEIGHTS, source: 'lahman' },
    { season: 2023, ...LEAGUE, weights: WEIGHTS, source: 'lahman' },
    { season: 2024, ...LEAGUE, weights: WEIGHTS, source: 'lahman' },
    { season: 2025, ...LEAGUE, weights: WEIGHTS, source: 'lahman' },
    { season: 2026, ...LEAGUE, weights: WEIGHTS, source: 'savant' },
  ],
}

test("the Data & Sources page credits the Lahman database, with what it's used for and its license", async () => {
  const lahman = await openSection('Lahman Baseball Database')

  expect(lahman.textContent).toContain(
    'Adapted from the Lahman Baseball Database, © 1996–2025 SABR, donated by Sean Lahman.',
  )
  expect(lahman.textContent).toContain(
    "Every hitter's batting lines for 2022–25, which take in the seasons the backtest projects from, and each of " +
      "those seasons' league context. Their names and birth years, and which players count as pitchers, from their " +
      "games pitched. Where Lahman and Savant cover the same season, Lahman's lines are used.",
  )
  expect(linkIn(lahman, 'CC BY-SA 3.0')).toBe('https://creativecommons.org/licenses/by-sa/3.0/')
  expect(linkIn(lahman, 'Lahman Baseball Database')).toBe('https://sabr.org/lahman-database/')
})

test("the Data & Sources page credits the Chadwick register, with what it's used for and its license", async () => {
  const register = await openSection('Chadwick Baseball Bureau Persons Register')

  // ODC-BY's own wording for the notice it requires.
  expect(register.textContent).toContain(
    'Contains information from the Chadwick Baseball Bureau Persons Register, which is made available under ' +
      'the ODC Attribution License.',
  )
  expect(register.textContent).toContain(
    'Linking each player across the other sources, by their MLBAM and Baseball-Reference IDs. Also the names ' +
      "and birth years of hitters Lahman hasn't published yet.",
  )
  expect(linkIn(register, 'ODC-BY 1.0')).toBe('https://opendatacommons.org/licenses/by/1-0/')
  expect(linkIn(register, 'Chadwick Baseball Bureau Persons Register')).toBe(
    'https://github.com/chadwickbureau/register',
  )
})

test("the Data & Sources page credits MLBAM for Baseball Savant, with what it's used for and its terms", async () => {
  const savant = await openSection('Baseball Savant')

  expect(savant.textContent).toContain('Data from Baseball Savant, © MLB Advanced Media, L.P. All rights reserved.')
  expect(savant.textContent).toContain(
    "Each hitter's 2026 batting lines, until Lahman publishes 2026, and their position, from their outs at each " +
      'position in 2026. Their 2026 team, the one Savant lists them under for their baserunning. Their Fielding ' +
      'Run Value and baserunning run value for 2024–26, which Projected WAR (approx.) adds. 2026\'s league ' +
      "context and run environment. Savant's 2024–25 batting lines are only compared with Lahman's, to prove the " +
      'two agree, and give the backtest its 2025 league context. Their Statcast metrics for 2026, which the upside ' +
      'flags are raised from and the player card shows, and for 2025, which the flag backtest flags hitters on.',
  )
  // MLBAM's terms, as its copyright notice words them.
  expect(savant.textContent).toContain(
    'None. The data is © MLB Advanced Media, L.P., whose terms permit only individual, non-commercial, non-bulk ' +
      'use of it.',
  )
  expect(linkIn(savant, 'Baseball Savant')).toBe('https://baseballsavant.mlb.com/')
})

test("the Data & Sources page credits Savant for the seasons the committed snapshot's build read its files for", async () => {
  // The page works the seasons out by Marcel's rule, and the pipeline reads them by its own, so the manifest, which
  // names every file the build read, holds the two together.
  const manifest = JSON.parse(readFileSync('../data/manifest.json', 'utf8')) as { source_sha256: Record<string, string> }
  const read = Object.keys(manifest.source_sha256)
    .map((path) => /^savant\/batting-(\d{4})\.csv$/.exec(path)?.[1])
    .filter((season) => season !== undefined)
    .map(Number)
    .sort()
  renderRoute('/sources', committedSnapshot)
  await screen.findByRole('heading', { level: 1, name: 'Data & Sources' })
  const savant = screen.getByRole('region', { name: 'Baseball Savant' })

  // Every file read holds run values; the latest season's batting lines are the snapshot's, and the rest are compared.
  expect(savant.textContent).toContain(
    `Fielding Run Value and baserunning run value for ${seasonSpan(read[0]!, read.at(-1)!)},`,
  )
  expect(savant.textContent).toContain(`Savant's ${seasonSpan(read[0]!, read.at(-2)!)} batting lines are only compared`)
})

test("the Data & Sources page explains why Savant's files are downloaded by hand", async () => {
  const savant = await openSection('Baseball Savant')

  expect(within(savant).getByRole('heading', { level: 3, name: 'Downloaded by hand' })).toBeTruthy()
  expect(savant.textContent).toContain(
    "MLB's terms of use forbid collecting its data with automated scripts, so nothing here does. A person " +
      "downloads each Savant file with the site's own Download CSV button. A script opens each leaderboard with " +
      'its filters set, then waits while they check the page and click. Automating that click would be the same ' +
      'thing done more slowly.',
  )
  expect(savant.textContent).toContain(
    "The raw files stay on the maintainer's computer. They aren't in the project's repository, and only fields " +
      'derived from them reach this site.',
  )
})

test('the Data & Sources page credits the contract sources and says how contract rows are drafted and checked', async () => {
  const contracts = await openSection('Contracts')

  expect(contracts.textContent).toContain(
    "News reports and club announcements. Every contract row cites the reports it's taken from.",
  )
  expect(contracts.textContent).toContain(
    "Each target's team as of the lockout, and what they're owed from 2027: nothing yet, as a free agent; the " +
      'last season of their team control; or each guaranteed season of their contract, with its options and ' +
      'opt-outs.',
  )
  expect(contracts.textContent).toContain(
    "None. Each report remains its publisher's: a row records a contract's terms in its own words and links to " +
      'the report rather than copying it.',
  )
  expect(within(contracts).getByRole('heading', { level: 3, name: 'Curated by hand' })).toBeTruthy()
  expect(contracts.textContent).toContain(
    'No source of contract data can be used without scraping, so the rows are curated by hand, for the targets ' +
      'only. Claude, an AI model, drafts each row from individual news reports and club announcements, never ' +
      "from Spotrac, Cot's Baseball Contracts, FanGraphs or Baseball-Reference. MLB Trade Rumors' reporting may " +
      "be cited for a contract's terms and a hitter's status, but never its arbitration projections: the board " +
      'estimates arbitration salaries by its own rule. The maintainer checks every row against its reports ' +
      'before it is added.',
  )
})

test('the Data & Sources page explains how trade reports are curated, non-MLBAM terms, no scraping, and human review', async () => {
  const tradeReports = await openSection('Trade reports')

  expect(tradeReports.textContent).toContain(
    "Public offseason news reports and club beat reporting. Every trade report cites the reports it's taken from.",
  )
  expect(tradeReports.textContent).toContain(
    'Noting targets under contract whose teams have been reported during the 2026–27 offseason as open to trading ' +
      'them, shopping them, listening on offers, or holding trade talks. Shown in the needs guide, on the board, ' +
      'and on the player card.',
  )
  expect(tradeReports.textContent).toContain(
    "None (and not MLBAM data). Each report remains its publisher's: a row summarizes the selling team's reported " +
      'stance in its own words and links to the report rather than copying it.',
  )
  expect(within(tradeReports).getByRole('heading', { level: 3, name: 'Curated by hand' })).toBeTruthy()
  expect(tradeReports.textContent).toContain('Nothing is scraped.')
  expect(tradeReports.textContent).toContain(
    'a person checks every row against its cited reports before it is added.',
  )
  expect(tradeReports.textContent).toContain("Absence of a trade report never means a team won't listen.")
  // No banned vocabulary outside the proper publisher name "MLB Trade Rumors".
  const withoutPublisher = (tradeReports.textContent ?? '').replaceAll('MLB Trade Rumors', '')
  expect(withoutPublisher).not.toMatch(/available|availability|gettable|bargain|trade candidate|rumor/i)
})

test("the Data & Sources page says where its stats, contracts and trade reports come from, and that nothing's scraped", async () => {
  renderRoute('/sources', SAMPLE)
  await screen.findByRole('heading', { level: 1, name: 'Data & Sources' })

  expect(screen.getByRole('main').textContent).toContain(
    'Nothing is scraped. Each stats source is a published database or a file its publisher offers for download, ' +
      'and contracts and trade reports come from news reports. No stats, contracts or trade reports come from ' +
      'FanGraphs or Baseball-Reference.',
  )
})

test("the Data & Sources page states the snapshot's license, the MLBAM exception and the code's license", async () => {
  const licenses = await openSection('Licenses')

  expect(licenses.textContent).toContain(
    "The snapshot, the data this site serves, is licensed CC BY-SA 3.0, because it's adapted from the Lahman " +
      'Baseball Database, which is share-alike. Fields derived even in part from MLBAM data are excluded from ' +
      "that license, because they're © MLB Advanced Media, L.P.: 2026's lines, league context and run " +
      "environment, each hitter's position and 2026 team, every projection and its Projected WAR (approx.), the " +
      "club's positional needs and which hitters are targets, each hitter's Statcast metrics and upside flags, and " +
      'both backtests. ' +
      "The snapshot's schema marks each of them © MLBAM.",
  )
  expect(licenses.textContent).toContain('The code is licensed MIT.')
})

test("the Data & Sources page says where a club's own data would plug in", async () => {
  const ownData = await openSection("A club's own data")

  expect(ownData.textContent).toContain(
    "The pipeline reads every source at one boundary, which is where a club's own data, such as a licensed " +
      'Statcast feed or biomechanics, would plug in. None is used here.',
  )
})

test('the Data & Sources page says the site is not affiliated with MLB or the club it is served for', async () => {
  const affiliation = await openSection('Not affiliated')

  // The fake club, so the page reads the club profile rather than naming the real one.
  expect(affiliation.textContent).toContain('Non-commercial; not affiliated with MLB or the Riverton Otters.')
})

test('every mention of WAR on the Data & Sources page says it is approximate', async () => {
  renderRoute('/sources', SAMPLE)
  await screen.findByRole('heading', { level: 1, name: 'Data & Sources' })

  expect(unqualifiedWar(screen.getByRole('main').textContent!)).toEqual([])
})

test('the site navigation leads from the board to the Data & Sources page', async () => {
  renderRoute('/', SAMPLE)
  const navigation = await screen.findByRole('navigation', { name: 'Site' })

  fireEvent.click(within(navigation).getByRole('link', { name: 'Data & Sources' }))

  await screen.findByRole('heading', { level: 1, name: 'Data & Sources' })
  expect(within(navigation).getByRole('link', { name: 'Data & Sources' }).getAttribute('aria-current')).toBe('page')
  expect(within(navigation).getByRole('link', { name: 'Board' }).getAttribute('aria-current')).toBeNull()
})

test("every page's footer leads to the Data & Sources page", async () => {
  renderRoute('/methodology', SAMPLE)
  const footer = await screen.findByRole('contentinfo')

  fireEvent.click(within(footer).getByRole('link', { name: 'Data & Sources' }))

  await screen.findByRole('heading', { level: 1, name: 'Data & Sources' })
})

/** Opens the page and returns the section with the given heading. */
async function openSection(heading: string) {
  renderRoute('/sources', SAMPLE)
  await screen.findByRole('heading', { level: 1, name: 'Data & Sources' })
  return screen.getByRole('region', { name: heading })
}

/** Where the named link in `section` leads. */
function linkIn(section: HTMLElement, name: string) {
  return within(section).getByRole('link', { name }).getAttribute('href')
}
