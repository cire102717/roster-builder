/** Seam 4: a target's Brief (#199), in each route that shows or links to it, rendered whole from sample Briefs: the
 * Brief page, the player card, the comparison and the methodology page. The chips' popovers open and close in a
 * browser, by keyboard and by pointer, in the smoke tests (smoke/brief.spec.ts): jsdom has no popovers. */

import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import SCHEMA from '../../data/briefs.schema.json'
import type { Briefs, PublishedBrief } from '../src/briefs.gen.ts'
import type { Pool } from '../src/club.ts'
import { LONGEST_BRIEF } from '../src/design/longest-brief.ts'
import type { Hitter, Snapshot } from '../src/snapshot/snapshot.gen.ts'
import { FAKE_CLUB } from './fake-club.ts'
import { projectedThrough2032 } from './projections.ts'
import { renderRoute, SNAPSHOT_WITHOUT_DATA, termsOf } from './routes.tsx'

function hitter(mlbam_id: number, name: string): Hitter {
  const counts = {
    g: 140, pa: 600, ab: 500, r: 70, h: 135, doubles: 27, triples: 3, hr: 20, rbi: 70, sb: 10, cs: 3, bb: 50, so: 120,
    ibb: 3, hbp: 6, sh: 1, sf: 3, gidp: 10, woba: 0.33,
  }
  return projectedThrough2032({
    mlbam_id, name, position: '3B', statcast: null, upside_flags: [], lahman_id: null, team: 'BAY', contract: null,
    trade_report: null,
    seasons: [{ season: 2026, source: 'savant', ...counts }],
    projection: {
      reliability: 0.8, baserunning_runs_per_full_season: 0, fielding_runs_per_full_season: 0,
      seasons: [{
        season: 2027, age: 28, ...counts, batting_runs: 0, baserunning_runs: 0, fielding_runs: 0,
        positional_runs: 0, replacement_runs: 16, war: 3,
      }],
    },
  })
}

const SAMPLE: Snapshot = {
  ...SNAPSHOT_WITHOUT_DATA,
  hitters: [hitter(1, 'Pat Published'), hitter(2, 'Blake Blocked'), hitter(3, 'Nico Nobrief'), hitter(4, 'Otto Offpool')],
}
const POOL: Pool = { positional_needs: [], targets: [1, 2, 3] }

const WAR = '1:projected_war:2027'
const ROOM = 'RIV:1:payroll_room'
const TALKS = '1:trade_report:offseason'

const PUBLISHED: PublishedBrief = {
  status: 'published', mlbam_id: 1, name: 'Pat Published', input_hash: 'a'.repeat(64), attempts: 1,
  input_tokens: 1400, output_tokens: 380,
  summary: { text: 'Projects for 3.0 Projected WAR (approx.).', fact_ids: [WAR] },
  case_for: [
    { text: 'Fits the $42.50M room.', fact_ids: [ROOM, WAR] },
    { text: 'A <b>bold</b> <img src=x onerror=alert(1)> **claim**.', fact_ids: [WAR] },
  ],
  case_against: [
    { text: 'The asking price is high: their team wants a lot.', fact_ids: [TALKS] },
    { text: 'The projection could be wrong.', fact_ids: [WAR] },
  ],
  development_focus_areas: [
    { area: 'Lift the ball', text: 'More fly balls.', fact_ids: [WAR] },
    { area: 'Chase less', text: 'Fewer chases.', fact_ids: [WAR] },
  ],
  // Sorted by ID, as the file sorts them, so not in the order the Brief cites them.
  facts: [
    { id: WAR, label: '2027 Projected WAR (approx.)', value: 3, unit: 'war', display: '3.0', source: 'Snapshot (Marcel projection)', source_url: null },
    { id: TALKS, label: 'Current-offseason trade report', value: 'listening', unit: 'text', display: 'Listening on offers', source: 'Bay Times', source_url: 'https://www.example.com/listening' },
    { id: ROOM, label: 'Payroll room', value: 42_500_000, unit: 'dollars', display: '$42.50M', source: 'Club profile', source_url: null },
  ],
}

const BRIEFS: Briefs = {
  schema_version: 1, club: 'RIV', generated_at: '2026-12-20T12:00:00Z', snapshot_built_at: SAMPLE.built_at,
  prompt_version: 'v7', model_id: 'test.model-1',
  stats: {
    published: 2, passed_first_try: 1, retried: 1, blocked: 1, input_tokens: 4430,
    output_tokens: 1180,
  },
  briefs: [
    PUBLISHED,
    {
      status: 'blocked', mlbam_id: 2, name: 'Blake Blocked', input_hash: 'b'.repeat(64), attempts: 2,
      input_tokens: 3030, output_tokens: 800, failure_reasons: ['ungrounded_number'],
    },
    { ...PUBLISHED, mlbam_id: 4, name: 'Otto Offpool' },
  ],
}

