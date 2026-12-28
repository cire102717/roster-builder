/** Seam 4: the connector's setup page and the footer's link to it. Its example questions are also sent
 * through the connector's own seam, to the tool that answers each. */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fireEvent, screen, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { BRIEFS_FILE } from '../scripts/club-choice.ts'
import type { Briefs, ClubProfile, Pool } from '../src/club.ts'
import { connectorHandler } from '../src/connector/handler.ts'
import { committedSnapshot } from '../src/snapshot/committed.ts'
import vercel from '../vercel-projects.json'
import { committedClubPools } from './committed-clubs.ts'
import { FAKE_CLUB } from './fake-club.ts'
import { FAKE_POOL } from './fake-pool.ts'
import { renderRoute, SNAPSHOT_WITHOUT_DATA, unqualifiedWar } from './routes.tsx'

afterEach(() => vi.unstubAllGlobals())

interface Site {
  club: ClubProfile
  pool: Pool
  briefs: Briefs
}

/** Each committed club whose site serves the connector. */
const SITES: Site[] = committedClubPools()
  .filter(({ club }) => vercel.projects.some((project) => project.connector && project.club === club.abbreviation))
  .map(({ club, pool }) => ({
    club,
    pool,
    briefs: JSON.parse(readFileSync(join('../data/clubs', club.abbreviation, BRIEFS_FILE), 'utf8')) as Briefs,
  }))

async function openPage() {
  renderRoute('/connector', SNAPSHOT_WITHOUT_DATA, FAKE_CLUB, FAKE_POOL, null, true)
  await screen.findByRole('heading', { level: 1, name: 'Connect an AI assistant' })
  return screen.getByRole('main')
}

test('the header and the footer of every page link to the page', async () => {
  renderRoute('/sources', SNAPSHOT_WITHOUT_DATA, FAKE_CLUB, FAKE_POOL, null, true)
  const featured = within(await screen.findByRole('banner')).getByRole('link', { name: 'Ask the board' })
  expect(featured.getAttribute('href')).toBe('/connector')
  expect(featured.getAttribute('aria-current')).toBeNull()
  const link = within(screen.getByRole('contentinfo')).getByRole('link', { name: 'Connect an AI assistant' })
  expect(link.getAttribute('href')).toBe('/connector')
  fireEvent.click(featured)
  await screen.findByRole('heading', { level: 1, name: 'Connect an AI assistant' })
  expect(featured.getAttribute('aria-current')).toBe('page')
})

test('with the connector off, there is no page and no link to it', async () => {
  renderRoute('/connector', SNAPSHOT_WITHOUT_DATA)
  expect(await screen.findByText('Not Found')).toBeTruthy()
  expect(document.body.textContent).not.toMatch(/connector|AI assistant|Claude/i)
})

test("the page gives the connector's address on the site it's read on, and the steps for Claude", async () => {
  const main = await openPage()
  expect(within(main).getByText(`${window.location.origin}/mcp`).tagName).toBe('CODE')
  const steps = within(screen.getByRole('region', { name: 'Add it to Claude' })).getAllByRole('listitem')
  expect(steps.map((step) => step.textContent).join('\n')).toMatch(/Add custom connector[^]*address[^]*No sign-in/)
})