const open = (path: string, briefs: Briefs | null = BRIEFS, snapshot = SAMPLE) =>
  renderRoute(path, snapshot, FAKE_CLUB, POOL, briefs)

const title = (name: RegExp | string) => screen.findByRole('heading', { level: 1, name })

test("a target's Brief opens with who they are, when it was written and what it's valued at", async () => {
  open('/brief/1')

  await title('Pat Published: Acquisition & Development Brief')
  const main = screen.getByRole('main')
  expect(main.textContent).toContain('3B · BAY · age 28 in 2027')
  expect(main.textContent).toContain('Written for the Riverton Otters on December 20, 2026, from data built December 10, 2026')
  expect(main.textContent).toContain("at the default assumptions, with the club's default payroll room")
  expect(main.textContent).not.toContain('has been rebuilt')
})

test('a Brief has its sections, and always says what it can’t tell the reader', async () => {
  open('/brief/1')
  await title(/^Pat Published/)

  expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)).toEqual([
    'Summary', 'The case for', 'The case against', 'Development focus areas', "What this Brief can't tell you",
    'Facts & sources',
  ])
  const areas = screen.getByRole('region', { name: 'Development focus areas' })
  expect(areas.textContent).toContain('Lift the ball')
  expect(areas.textContent).toContain('More fly balls.')
})

test('a Brief written from an older snapshot says the data has been rebuilt since', async () => {
  open('/brief/1', { ...BRIEFS, snapshot_built_at: '2026-12-01T00:00:00Z' })
  await title(/^Pat Published/)

  expect(screen.getByRole('main').textContent).toContain('has been rebuilt')
})

test("markup in a Brief is shown as text, and isn't interpreted", async () => {
  open('/brief/1')
  await title(/^Pat Published/)

  const caseFor = screen.getByRole('region', { name: 'The case for' })
  expect(caseFor.textContent).toContain('A <b>bold</b> <img src=x onerror=alert(1)> **claim**.')
  expect(caseFor.querySelector('b, img')).toBeNull()
})

test('each citation is a button that opens its fact, numbered in the order the Brief first cites it', async () => {
  open('/brief/1')
  await title(/^Pat Published/)

  const caseFor = screen.getByRole('region', { name: 'The case for' })
  const chips = within(caseFor).getAllByRole('button')
  expect(chips.map((chip) => [chip.textContent, chip.getAttribute('aria-label')])).toEqual([
    ['2', 'Fact 2: Payroll room'],
    ['1', 'Fact 1: 2027 Projected WAR (approx.)'],
    ['1', 'Fact 1: 2027 Projected WAR (approx.)'],
  ])
  const [cited] = within(screen.getByRole('region', { name: 'The case against' })).getAllByRole('button')
  const popover = document.getElementById(cited!.getAttribute('popovertarget')!)!
  expect(popover.getAttribute('popover')).toBe('auto')
  expect(popover.textContent).toContain('Current-offseason trade report: Listening on offers')
  expect(popover.querySelector('a')!.getAttribute('href')).toBe('https://www.example.com/listening')
  // Every chip opens a popover of its own, though several cite one fact.
  const targets = screen.getAllByRole('button').map((chip) => chip.getAttribute('popovertarget'))
  expect(new Set(targets).size).toBe(targets.length)
})

test('the printed list holds each fact once, under the number its citations print', async () => {
  open('/brief/1')
  await title(/^Pat Published/)

  const facts = within(screen.getByRole('region', { name: 'Facts & sources' })).getAllByRole('listitem')
  expect(facts.map((fact) => fact.textContent)).toEqual([
    '[1] 2027 Projected WAR (approx.): 3.0. Snapshot (Marcel projection)',
    '[2] Payroll room: $42.50M. Club profile',
    '[3] Current-offseason trade report: Listening on offers. Bay Times',
  ])
  const caseFor = screen.getByRole('region', { name: 'The case for' })
  expect([...caseFor.querySelectorAll('sup')].map((sup) => sup.textContent)).toEqual(['[2]', '[1]', '[1]'])
})

test('a Blocked Brief says it was blocked, and shows no prose or citations', async () => {
  open('/brief/2')

  await title('Blake Blocked: Acquisition & Development Brief')
  expect(screen.getByRole('main').textContent).toContain('This Brief was blocked. It failed the citation check twice')
  expect(screen.queryByRole('heading', { level: 2 })).toBeNull()
  expect(screen.queryByRole('button')).toBeNull()
})

test('a hitter with no Brief gets a notice that says so', async () => {
  open('/brief/3')

  await title('Nico Nobrief: Acquisition & Development Brief')
  expect(screen.getByRole('main').textContent).toContain("There's no Brief for Nico Nobrief")
})

test.each(['999', 'nobody', '1.5', '-1'])('an unknown player ID, %s, gets a notice that says so', async (id) => {
  open(`/brief/${id}`)

  await title('Acquisition & Development Brief')
  expect(screen.getByRole('main').textContent).toContain('No hitter in the data has this ID')
})

test.each(['1', '2', '999'])('with the flag off, /brief/%s says only that Briefs are unavailable', async (id) => {
  open(`/brief/${id}`, null)

  await title('Acquisition & Development Brief')
  const main = screen.getByRole('main')
  expect(main.textContent).toContain('Briefs are unavailable on this site.')
  expect(main.textContent).not.toContain('Published')
})

test('the way back to the board keeps its filters, shortlist and assumptions', async () => {
  const link = '?position=3B&minAge=25&sort=age&perWar=10&shortlist=1,2'
  const { url } = open(`/${link}`)

  fireEvent.click(await screen.findByRole('link', { name: 'Open Brief: Pat Published' }))
  await title(/^Pat Published/)
  expect(url()).toBe(`/brief/1${link}`)

  fireEvent.click(screen.getByRole('link', { name: 'Back to the board' }))
  await title('Acquisition board')
  // The board writes its own parameters in its own order.
  await waitFor(() => expect(paramsOf(url())).toEqual(paramsOf(link)))
})

function paramsOf(url: string) {
  return Object.fromEntries(new URLSearchParams(url.slice(url.indexOf('?'))))
}

test('the player card links to a Brief only for a target who has one, and only with the flag on', async () => {
  const card = async (path: string, briefs: Briefs | null) => {
    const { unmount } = open(path, briefs)
    const region = await screen.findByRole('region', { name: 'Player card' })
    const links = within(region).queryAllByRole('link', { name: /^Open Brief/ }).length
    unmount()
    return links
  }

  expect(await card('/?all=true&q=Pat', BRIEFS)).toBe(1)
  expect(await card('/?all=true&q=Blake', BRIEFS)).toBe(1)
  expect(await card('/?all=true&q=Nico', BRIEFS)).toBe(0)
  // Otto's Brief is on file, but Otto is no longer a target.
  expect(await card('/?all=true&q=Otto', BRIEFS)).toBe(0)
  expect(await card('/?all=true&q=Pat', null)).toBe(0)
})

test('the comparison links to each target’s Brief, and has no Brief row with the flag off', async () => {
  const path = '/compare?shortlist=1,2,3&compare=1,3'
  const { unmount } = open(path)
  const row = await screen.findByRole('row', { name: /^Brief/ })
  expect(within(row).getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
    '/brief/1?shortlist=1,2,3&compare=1,3',
  ])
  unmount()

  open(path, null)
  await screen.findByRole('table', { name: '2027 projection' })
  expect(screen.queryByRole('row', { name: /^Brief/ })).toBeNull()
})

test('the methodology page says how Briefs are grounded, with their versions and counts, only with the flag on', async () => {
  const { unmount } = open('/methodology')
  const section = await screen.findByRole('region', { name: 'How Briefs are grounded' })
  expect(termsOf(section)).toEqual({
    Model: 'test.model-1',
    'Prompt version': 'v7',
    'Schema version': '1',
    Published: '2',
    'Passed after one retry': '1',
    Blocked: '1',
    'Tokens read': '4,430',
    'Tokens written': '1,180',
  })
  unmount()

  open('/methodology', null)
  await title('Methodology')
  expect(screen.queryByRole('region', { name: 'How Briefs are grounded' })).toBeNull()
})

test("the /design page's Brief is as long as the schema allows", () => {
  const { PublishedBrief: brief, Claim: claim, DevelopmentFocusArea: area } = SCHEMA.$defs
  const { summary, case_for, case_against, development_focus_areas: areas, facts } = LONGEST_BRIEF
  for (const { text } of [summary, ...case_for, ...case_against]) expect(text).toHaveLength(claim.properties.text.maxLength)
  for (const focus of areas) {
    expect(focus.text).toHaveLength(area.properties.text.maxLength)
    expect(focus.area).toHaveLength(area.properties.area.maxLength)
  }
  expect(case_for).toHaveLength(brief.properties.case_for.maxItems)
  expect(case_against).toHaveLength(brief.properties.case_against.maxItems)
  expect(areas).toHaveLength(brief.properties.development_focus_areas.maxItems)
  expect(facts).toHaveLength(brief.properties.facts.maxItems)
  const cited = new Set([summary, ...case_for, ...case_against, ...areas].flatMap(({ fact_ids }) => fact_ids))
  expect(cited.size).toBe(facts.length)
})