test('the page says each club has its own connector, and that a Free plan allows one', async () => {
  await openPage()
  const add = screen.getByRole('region', { name: 'Add it to Claude' }).textContent!
  expect(add).toMatch(/Each club's site has its own connector/)
  expect(add).toMatch(/Free plan allows one custom connector/)
})

test('the address is copied by a button, which says so', async () => {
  const writeText = vi.fn(async (_: string) => {})
  vi.stubGlobal('navigator', { clipboard: { writeText } })
  await openPage()
  expect(screen.getByRole('status').textContent).toBe('')
  fireEvent.click(screen.getByRole('button', { name: 'Copy the address' }))
  await vi.waitFor(() => expect(screen.getByRole('status').textContent).toBe('Copied.'))
  expect(writeText).toHaveBeenCalledExactlyOnceWith(`${window.location.origin}/mcp`)
})

test.each([
  ['refuses', { clipboard: { writeText: () => Promise.reject(new Error('denied')) } }],
  ['has no clipboard', {}],
])('when the browser %s, the button says to copy the address by hand', async (_, navigator) => {
  vi.stubGlobal('navigator', navigator)
  await openPage()
  fireEvent.click(screen.getByRole('button', { name: 'Copy the address' }))
  await vi.waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/Couldn't copy.*Select the address/))
})

test("the page says what the connector can't answer", async () => {
  await openPage()
  const cannot = screen.getByRole('region', { name: "What it can't answer" }).textContent!
  for (const gap of [/pitchers/, /aren't the club's targets/, /December 10, 2026/, /at most 25/]) expect(cannot).toMatch(gap)
  expect(cannot).toMatch(/error.*isn't a fault/)
})

test("the page says the assistant's wording isn't checked, what is logged, and that Vercel has its own terms", async () => {
  await openPage()
  expect(screen.getByRole('region', { name: 'Check what matters' }).textContent).toMatch(
    /can't enforce.*wording isn't checked/,
  )
  const privacy = screen.getByRole('region', { name: 'What is recorded' }).textContent!
  expect(privacy).toMatch(/only which tool ran and whether it worked/)
  expect(privacy).toMatch(/Vercel.*under its own terms/)
})

test('every mention of WAR on the page says it is approximate', async () => {
  expect(unqualifiedWar((await openPage()).textContent!)).toEqual([])
})

test('at least one site serves the connector, so the questions below are checked', () => {
  expect(SITES.length).toBeGreaterThan(0)
})

test.each(SITES.map((site) => [site.club.abbreviation, site] as const))(
  "each of %s's five example questions is answered by its tool, from the committed data",
  async (_, { club, pool, briefs }) => {
    renderRoute('/connector', committedSnapshot, club, pool, briefs, true)
    const region = await screen.findByRole('region', { name: 'Questions to try' })
    const questions = within(region).getAllByRole('listitem').map((item) => item.textContent!)
    expect(questions).toHaveLength(5)

    const handler = connectorHandler({ on: true, snapshot: committedSnapshot, club, pool, briefs })
    /** What `tool` answers to `asked`, as an assistant would send it for a question. */
    const ask = async (tool: string, asked: object) => {
      const response = await handler(
        new Request('https://board.example/mcp', {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: asked } }),
        }),
      )
      const data = (await response.text()).split('\n').filter((line) => line.startsWith('data: {')).at(-1)!
      const { result } = JSON.parse(data.slice('data: '.length))
      expect(result.isError, JSON.stringify(result.content)).toBeFalsy()
      return result.structuredContent
    }
    /** The hitters a question names. */
    const named = (question: string, pattern: RegExp) => {
      const found = pattern.exec(question)
      expect(found, question).not.toBeNull()
      return found!.slice(1)
    }
    const [needs, find, compare, whatIf, brief] = questions as [string, string, string, string, string]

    expect(needs).toBe("What are the club's positional needs, and who would be an upgrade at each?")
    expect((await ask('show_club_needs', {})).needs.length).toBeGreaterThan(0)

    const [asked, position] = { WSH: ['catchers', 'C'], DET: ['third basemen', '3B'] }[club.abbreviation]!
    expect(find).toBe(`Which ${asked} under 30 fit our payroll room?`)
    expect(pool.positional_needs.map((need) => need.position)).toContain(position)
    const found = await ask('find_hitters', { position, max_age: 29, fits_payroll_room: true })
    expect(found.matched).toBeGreaterThan(0)

    const compared = named(compare, /^How do (.+), (.+) and (.+) compare on projection, contract and value\?$/)
    const { hitters } = await ask('compare_hitters', { hitters: compared, parts: ['projection', 'contract_and_value'] })
    expect(hitters.map((each: { hitter: { name: string } }) => each.hitter.name)).toEqual(compared)

    const [valued] = named(whatIf, /^What would (.+)'s surplus value be if the minimum salary were \$1 million\?$/)
    const answer = await ask('look_up_hitter', {
      hitter: valued,
      parts: ['contract_and_value'],
      assumptions: { minSalary: 1_000_000 },
    })
    expect(answer.contract_and_value.value.measure).toBe('surplus value')
    expect(answer.assumptions_changed).toHaveLength(1)
    const atDefault = await ask('look_up_hitter', { hitter: valued, parts: ['contract_and_value'] })
    expect(answer.contract_and_value.value.amount, 'the what-if changes nothing').not.toBe(atDefault.contract_and_value.value.amount)

    const [briefed] = named(brief, /^Show me the Brief for (.+), word for word\.$/)
    expect((await ask('get_brief', { hitter: briefed })).hitter.name).toBe(briefed)
  },
)
