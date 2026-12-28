/** The connector's seam: its request handler. A test sends what an assistant would send, and reads
 * what comes back. */

import { fireEvent, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { PublishedBrief } from '../src/briefs.gen.ts'
import type { Briefs, ClubProfile, Pool } from '../src/club.ts'
import { connectorHandler } from '../src/connector/handler.ts'
import type { Contract, Hitter, Snapshot, StatcastSeason, UpsideFlag } from '../src/snapshot/snapshot.gen.ts'
import { estimatedTeamControl, freeAgent, guaranteed, guaranteedWith, report, teamControl } from './contracts.ts'
import { FAKE_CLUB } from './fake-club.ts'
import { everyoneTargeted } from './fake-pool.ts'
import { hitter, snapshotOf } from './hitters.ts'
import { projectedThrough2032 } from './projections.ts'
import { renderRoute, rowsOf } from './routes.tsx'

const ADDRESS = 'https://board.example/mcp'

/** A second made-up club, so a club named in the code would show. */
const OTHER_CLUB: ClubProfile = { ...FAKE_CLUB, name: 'Harbor Bay Gulls', abbreviation: 'HBG' }

const DURAN = hitter('Jarrén Durán', {
  position: 'CF',
  reliability: 0.856,
  projected: { age: 30, pa: 611.5, hr: 17.6, sb: 24.2, bb: 48.5, so: 140.1, woba: 0.33, war: 3 },
})
const RODOLFO = hitter('Rodolfo Durán', { position: 'C', reliability: 0.31 })
const GUERRERO = hitter('Vladimir Guerrero', { position: '1B', team: 'TOR' })
const GUERRERO_JR = hitter('Vladimir Guerrero Jr.', { position: '1B', team: 'TOR' })
const MUNCY_LAD = hitter('Max Muncy', { position: '3B', team: 'LAD' })
const MUNCY_ATH = hitter('Max Muncy', { position: 'SS', team: 'ATH' })
const SNAPSHOT = snapshotOf(DURAN, RODOLFO, GUERRERO, GUERRERO_JR, MUNCY_LAD, MUNCY_ATH)

let logged: unknown[][]
beforeEach(() => {
  logged = []
  for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => void logged.push(args))
  }
})
afterEach(() => vi.restoreAllMocks())

function connector({
  on = true,
  snapshot = SNAPSHOT,
  club = FAKE_CLUB,
  pool = everyoneTargeted(snapshot),
  briefs = null,
}: { on?: boolean; snapshot?: Snapshot; club?: ClubProfile; pool?: Pool; briefs?: Briefs | null } = {}) {
  return connectorHandler({ on, snapshot, club, pool, briefs })
}

function post(body: unknown, headers: Record<string, string> = {}): Request {
  return new Request(ADDRESS, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers },
    body: JSON.stringify(body),
  })
}

function initialize(headers?: Record<string, string>): Request {
  return post(
    {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'test', version: '1' } },
    },
    headers,
  )
}

/** A request as a client on the 2026 protocol sends it, saying in each one what it is. */
function modern(method: string, params: object, headers: Record<string, string> = {}): Request {
  const _meta = {
    'io.modelcontextprotocol/protocolVersion': '2026-07-28',
    'io.modelcontextprotocol/clientInfo': { name: 'test', version: '1' },
    'io.modelcontextprotocol/clientCapabilities': {},
  }
  return post(
    { jsonrpc: '2.0', id: 1, method, params: { ...params, _meta } },
    { 'mcp-protocol-version': '2026-07-28', 'mcp-method': method, ...headers },
  )
}

/** The JSON-RPC message in `response`, whether it came as JSON or as an event stream. */
async function message(response: Response) {
  const text = await response.text()
  if (!response.headers.get('content-type')?.includes('text/event-stream')) return JSON.parse(text)
  const data = text.split('\n').filter((line) => line.startsWith('data: {'))
  return JSON.parse(data.at(-1)!.slice('data: '.length))
}

async function send(handler: ReturnType<typeof connector>, method: string, params: object = {}) {
  return message(await handler(post({ jsonrpc: '2.0', id: 1, method, params })))
}

const PROJECTION_ONLY = { parts: ['projection'] }

async function lookUp(name: unknown, handler = connector(), asked: object = PROJECTION_ONLY) {
  const { result } = await send(handler, 'tools/call', { name: 'look_up_hitter', arguments: { hitter: name, ...asked } })
  return result
}

/** The one text a failed lookup gives, having checked it gives nothing else. */
async function errorOf(name: unknown, handler = connector(), asked: object = PROJECTION_ONLY): Promise<string> {
  const result = await lookUp(name, handler, asked)
  expect(result.isError).toBe(true)
  expect(result.structuredContent).toBeUndefined()
  expect(result.content).toHaveLength(1)
  return result.content[0].text
}

test('switched off, the address is not found, whatever is sent', async () => {
  const off = connector({ on: false })
  for (const request of [initialize(), new Request(ADDRESS), new Request(ADDRESS, { method: 'DELETE' })]) {
    expect((await off(request)).status).toBe(404)
  }
})

test.each(['/MCP', '/mcp/', '/%6dcp'])('%s is not found, as a rate limit on /mcp might not cover it', async (path) => {
  const request = new Request(new URL(path, ADDRESS), initialize())
  expect((await connector()(request)).status).toBe(404)
})

test.each([FAKE_CLUB, OTHER_CLUB])('the connector names its club, $name, and tells the assistant not to fill gaps', async (club) => {
  const response = await connector({ club })(initialize())
  // No session, so nothing is kept between requests.
  expect(response.headers.get('mcp-session-id')).toBeNull()
  const { result } = await message(response)
  expect(result.serverInfo.name).toContain(club.abbreviation.toLowerCase())
  expect(result.serverInfo.title).toContain(club.name)
  expect(result.instructions).toContain(club.name)
  expect(result.instructions).toMatch(/only what .*tools return/)
  expect(result.instructions).toMatch(/error/)
  expect(result.instructions).toMatch(/memory/)
  expect(result.instructions).toMatch(/difference.*exactly: don't round/)
})

test('a client on the 2026 protocol, which sends no handshake, is answered too', async () => {
  const response = await connector()(
    modern('tools/call', { name: 'look_up_hitter', arguments: { hitter: 'Rodolfo Duran', ...PROJECTION_ONLY } }, { 'mcp-name': 'look_up_hitter' }),
  )
  expect((await message(response)).result.structuredContent.hitter.name).toBe('Rodolfo Durán')
})

test('the lookup is marked read-only and declares what it takes and returns', async () => {
  const { result } = await send(connector(), 'tools/list')
  expect(result.tools.map(({ name }: { name: string }) => name)).toEqual(['look_up_hitter', 'find_hitters', 'compare_hitters', 'show_club_needs', 'get_brief'])
  const [tool] = result.tools
  expect(tool.annotations).toMatchObject({ readOnlyHint: true, openWorldHint: false })
  expect(tool.inputSchema.required).toEqual(['hitter', 'parts'])
  expect(Object.keys(tool.outputSchema.properties)).toEqual(
    expect.arrayContaining(['club', 'hitter', 'projection', 'contract_and_value', 'development', 'assumptions_changed', 'sources', 'data_built', 'notice', 'board_url']),
  )
})

test("the projection and its reliability equal the board's", async () => {
  const { structuredContent, content } = await lookUp('Jarrén Durán')
  expect(structuredContent.hitter).toEqual({
    mlbam_id: DURAN.mlbam_id,
    name: 'Jarrén Durán',
    position: 'CF',
    team: 'BOS',
  })
  expect(structuredContent.projection).toEqual({
    season: 2027,
    age: 30,
    pa: 612,
    hr: 18,
    sb: 24,
    bb: 48,
    so: 140,
    woba: 0.33,
    projected_war_approx: 3,
    reliability: 0.86,
    low_reliability: false,
  })
  // The same content as text.
  expect(JSON.parse(content[0].text)).toEqual(structuredContent)

  // And what the board itself shows.
  renderRoute('/?q=Jarren', SNAPSHOT)
  const table = await screen.findByRole('table', { name: /^Hitters/ })
  const row = rowsOf(table).find(({ Hitter }) => Hitter?.includes('Jarrén Durán'))
  expect(row).toMatchObject({
    '2027 Projected WAR (approx.)': '3.0', Age: '30', Reliability: '0.86', wOBA: '.330',
    PA: '612', HR: '18', SB: '24', BB: '48', SO: '140',
  })
})

test('a low reliability is marked, as the board badges it', async () => {
  const { projection } = (await lookUp('Rodolfo Durán')).structuredContent
  expect(projection).toMatchObject({ reliability: 0.31, low_reliability: true })
})

test.each([FAKE_CLUB, OTHER_CLUB])('an answer for $name carries its club, sources, date, notice and link', async (club) => {
  const { structuredContent: answer } = await lookUp('Jarrén Durán', connector({ club }))
  expect(answer.club).toBe(club.name)
  expect(answer.data_built).toBe('December 10, 2026 (UTC)')
  expect(answer.notice).toBe(`Non-commercial; not affiliated with MLB or the ${club.name}.`)
  const sources = answer.sources.join('\n')
  expect(sources).toContain('https://board.example/methodology#marcel')
  expect(sources).toContain('https://board.example/methodology#war')
  expect(sources).toContain('Lahman Baseball Database, © 1996–2025 SABR')
  expect(sources).toContain('Chadwick Baseball Bureau')
  expect(sources).toContain('Baseball Savant, © MLB Advanced Media, L.P.')
})

test("the credits are worded as the site's footer words them", async () => {
  const { sources } = (await lookUp('Jarrén Durán')).structuredContent
  renderRoute('/sources', SNAPSHOT)
  const footer = [...(await screen.findByRole('contentinfo')).querySelectorAll('p')].map((line) => line.textContent)
  // The footer links each name, where the text gives its URL.
  const credits = sources.slice(-3).map((line: string) => line.replace(/ \(https[^)]*\)/, '').replace(/: https.*$/, ''))
  const unstopped = (line: string | null) => line?.replace(/\.$/, '')
  expect(footer.map(unstopped)).toEqual(expect.arrayContaining(credits.map(unstopped)))
})

test('the link opens the board on the hitter, among all hitters only when they are not a target', async () => {
  const link = async (pool: Pool) => {
    const url = new URL((await lookUp('Jarrén Durán', connector({ pool }))).structuredContent.board_url)
    expect(url.origin + url.pathname).toBe('https://board.example/')
    return Object.fromEntries(url.searchParams)
  }
  const everyone = everyoneTargeted(SNAPSHOT)
  expect(await link(everyone)).toEqual({ q: 'Jarrén Durán' })
  expect(await link({ ...everyone, targets: [] })).toEqual({ q: 'Jarrén Durán', all: 'true' })
})

test.each(['jarren duran', 'JARRÉN DURÁN', 'jarren', '  Jarren   Duran '])('"%s" finds Jarrén Durán', async (name) => {
  expect((await lookUp(name)).structuredContent.hitter.name).toBe('Jarrén Durán')
})

test('an MLBAM ID finds its hitter', async () => {
  expect((await lookUp(String(MUNCY_ATH.mlbam_id))).structuredContent.hitter).toMatchObject({
    mlbam_id: MUNCY_ATH.mlbam_id,
    team: 'ATH',
  })
})

test('an exact full name wins over a partial match', async () => {
  expect((await lookUp('vladimir guerrero')).structuredContent.hitter.mlbam_id).toBe(GUERRERO.mlbam_id)
})

test('a name matching more than one hitter is an error listing them', async () => {
  const partial = await errorOf('duran')
  expect(partial).toContain(`Jarrén Durán (CF, BOS, MLBAM ID ${DURAN.mlbam_id})`)
  expect(partial).toContain(`Rodolfo Durán (C, BOS, MLBAM ID ${RODOLFO.mlbam_id})`)
  expect(partial).not.toMatch(/0\.86|0\.31|\.33/)

  const shared = await errorOf('Max Muncy')
  expect(shared).toContain(String(MUNCY_LAD.mlbam_id))
  expect(shared).toContain(String(MUNCY_ATH.mlbam_id))
})

test('an error lists at most 25 hitters, and says how many matched', async () => {
  const snapshot = snapshotOf(...Array.from({ length: 30 }, (_, i) => hitter(`Sam Player${i}`)))
  const text = await errorOf('sam', connector({ snapshot }))
  expect(text).toContain('30 hitters')
  expect(text.match(/MLBAM ID \d+/g)).toHaveLength(25)
})

test.each(['Paul Skenes', '999999', '...'])('%s, which names no hitter, is an error saying the board covers hitters only', async (name) => {
  const text = await errorOf(name)
  expect(text).toContain(FAKE_CLUB.name)
  expect(text).toContain('covers hitters only')
})

test('a hitter with no projection is an error, not an answer with a gap', async () => {
  const snapshot = snapshotOf(hitter('Al Gap', { projected: null }))
  expect(await errorOf('Al Gap', connector({ snapshot }))).toContain('no 2027 projection')
})

test('an unexpected fault gives a plain error with no internal detail, and is logged as a failure', async () => {
  const broken = { ...hitter('Al Broken'), projection: null } as unknown as typeof DURAN
  const text = await errorOf('Al Broken', connector({ snapshot: snapshotOf(broken) }))
  expect(text).toContain('something went wrong')
  expect(text).not.toMatch(/null|undefined|TypeError|reading/)
  expect(logged).toEqual([[JSON.stringify({ connector: 'look_up_hitter', worked: false })]])
})

test("the log holds only the tool's name and whether it worked", async () => {
  await lookUp('Jarrén Durán')
  await lookUp('Paul Skenes')
  await lookUp({ secret: 'Paul Skenes' })
  await send(connector(), 'tools/call', { name: 'Paul Skenes', arguments: {} })
  expect(logged).toEqual([
    [JSON.stringify({ connector: 'look_up_hitter', worked: true })],
    [JSON.stringify({ connector: 'look_up_hitter', worked: false })],
    [JSON.stringify({ connector: 'look_up_hitter', worked: false })],
  ])
})

test('a request that never reaches a tool logs nothing', async () => {
  const handler = connector()
  const malformed = new Request(ADDRESS, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: '{"hitter": "Paul Skenes"',
  })
  expect((await handler(malformed)).status).toBe(400)
  await (await handler(post({ jsonrpc: '2.0', id: 1, method: 'Paul Skenes' }))).text()
  await (await handler(modern('tools/call', { name: 'Paul Skenes' }, { 'mcp-name': 'James Wood' }))).text()
  await (await handler(initialize({ origin: 'https://paul-skenes.example' }))).text()
  expect(logged).toEqual([])
})

test('a name over 100 characters is refused', async () => {
  expect(await errorOf('a'.repeat(101))).toContain('100')
  expect(await errorOf('a'.repeat(100))).toContain('covers hitters only')
})

test('a request over 64 KB is refused', async () => {
  const padded = (bytes: number) => post({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: { padding: 'a'.repeat(bytes) } })
  expect((await connector()(padded(64 * 1024))).status).toBe(413)
  expect((await connector()(padded(1024))).status).toBe(200)
})

test('no connection is held open for updates, as there are none', async () => {
  const response = await connector()(modern('subscriptions/listen', { notifications: { toolsListChanged: true } }))
  expect(response.headers.get('content-type')).not.toContain('text/event-stream')
  expect((await message(response)).error.message).toMatch(/subscription limit/i)
})

test("a request from another site's page is refused, and one from no page or the site's own is accepted", async () => {
  const handler = connector()
  for (const origin of ['https://evil.example', 'https://board.example.evil.example', 'null']) {
    expect((await handler(initialize({ origin }))).status, origin).toBe(403)
  }
  expect((await handler(initialize())).status).toBe(200)
  expect((await handler(initialize({ origin: 'https://board.example' }))).status).toBe(200)
})

// The parts of a hitter (#235).

const VALUE = { parts: ['contract_and_value'] }
const DEVELOPMENT = { parts: ['development'] }

function valuedHitter(name: string, contract: Contract, war = 3): Hitter {
  return projectedThrough2032(hitter(name, { contract, projected: { war } }))
}

const STATCAST: StatcastSeason = {
  season: 2026, savant_woba: 0.285, savant_xwoba: 0.316, expected_avg: 0.25, expected_slg: 0.439,
  exit_velocity: 89.2, launch_angle: 15.2, sweet_spot_pct: 35.3, barrel_pct: 10.7, hard_hit_pct: 47,
  gb_pct: 50.5, fb_pct: 30.1, pull_pct: 40.2, k_pct: 19, bb_pct: 4, whiff_pct: 25, chase_pct: 44.6,
  bat_speed: null, squared_up_pct: 24.6,
}
const AHEAD: UpsideFlag = {
  rule: 'xwoba_ahead_of_woba',
  triggers: [{ metric: 'xwoba_lead', value: 0.031, threshold: 0.03 }],
}

const SIGNED = {
  ...valuedHitter('Sam Signed', guaranteed('LAD', [2027, 2028], 20_000_000, [2027])),
  trade_report: { summary: 'The Dodgers will listen to offers.', sources: [report('dodgers-listen')] },
  statcast: STATCAST,
  upside_flags: [AHEAD],
}
const CONTROLLED = { ...valuedHitter('Cal Controlled', teamControl('SEA', 2028)), statcast: STATCAST }
const ESTIMATED = valuedHitter('Eli Estimated', estimatedTeamControl('MIA', 2025))
const FREE = valuedHitter('Fay Free', freeAgent())
const CHEAP = valuedHitter('Chip Cheap', freeAgent(), 0)
const LEAVING = valuedHitter('Lee Leaving', guaranteedWith('SF', { seasons: [2027, 2028], dollars: 5_000_000, optOutsAfter: [2026] }))
const UNSIGNED = projectedThrough2032(hitter('Una Unsigned'))
const PART_TIME = { ...projectedThrough2032(hitter('Pat Parttime', { latest: { pa: 249 } })), statcast: STATCAST }
const PARTS_SNAPSHOT = snapshotOf(SIGNED, CONTROLLED, ESTIMATED, FREE, CHEAP, LEAVING, UNSIGNED, PART_TIME)
const partsConnector = () => connector({ snapshot: PARTS_SNAPSHOT })

async function partsOf(name: string, asked: object) {
  const result = await lookUp(name, partsConnector(), asked)
  expect(result.isError, JSON.stringify(result.content)).toBeFalsy()
  return result.structuredContent
}

/** The text of `name`'s player card, on the board at `query`. */
async function cardOf(name: string, query = ''): Promise<string> {
  const { unmount } = renderRoute(`/${query}`, PARTS_SNAPSHOT)
  fireEvent.click(await screen.findByRole('button', { name }))
  const text = (await screen.findByRole('region', { name: 'Player card' })).textContent!
  unmount()
  return text
}

test('an answer holds only the parts asked for', async () => {
  const ALL = ['projection', 'contract_and_value', 'development']
  for (const parts of [...ALL.map((part) => [part]), ['projection', 'development'], ALL]) {
    const answer = await partsOf('Sam Signed', { parts })
    expect(ALL.filter((part) => part in answer)).toEqual(parts)
    expect(answer.hitter.name).toBe('Sam Signed')
  }
})

test.each([{}, { parts: [] }, { parts: ['salary'] }])('a request that names no part, %o, is refused', async (asked) => {
  await errorOf('Sam Signed', partsConnector(), asked)
})

test('a guaranteed contract is given with its salary, options, opt-outs, trade talks and dated reports', async () => {
  const { contract_and_value } = await partsOf('Sam Signed', VALUE)
  expect(contract_and_value.contract).toEqual({
    team_as_of_lockout: 'LAD',
    status: 'Guaranteed contract',
    guaranteed_salaries: ['2027–28: $20.0M a year'],
    options: ['2029: Club option: $22.0M, or a $2.0M buyout'],
    opt_outs: 'After 2027',
    trade_talks: 'The Dodgers will listen to offers.',
    reports: [
      { supports: ['team as of the lockout'], title: 'Report: lad-roster', publisher: 'The Daily Example', url: 'https://news.example.com/lad-roster', published: 'December 1, 2026' },
      { supports: ['contract'], title: 'Report: signs-extension', publisher: 'The Daily Example', url: 'https://news.example.com/signs-extension', published: 'December 1, 2026' },
      { supports: ['trade talks'], title: 'Report: dodgers-listen', publisher: 'The Daily Example', url: 'https://news.example.com/dodgers-listen', published: 'December 1, 2026' },
    ],
  })
})

test('team control is given as reported, or as estimated with its rule', async () => {
  const reported = (await partsOf('Cal Controlled', VALUE)).contract_and_value
  expect(reported.contract).toMatchObject({ team_as_of_lockout: 'SEA', status: 'Team control through 2028' })
  expect(reported.salary_2027).toMatchObject({ basis: 'estimated', rule: 'Arbitration year 2: 19% of market value' })

  const estimated = (await partsOf('Eli Estimated', VALUE)).contract_and_value
  expect(estimated.contract.status).toBe(
    'Team control through 2031, estimated: their MLB debut year, 2025, plus six, because no report states when it ends',
  )
  expect(estimated.contract.reports).toHaveLength(1)
})

test('a report cited for two facts is listed once', async () => {
  const shared = report('one-report')
  const contract: Contract = {
    team: { abbreviation: 'LAD', sources: [shared] },
    terms: { kind: 'team control', last_season: 2028, sources: [shared] },
  }
  const snapshot = snapshotOf(valuedHitter('Sue Shared', contract))
  const { reports } = (await lookUp('Sue Shared', connector({ snapshot }), VALUE)).structuredContent.contract_and_value.contract
  expect(reports).toHaveLength(1)
  expect(reports[0].supports).toEqual(['team as of the lockout', 'contract'])
})

// The changed assumptions, as a request gives them and as a link writes them.
const CHANGED = { minSalary: 1_000_000, perWar: 9, payroll: 10 }
const CHANGED_QUERY = '?minSalary=1000000&perWar=9&payroll=10'

test.each([
  ['at the defaults', undefined, ''],
  ['at changed assumptions', CHANGED, CHANGED_QUERY],
])("the value, 2027 salary and payroll fit equal the player card's %s", async (_, assumptions, query) => {
  for (const name of ['Sam Signed', 'Cal Controlled', 'Eli Estimated', 'Fay Free', 'Chip Cheap', 'Lee Leaving']) {
    const { salary_2027, payroll_fit, value } = (await partsOf(name, { ...VALUE, assumptions })).contract_and_value
    const card = await cardOf(name, query)
    expect(card, name).toContain(value.market_value)
    if (value.measure === 'surplus value') {
      expect(card, name).toContain(`Surplus value${value.amount}`)
      expect(card, name).toContain(`−${value.salary}`)
      expect(value).not.toHaveProperty('contract_length')
    } else {
      const amount = value.amount === 'Below the minimum salary' ? value.amount : `Up to ${value.amount}`
      expect(card, name).toContain(`Break-even salary${amount}`)
      expect(value).not.toHaveProperty('salary')
    }
    expect(card, name).toContain(value.seasons)
    if (salary_2027.basis === 'none') {
      expect(card, name).toContain(salary_2027.rule)
      expect(payroll_fit.fits).toBe(false)
    } else {
      // The card doesn't write a free agent's figure a second time.
      if (salary_2027.basis !== 'break-even') expect(card, name).toContain(salary_2027.amount)
      expect(card, name).toContain(`${payroll_fit.fits ? 'Fits' : 'Over'} ${payroll_fit.payroll_room} payroll room`)
    }
  }
})

test('a 2027 salary over payroll room comes with how far over, to the cent the board writes', async () => {
  const fitOf = async (name: string, payroll: number) =>
    (await partsOf(name, { ...VALUE, assumptions: { payroll } })).contract_and_value.payroll_fit
  const { amount } = (await partsOf('Sam Signed', VALUE)).contract_and_value.salary_2027
  const millions = Number(amount.replace(/[$M]/g, ''))

  expect(await fitOf('Sam Signed', millions - 1.25)).toMatchObject({ fits: false, over_by: '$1.25M' })
  // From the room itself, as the comparison's total is, not from the $12.36M or so it's written as.
  expect((await fitOf('Sam Signed', millions - 0.1375)).over_by).toBe('$137,500')
  expect(await fitOf('Sam Signed', millions)).toEqual({ fits: true, payroll_room: amount })
  // A free agent's is from their break-even salary.
  const free = (await partsOf('Fay Free', VALUE)).contract_and_value.salary_2027
  expect(await fitOf('Fay Free', 0)).toMatchObject({ fits: false, over_by: free.amount })
  // Without a 2027 salary there's no gap.
  expect(await fitOf('Lee Leaving', 0)).toEqual({ fits: false, payroll_room: '$0' })
})

test('surplus value and break-even salary are each labeled, and what changed them moves them', async () => {
  const value = async (name: string, assumptions?: object) =>
    (await partsOf(name, { ...VALUE, assumptions })).contract_and_value.value
  expect((await value('Sam Signed')).measure).toBe('surplus value')
  expect((await value('Fay Free')).measure).toBe('break-even salary')
  expect((await value('Fay Free', { perWar: 5 })).amount).not.toBe((await value('Fay Free')).amount)
  expect((await value('Fay Free', { contractYears: 1 })).contract_length).toBe('1 year')
})

test('a free agent below the minimum salary is counted at the minimum, as payroll fit counts them', async () => {
  const { salary_2027, value } = (await partsOf('Chip Cheap', { ...VALUE, assumptions: { minSalary: 1_000_000 } })).contract_and_value
  expect(value.amount).toBe('Below the minimum salary')
  expect(salary_2027).toMatchObject({ amount: '$1.0M', basis: 'break-even' })
})

test("a hitter who doesn't play 2027 under their contract has no 2027 salary, and says why", async () => {
  const { salary_2027 } = (await partsOf('Lee Leaving', VALUE)).contract_and_value
  expect(salary_2027).toEqual({ basis: 'none', rule: "Doesn't play 2027: opt-out after 2026 taken" })
})

test("the option rule's decisions are given in the player card's words", async () => {
  const { option_decisions } = (await partsOf('Sam Signed', VALUE)).contract_and_value.value
  const card = await cardOf('Sam Signed')
  expect(option_decisions.length).toBeGreaterThan(0)
  for (const decision of option_decisions) expect(card).toContain(decision)
})

test('a hitter with no contract fails a request for it, whatever else it asks for, but not one for the projection', async () => {
  for (const parts of [['contract_and_value'], ['projection', 'contract_and_value']]) {
    const text = await errorOf('Una Unsigned', partsConnector(), { parts })
    expect(text).toMatch(/no contract on file for Una Unsigned/i)
    expect(text).not.toMatch(/\$|\.3\d|\.8/)
  }
  expect((await partsOf('Una Unsigned', PROJECTION_ONLY)).projection.season).toBe(2027)
})

test('an error names every part that is missing', async () => {
  const text = await errorOf('Una Unsigned', partsConnector(), { parts: ['contract_and_value', 'development'] })
  expect(text).toMatch(/no contract on file/i)
  expect(text).toContain('Statcast')
})

test("the development part gives the flags' facts and the Statcast metrics, as the player card does", async () => {
  const { development, sources } = await partsOf('Sam Signed', DEVELOPMENT)
  expect(development.season).toBe(2026)
  expect(development.upside_flags).toEqual([
    { flag: 'xwOBA ahead of wOBA', facts: 'xwOBA .031 above wOBA (threshold .030), in 2026' },
  ])
  const card = await cardOf('Sam Signed')
  expect(card).toContain(development.upside_flags[0].facts)
  expect(development.statcast).toHaveLength(10)
  for (const { metric, value } of development.statcast) expect(card).toContain(metric + value)
  expect(development.statcast).toContainEqual({ metric: 'Bat speed', value: 'Not measured' })
  expect(sources.join('\n')).toMatch(/Statcast.*Baseball Savant, © MLB Advanced Media, L\.P\./)
})

test('having no upside flag is an answer, not an error', async () => {
  const { development } = await partsOf('Cal Controlled', DEVELOPMENT)
  expect(development.upside_flags).toEqual([])
  expect(development.upside_summary).toBe('Cal Controlled has no upside flag.')
})

test('development is for regulars only, as on the player card', async () => {
  const text = await errorOf('Pat Parttime', partsConnector(), DEVELOPMENT)
  expect(text).toMatch(/regulars.*250 or more PA in 2026/)
  expect(await cardOf('Pat Parttime')).not.toContain('Statcast')
})

test('an answer lists each assumption changed from its default, and links to the board at the same ones', async () => {
  const { assumptions_changed, board_url } = await partsOf('Sam Signed', {
    ...VALUE,
    // Dollars per WAR is set to its default, so it isn't a change.
    assumptions: { minSalary: 1_000_000, perWar: 11.23, payroll: 30 },
  })
  expect(assumptions_changed).toEqual([
    { assumption: 'Minimum salary', in_use: '$1.0M', default: '$780,000' },
    { assumption: 'Payroll room for 2027', in_use: '$30.0M', default: '$42.5M' },
  ])
  const url = new URL(board_url)
  expect(Object.fromEntries(url.searchParams)).toEqual({ q: 'Sam Signed', minSalary: '1000000', payroll: '30' })

  renderRoute(url.pathname + url.search, PARTS_SNAPSHOT)
  const changed = await screen.findByRole('region', { name: 'Changed assumptions' })
  for (const { assumption, in_use, default: standard } of assumptions_changed) {
    expect(changed.textContent).toContain(`${assumption}: ${in_use}, default ${standard}`)
  }
})

test('at the defaults, no assumption is listed as changed', async () => {
  expect((await partsOf('Sam Signed', VALUE)).assumptions_changed).toEqual([])
})

test('an assumption outside its limits is an error that states them, and gives no answer', async () => {
  for (const [assumptions, limits] of [
    [{ perWar: 51 }, /Dollars per Projected WAR.*from 1 to 50/],
    [{ minSalary: 99_999 }, /Minimum salary.*from 100,000 to 5,000,000/],
    [{ contractYears: 2.5 }, /contract length.*whole number from 1 to 6/],
    [{ payroll: 30_000_000 }, /Payroll room.*millions of dollars.*from 0 to 500/],
  ] as const) {
    expect(await errorOf('Sam Signed', partsConnector(), { ...VALUE, assumptions })).toMatch(limits)
  }
  const both = await errorOf('Sam Signed', partsConnector(), { ...VALUE, assumptions: { perWar: 0, discount: 21 } })
  expect(both).toMatch(/Dollars per Projected WAR[^]*Discount rate/)
})

test('the limits are accepted themselves', async () => {
  for (const assumptions of [{ perWar: 1 }, { perWar: 50 }, { contractYears: 6 }, { payroll: 0 }]) {
    expect((await partsOf('Fay Free', { ...VALUE, assumptions })).assumptions_changed).toHaveLength(1)
  }
})

test('an assumption the board does not have is refused, not left out of the answer', async () => {
  await errorOf('Sam Signed', partsConnector(), { ...VALUE, assumptions: { minimumSalary: 1_000_000 } })
  await errorOf('Sam Signed', partsConnector(), { ...VALUE, minSalary: 1_000_000 })
})

test('the lookup tells the assistant each assumption, its unit, default and limits', async () => {
  const { result } = await send(partsConnector(), 'tools/list')
  const { properties } = result.tools[0].inputSchema.properties.assumptions
  expect(Object.keys(properties)).toEqual([
    'minSalary', 'perWar', 'inflation', 'arb1', 'arb2', 'arb3', 'discount', 'contractYears', 'payroll',
  ])
  expect(properties.payroll.description).toBe(
    'Payroll room for 2027, in millions of dollars: a number from 0 to 500. The default is 42.5.',
  )
})

// Finding hitters (#236).

const withFlag = (each: Hitter): Hitter => ({ ...each, statcast: STATCAST, upside_flags: [AHEAD] })
const seeker = (name: string, position: Hitter['position'], age: number, war: number, contract: Contract | null, pa = 600) =>
  projectedThrough2032(hitter(name, { position, projected: { age, war }, contract, latest: { pa } }))

const YOUNG = withFlag(seeker('Yan Young', 'C', 25, 2, teamControl('SEA', 2030)))
const CATCHER = seeker('Cam Catcher', 'C', 29, 3, guaranteed('LAD', [2027, 2028], 5_000_000))
const COSTLY = seeker('Cole Costly', 'C', 28, 5, guaranteed('NYY', [2027, 2028], 90_000_000))
const OLDER = seeker('Ollie Older', 'C', 30, 4, guaranteed('SF', [2027], 5_000_000))
const AGENT = seeker('Abe Agent', 'C', 27, 2.5, freeAgent())
const LESSER_AGENT = seeker('Les Agent', 'SS', 33, 1, freeAgent())
const UNKNOWN = seeker('Uri Unknown', 'C', 26, 1.5, null)
const UNKNOWN_OLD = seeker('Ugo Unknown', 'C', 35, 1.4, null)
const BENCH = seeker('Ben Bench', 'SS', 26, 0.5, null, 100)
const FIND_SNAPSHOT = snapshotOf(YOUNG, CATCHER, COSTLY, OLDER, AGENT, LESSER_AGENT, UNKNOWN, UNKNOWN_OLD, BENCH)
const TARGETS_ONLY: Pool = {
  positional_needs: [],
  targets: [YOUNG, CATCHER, COSTLY, OLDER, AGENT, LESSER_AGENT].map(({ mlbam_id }) => mlbam_id),
}

async function findResult(asked: object, handler = connector({ snapshot: FIND_SNAPSHOT, pool: TARGETS_ONLY })) {
  return (await send(handler, 'tools/call', { name: 'find_hitters', arguments: asked })).result
}

async function find(asked: object, handler?: ReturnType<typeof connector>) {
  const result = await findResult(asked, handler)
  expect(result.isError, JSON.stringify(result.content)).toBeFalsy()
  return result.structuredContent
}

const namesIn = ({ hitters }: { hitters: { name: string }[] }) => hitters.map(({ name }) => name)

/** The hitters the board lists at `link`, in order. */
async function boardAt(link: string): Promise<string[]> {
  const { pathname, search } = new URL(link)
  const { unmount } = renderRoute(pathname + search, FIND_SNAPSHOT, FAKE_CLUB, TARGETS_ONLY)
  const rows = rowsOf(await screen.findByRole('table', { name: /^Hitters/ }))
  unmount()
  return rows.map(({ Hitter: cell }) => FIND_SNAPSHOT.hitters.find(({ name }) => cell?.includes(name))!.name)
}

test('catchers under 30 who fit payroll room are found, best first', async () => {
  const answer = await find({ position: 'C', max_age: 29, fits_payroll_room: true })
  expect(namesIn(answer)).toEqual(['Cam Catcher', 'Abe Agent', 'Yan Young'])
  expect(answer).toMatchObject({ matched: 3, summary: "3 of the club's targets match, listed by Projected WAR (approx.), highest first." })
})

test.each([
  {},
  { search: 'all hitters' },
  { search: 'all hitters', position: 'C', min_age: 26, max_age: 30 },
  { upside_flag: true },
  { fits_payroll_room: true },
  { search: 'all hitters', fits_payroll_room: true, assumptions: { payroll: 100, perWar: 5 } },
  { order_by: 'surplus value' },
  { search: 'all hitters', order_by: 'surplus value', assumptions: { perWar: 20 } },
  { search: 'all hitters', order_by: 'break-even salary' },
])('the hitters found for %o, and their order, are the ones the linked board lists', async (asked) => {
  const answer = await find(asked)
  expect(answer.hitters.length).toBeGreaterThan(0)
  expect(namesIn(answer)).toEqual(await boardAt(answer.board_url))
})

test('changed assumptions change who fits, are listed, and are in the link', async () => {
  expect(namesIn(await find({ fits_payroll_room: true }))).not.toContain('Cole Costly')
  const answer = await find({ fits_payroll_room: true, assumptions: { payroll: 100 } })
  expect(namesIn(answer)).toContain('Cole Costly')
  expect(answer.assumptions_changed).toEqual([{ assumption: 'Payroll room for 2027', in_use: '$100.0M', default: '$42.5M' }])
  expect(new URL(answer.board_url).searchParams.get('payroll')).toBe('100')
})

test('ordering by one value measure leaves out and counts the hitters with the other', async () => {
  const surplus = await find({ order_by: 'surplus value' })
  expect(new Set(surplus.hitters.map((each: { value: { measure: string } }) => each.value.measure))).toEqual(new Set(['surplus value']))
  expect(surplus.left_out).toEqual([{ hitters: 2, reason: expect.stringMatching(/free agents.*break-even salary/i) }])

  const breakEven = await find({ order_by: 'break-even salary' })
  expect(namesIn(breakEven)).toEqual(['Abe Agent', 'Les Agent'])
  expect(breakEven.left_out).toEqual([{ hitters: 4, reason: expect.stringMatching(/under contract.*surplus value/i) }])
})

test('hitters who cannot be checked are left out and counted, unless another filter rules them out', async () => {
  const fits = await find({ search: 'all hitters', position: 'C', max_age: 29, fits_payroll_room: true })
  expect(namesIn(fits)).not.toContain('Uri Unknown')
  // Ugo Unknown has no contract either, but is too old whatever they'd cost.
  expect(fits.left_out).toEqual([{ hitters: 1, reason: expect.stringMatching(/no contract on file/i) }])

  const flagged = await find({ search: 'all hitters', upside_flag: true })
  expect(namesIn(flagged)).toEqual(['Yan Young'])
  expect(flagged.left_out).toEqual([{ hitters: 1, reason: expect.stringMatching(/regulars/) }])

  expect((await find({ search: 'all hitters' })).left_out).toEqual([])
})

test('a hitter who cannot be checked in two ways is counted once', async () => {
  const { left_out } = await find({ search: 'all hitters', position: 'SS', upside_flag: true, fits_payroll_room: true })
  expect(left_out.reduce((sum: number, { hitters }: { hitters: number }) => sum + hitters, 0)).toBe(1)
})

test('a hitter who cannot be checked one way but fails another is ruled out, not counted', async () => {
  // Too few PA to be checked for upside flags, and too costly in any case.
  const costlyBench = seeker('Bo Bench', 'C', 27, 1, guaranteed('NYY', [2027], 90_000_000), 100)
  const cheapBench = seeker('Bea Bench', 'C', 27, 1, guaranteed('NYY', [2027], 1_000_000), 100)
  const answer = await find({ upside_flag: true, fits_payroll_room: true }, connector({ snapshot: snapshotOf(costlyBench, cheapBench) }))
  expect(answer).toMatchObject({ matched: 0, left_out: [{ hitters: 1, reason: expect.stringMatching(/regulars/) }] })
})

test('a search that matches no one says so, and is not an error', async () => {
  const answer = await find({ position: '1B' })
  expect(answer).toMatchObject({ hitters: [], matched: 0, summary: "None of the club's targets match." })
  expect(await find({ search: 'all hitters', position: 'SS', fits_payroll_room: true, max_age: 27 })).toMatchObject({
    matched: 0,
    left_out: [{ hitters: 1 }],
  })
})

test('at most 25 hitters are given, with how many matched and a request to narrow the search', async () => {
  const many = (count: number) =>
    connector({ snapshot: snapshotOf(...Array.from({ length: count }, (_, i) => seeker(`Hitter ${i}`, 'C', 27, i / 10, freeAgent()))) })
  const over = await find({}, many(26))
  expect(over.hitters).toHaveLength(25)
  expect(over.hitters[0].name).toBe('Hitter 25')
  expect(over.matched).toBe(26)
  expect(over.summary).toMatch(/^26 .*first 25.*narrow/i)
  const exactly = await find({}, many(25))
  expect(exactly.hitters).toHaveLength(25)
  expect(exactly.summary).not.toMatch(/narrow/i)
})

test('each hitter found has the numbers the lookup gives', async () => {
  const handler = connector({ snapshot: FIND_SNAPSHOT, pool: TARGETS_ONLY })
  const { hitters } = await find({ search: 'all hitters' }, handler)
  for (const found of hitters) {
    const parts = found.name.includes('Unknown') || found.name === 'Ben Bench' ? ['projection'] : ['projection', 'contract_and_value']
    const looked = (await lookUp(String(found.mlbam_id), handler, { parts })).structuredContent
    expect(found).toMatchObject({ ...looked.hitter, age: looked.projection.age, projected_war_approx: looked.projection.projected_war_approx })
    if (parts.length === 1) {
      expect(found.contract_status).toBe('No contract on file')
      expect(found).not.toHaveProperty('value')
      continue
    }
    const { contract, salary_2027, payroll_fit, value } = looked.contract_and_value
    expect(found.contract_status).toBe(contract.status)
    expect(found.salary_2027).toEqual(salary_2027)
    expect(found.fits_payroll_room).toBe(payroll_fit.fits)
    expect(found.value).toEqual({ measure: value.measure, amount: value.amount })
  }
  const flagsOf = (name: string) => hitters.find((each: { name: string }) => each.name === name).upside_flags
  expect(flagsOf('Yan Young')).toEqual(['xwOBA ahead of wOBA'])
  expect(flagsOf('Cam Catcher')).toEqual([])
  // Not a regular, so there's nothing to say either way.
  expect(flagsOf('Ben Bench')).toBeUndefined()
})

test.each([{ position: 'P' }, { order_by: 'salary' }, { max_age: 29.5 }, { team: 'LAD' }, { assumptions: { payroll: 501 } }])(
  'a search for %o, which the board cannot do, is refused',
  async (asked) => expect((await findResult(asked)).isError).toBe(true),
)

test('a search logs only the tool and whether it worked', async () => {
  await find({ position: 'C', assumptions: { payroll: 100 } })
  expect(logged).toEqual([[JSON.stringify({ connector: 'find_hitters', worked: true })]])
})

// Comparing hitters (#237).

const ALL_PARTS = ['projection', 'contract_and_value', 'development']

async function compareResult(hitters: unknown, asked: object = PROJECTION_ONLY, handler = partsConnector()) {
  return (await send(handler, 'tools/call', { name: 'compare_hitters', arguments: { hitters, ...asked } })).result
}

async function compare(hitters: string[], asked?: object) {
  const result = await compareResult(hitters, asked)
  expect(result.isError, JSON.stringify(result.content)).toBeFalsy()
  return result.structuredContent
}

/** The one text a failed comparison gives, having checked it gives nothing else. */
async function compareError(hitters: unknown, asked?: object, handler?: ReturnType<typeof connector>): Promise<string> {
  const result = await compareResult(hitters, asked, handler)
  expect(result.isError).toBe(true)
  expect(result.structuredContent).toBeUndefined()
  expect(result.content).toHaveLength(1)
  return result.content[0].text
}

test.each([
  ['at the defaults', undefined],
  ['at changed assumptions', CHANGED],
])("each hitter compared has the parts the lookup gives, %s, in the order asked for", async (_, assumptions) => {
  const names = ['Cal Controlled', 'Sam Signed']
  const answer = await compare(names, { parts: ALL_PARTS, assumptions })
  const looked = []
  for (const name of names) {
    const { hitter, projection, contract_and_value, development } = await partsOf(name, { parts: ALL_PARTS, assumptions })
    looked.push({ hitter, projection, contract_and_value, development })
  }
  expect(answer.hitters).toEqual(looked)
})

test('a comparison gives each hitter only the parts asked for, with the rules behind those', async () => {
  const { hitters, sources } = await compare(['Fay Free', 'Sam Signed', 'Una Unsigned', 'Pat Parttime'])
  expect(hitters).toHaveLength(4)
  for (const each of hitters) expect(Object.keys(each)).toEqual(['hitter', 'projection'])
  expect(new Set(sources).size).toBe(sources.length)
  expect(sources).toEqual((await partsOf('Sam Signed', PROJECTION_ONLY)).sources)
})

test("the numbers are the board's comparison's, which the link opens with the same hitters and assumptions", async () => {
  const names = ['Sam Signed', 'Fay Free', 'Cal Controlled']
  const { hitters, board_url, assumptions_changed } = await compare(names, {
    parts: ['projection', 'contract_and_value'],
    assumptions: { perWar: 9, payroll: 30 },
  })
  expect(assumptions_changed).toHaveLength(2)
  const url = new URL(board_url)
  expect(url.pathname).toBe('/compare')
  expect(url.searchParams.get('perWar')).toBe('9')
  expect(url.searchParams.get('payroll')).toBe('30')

  renderRoute(url.pathname + url.search, PARTS_SNAPSHOT)
  const table: HTMLTableElement = await screen.findByRole('table', { name: '2027 projection' })
  // The corner above the row labels is blank, so each row is read as it stands.
  const [head, ...rows] = [...table.rows].map(({ cells }) => [...cells].map((cell) => cell.textContent!))
  expect(head!.slice(1)).toEqual(names)
  const row = (label: string) =>
    Object.fromEntries(rows.find(([first]) => first === label)!.slice(1).map((text, i) => [names[i]!, text]))
  for (const { hitter: { name }, projection, contract_and_value: { salary_2027, value } } of hitters) {
    expect(row('Projected WAR (approx.)')[name]).toBe(projection.projected_war_approx.toFixed(1))
    expect(row('HR')[name]).toBe(String(projection.hr))
    const label = value.measure === 'surplus value' ? 'Surplus value' : 'Break-even salary (3 years)'
    expect(row(label)[name]).toContain(value.amount)
    expect(row('2027 salary')[name]).toContain(salary_2027.amount)
  }
})

test.each([[[]], [['Sam Signed']], [['Sam Signed', 'Fay Free', 'Cal Controlled', 'Chip Cheap', 'Lee Leaving']]])(
  'comparing %j says it takes two to four hitters',
  async (names) => expect(await compareError(names)).toContain('Name two to four hitters to compare.'),
)

test('the same hitter twice, however they are named, is an error saying to name different ones', async () => {
  const text = await compareError(['Sam Signed', 'Fay Free', String(SIGNED.mlbam_id)])
  expect(text).toMatch(/Sam Signed.*more than once/)
  expect(text).not.toContain('Fay Free')
})

test('every name that is unknown or matches more than one hitter is in the error', async () => {
  const text = await compareError(['Paul Skenes', 'Max Muncy', 'Jarrén Durán'], PROJECTION_ONLY, connector())
  expect(text).toContain('no hitter for "Paul Skenes"')
  expect(text).toContain('"Max Muncy" matches 2 hitters')
  expect(text).not.toContain('Durán')
})

test('a part that any hitter lacks fails the comparison, naming each hitter and what is missing', async () => {
  const text = await compareError(['Sam Signed', 'Una Unsigned', 'Pat Parttime'], { parts: ALL_PARTS })
  expect(text).toMatch(/no contract on file for Una Unsigned/i)
  expect(text).toMatch(/no contract on file for Pat Parttime/i)
  expect(text).toMatch(/Statcast metrics for Pat Parttime/)
  expect(text).not.toContain('Sam Signed')
  expect(text).not.toMatch(/\$|\.3\d/)
})

test('a comparison refuses an assumption outside its limits, and one with no parts', async () => {
  expect(await compareError(['Sam Signed', 'Fay Free'], { ...VALUE, assumptions: { perWar: 51 } })).toMatch(/from 1 to 50/)
  await compareError(['Sam Signed', 'Fay Free'], {})
})

test('a comparison logs only the tool and whether it worked', async () => {
  await compare(['Sam Signed', 'Fay Free'])
  await compareError(['Sam Signed', 'Nobody Atall'])
  expect(logged).toEqual([true, false].map((worked) => [JSON.stringify({ connector: 'compare_hitters', worked })]))
})

// The club's needs (#238).

const talked = (each: Hitter): Hitter => ({
  ...each,
  trade_report: { summary: `${each.name} is available.`, sources: [report('trade-talks')] },
})

// At C the club's best is 1.3, so an upgrade projects at least 2.3.
const TOP_C = seeker('Tom Top', 'C', 27, 4, teamControl('SEA', 2030))
const BAR_C = talked(seeker('Bo Bar', 'C', 27, 2.3, guaranteed('NYY', [2027], 90_000_000)))
const FLAGGED_C = withFlag(seeker('Flo Flagged', 'C', 27, 2.2, teamControl('SEA', 2030)))
const AGENT_C = seeker('Al Agent', 'C', 31, 3, freeAgent())
const FLAGGED_AGENT_C = withFlag(seeker('Fred Agent', 'C', 31, 1, freeAgent()))
// No target, though they project well enough to be an upgrade.
const OWN_C = seeker('Owen Own', 'C', 27, 6, teamControl(FAKE_CLUB.abbreviation, 2030))
const FLAGGED_DH = withFlag(seeker('Dee Flagged', 'DH', 27, 0.5, teamControl('SEA', 2030)))
const NEEDS_HITTERS = [TOP_C, BAR_C, FLAGGED_C, AGENT_C, FLAGGED_AGENT_C, OWN_C, FLAGGED_DH]
const NEEDS_SNAPSHOT = snapshotOf(...NEEDS_HITTERS)
const NEEDS_POOL: Pool = {
  positional_needs: [
    { position: 'DH', club_best: 0.7, regulars_median: 0.85 },
    { position: 'C', club_best: 1.3, regulars_median: 2.2 },
    { position: '1B', club_best: 0.6, regulars_median: 1.4 },
  ],
  targets: NEEDS_HITTERS.filter((each) => each !== OWN_C).map(({ mlbam_id }) => mlbam_id),
}

async function needsResult(asked: object, snapshot: Snapshot, pool: Pool, club = FAKE_CLUB) {
  const handler = connector({ snapshot, pool, club })
  return (await send(handler, 'tools/call', { name: 'show_club_needs', arguments: asked })).result
}

async function clubNeeds(asked: object = {}, snapshot = NEEDS_SNAPSHOT, pool = NEEDS_POOL, club = FAKE_CLUB) {
  const result = await needsResult(asked, snapshot, pool, club)
  expect(result.isError, JSON.stringify(result.content)).toBeFalsy()
  return result.structuredContent
}

test.each([
  ['at the defaults', {}],
  ['at changed assumptions', { assumptions: { payroll: 5, perWar: 9 } }],
])("each need, in order, has the needs guide's figures and the hitters it names, %s", async (_, asked) => {
  const { needs, payroll_room, board_url } = await clubNeeds(asked)
  const { pathname, search } = new URL(board_url)
  renderRoute(pathname + search, NEEDS_SNAPSHOT, FAKE_CLUB, NEEDS_POOL)
  const rows = rowsOf(await screen.findByRole('table', { name: /^Positional needs/ }))
  expect(needs.map(({ position }: { position: string }) => position)).toEqual(['C', '1B', 'DH'])
  expect(rows).toHaveLength(3)
  for (const [i, need] of needs.entries()) {
    const row = rows[i]!
    const named = row['Free agents & in trade talks']!
    expect(row.Position).toContain(need.position)
    expect(row["Club's best"]).toBe(need.club_best)
    expect(row["Regulars' median"]).toBe(need.regulars_median)
    expect(row['Short by']).toBe(need.short_by)
    expect(row['Fit payroll room']).toBe(
      need.targets > 0 && need.targets_fitting_payroll_room === 0
        ? `None of the ${need.targets} fit ${payroll_room}`
        : `${need.targets_fitting_payroll_room} of ${need.targets}`,
    )
    for (const { name, reported_path, value } of need.hitters) {
      expect(named.includes(name), name).toBe(reported_path !== undefined)
      if (reported_path) expect(named).toContain(value.amount)
    }
  }
  expect(needs[0].hitters.filter((each: { reported_path?: string }) => each.reported_path)).toHaveLength(3)
})

test('an upgrade projects at least the margin above the club\'s best, and a target who does not is marked', async () => {
  const { needs, rule } = await clubNeeds()
  const [catcher] = needs
  expect(catcher.upgrades).toBe(3)
  expect(catcher.hitters.map(({ name, upgrade }: { name: string; upgrade: boolean }) => [name, upgrade])).toEqual([
    ['Tom Top', true],
    ['Al Agent', true],
    ['Bo Bar', true],
    // The guide names him as a free agent, though he's a target only for his upside flag.
    ['Fred Agent', false],
  ])
  expect(rule).toContain('at least 1.0 Projected WAR (approx.) more than')
  expect(rule).toContain(FAKE_CLUB.name)
})

test("the upgrade margin is the snapshot's", async () => {
  const { needs, rule } = await clubNeeds({}, { ...NEEDS_SNAPSHOT, upgrade_margin: 2 })
  expect(needs[0].upgrades).toBe(1)
  expect(rule).toContain('at least 2.0 Projected WAR (approx.) more than')
})

test('a need with no upgrade says so', async () => {
  const [, first, dh] = (await clubNeeds()).needs
  expect(first).toMatchObject({ upgrades: 0, targets: 0, hitters: [], summary: 'No upgrade at 1B.' })
  // Her flag makes her a target, and no report says she could be had.
  expect(dh).toMatchObject({ upgrades: 0, targets: 1, hitters: [], summary: 'No upgrade at DH.' })
})

test("a hitter's numbers are the ones the search gives, and trade talks come with their dated reports", async () => {
  const { needs } = await clubNeeds()
  const found = (await find({ position: 'C' }, connector({ snapshot: NEEDS_SNAPSHOT, pool: NEEDS_POOL }))).hitters
  for (const { upgrade: _, reported_path: __, trade_talks: ___, ...rest } of needs[0].hitters) expect(found).toContainEqual(rest)
  const bar = needs[0].hitters.find(({ name }: { name: string }) => name === 'Bo Bar')
  expect(bar).toMatchObject({
    reported_path: 'in trade talks',
    trade_talks: { summary: 'Bo Bar is available.', reports: [{ published: 'December 1, 2026', publisher: 'The Daily Example' }] },
  })
})

test('at most 25 hitters are given, shared across the needs, with how many each has and how to see the rest', async () => {
  const at = (position: Hitter['position'], count: number) =>
    Array.from({ length: count }, (_, i) => seeker(`${position} ${i}`, position, 27, 3 + i / 10, teamControl('SEA', 2030)))
  // A free agent, the least of the upgrades, whom the guide names.
  const agent = seeker('Last Agent', 'C', 27, 2.4, freeAgent())
  const hitters = [agent, ...at('C', 20), ...at('1B', 3), ...at('DH', 20)]
  const pool = { ...NEEDS_POOL, targets: hitters.map(({ mlbam_id }) => mlbam_id) }
  const { needs, summary } = await clubNeeds({}, snapshotOf(...hitters), pool)
  expect(needs.map((need: { hitters: unknown[] }) => need.hitters.length)).toEqual([11, 3, 11])
  expect(needs.map((need: { upgrades: number }) => need.upgrades)).toEqual([21, 3, 20])
  expect(namesIn(needs[0]).slice(0, 2)).toEqual(['C 19', 'C 18'])
  expect(namesIn(needs[0])).toContain('Last Agent')
  expect(needs[0].summary).toMatch(/^21 upgrades at C.*11.*reported path first.*find_hitters.*position C/)
  expect(needs[1].summary).toBe('3 upgrades at 1B.')
  expect(summary).toMatch(/3 positional needs.*44 upgrades/)
})

test('a club with no positional needs says so', async () => {
  const club = { ...FAKE_CLUB, name: 'Harbor Bay Gulls' }
  const answer = await clubNeeds({}, NEEDS_SNAPSHOT, { ...NEEDS_POOL, positional_needs: [] }, club)
  expect(answer).toMatchObject({ club: 'Harbor Bay Gulls', needs: [], summary: 'The Harbor Bay Gulls have no positional needs.' })
})

test("the club's needs refuse an assumption outside its limits, and log only the tool", async () => {
  expect((await needsResult({ assumptions: { perWar: 51 } }, NEEDS_SNAPSHOT, NEEDS_POOL)).content[0].text).toMatch(/from 1 to 50/)
  expect(logged).toEqual([[JSON.stringify({ connector: 'show_club_needs', worked: false })]])
})

// A hitter's Brief (#239).

const BRIEFED = hitter('Pía Published', { position: '3B' })
const BLOCKED = hitter('Blake Blocked')
const NO_BRIEF = hitter('Nico Nobrief')
const OFF_POOL = hitter('Otto Offpool')
const BRIEF_SNAPSHOT = snapshotOf(BRIEFED, BLOCKED, NO_BRIEF, OFF_POOL)
const BRIEF_POOL: Pool = { positional_needs: [], targets: [BRIEFED, BLOCKED, NO_BRIEF].map(({ mlbam_id }) => mlbam_id) }

const PUBLISHED: PublishedBrief = {
  status: 'published', mlbam_id: BRIEFED.mlbam_id, name: BRIEFED.name, input_hash: 'a'.repeat(64), attempts: 1,
  input_tokens: 1400, output_tokens: 380,
  // Spacing, markup and symbols that anything but a straight copy would change.
  summary: { text: 'Projects for  3.0 Projected WAR (approx.) — “worth” a look.', fact_ids: ['war'] },
  case_for: [
    { text: 'Fits the $42.50M room.', fact_ids: ['room', 'war'] },
    { text: 'A <b>bold</b> **claim** & more.', fact_ids: ['war'] },
  ],
  case_against: [
    { text: 'The asking price is high.', fact_ids: ['talks'] },
    { text: 'The projection could be wrong.', fact_ids: ['war'] },
  ],
  development_focus_areas: [
    { area: 'Lift the ball', text: 'More fly balls.', fact_ids: ['war'] },
    { area: 'Chase less', text: 'Fewer chases.', fact_ids: ['talks', 'room'] },
  ],
  facts: [
    { id: 'room', label: 'Payroll room', value: 42_500_000, unit: 'dollars', display: '$42.50M', source: 'Club profile', source_url: null },
    { id: 'talks', label: 'Trade report', value: 'listening', unit: 'text', display: 'Listening on offers', source: 'Bay Times', source_url: 'https://www.example.com/listening' },
    { id: 'war', label: '2027 Projected WAR (approx.)', value: 3, unit: 'war', display: '3.0', source: 'Snapshot (Marcel projection)', source_url: null },
  ],
}
const BRIEFS: Briefs = {
  schema_version: 1, club: FAKE_CLUB.abbreviation, generated_at: '2026-12-20T12:00:00Z',
  snapshot_built_at: BRIEF_SNAPSHOT.built_at, prompt_version: 'v7', model_id: 'test.model-1',
  stats: { published: 2, passed_first_try: 2, retried: 0, blocked: 1, input_tokens: 5830, output_tokens: 1560 },
  briefs: [
    PUBLISHED,
    {
      status: 'blocked', mlbam_id: BLOCKED.mlbam_id, name: BLOCKED.name, input_hash: 'b'.repeat(64), attempts: 2,
      input_tokens: 3030, output_tokens: 800, failure_reasons: ['ungrounded_number'],
    },
    { ...PUBLISHED, mlbam_id: OFF_POOL.mlbam_id, name: OFF_POOL.name },
  ],
}

async function briefResult(named: string, briefs: Briefs | null = BRIEFS, asked: object = {}) {
  const handler = connector({ snapshot: BRIEF_SNAPSHOT, pool: BRIEF_POOL, briefs })
  return (await send(handler, 'tools/call', { name: 'get_brief', arguments: { hitter: named, ...asked } })).result
}

async function briefOf(named: string, briefs?: Briefs) {
  const result = await briefResult(named, briefs)
  expect(result.isError, JSON.stringify(result.content)).toBeFalsy()
  return result.structuredContent
}

async function briefError(named: string, briefs?: Briefs | null): Promise<string> {
  const result = await briefResult(named, briefs)
  expect(result.isError).toBe(true)
  expect(result.structuredContent).toBeUndefined()
  expect(result.content).toHaveLength(1)
  return result.content[0].text
}

/** The text of the page at `link`, once its heading is up. */
async function briefPageAt(link: string, briefs: Briefs): Promise<string> {
  renderRoute(new URL(link).pathname, BRIEF_SNAPSHOT, FAKE_CLUB, BRIEF_POOL, briefs)
  await screen.findByRole('heading', { level: 1, name: /Published/ })
  return screen.getByRole('main').textContent!
}

test("a Brief's text is exactly the committed text, each claim with the facts it cites", async () => {
  const { brief, hitter: who } = await briefOf('pia published')
  expect(who).toMatchObject({ mlbam_id: BRIEFED.mlbam_id, name: 'Pía Published' })
  const cited = (claim: { facts: number[] }) => claim.facts.map((n) => brief.facts.find(({ number }: { number: number }) => number === n).label)
  const labels = (ids: string[]) => ids.map((id) => PUBLISHED.facts.find((fact) => fact.id === id)!.label)
  for (const [given, committed] of [
    [[brief.summary], [PUBLISHED.summary]],
    [brief.case_for, PUBLISHED.case_for],
    [brief.case_against, PUBLISHED.case_against],
    [brief.development_focus_areas, PUBLISHED.development_focus_areas],
  ]) {
    expect(given.map(({ text }: { text: string }) => text)).toEqual(committed.map(({ text }: { text: string }) => text))
    expect(given.map(cited)).toEqual(committed.map(({ fact_ids }: { fact_ids: string[] }) => labels(fact_ids)))
  }
  expect(brief.development_focus_areas.map(({ area }: { area: string }) => area)).toEqual(['Lift the ball', 'Chase less'])
  // Numbered as the page numbers them, in the order the Brief first cites them.
  expect(brief.facts).toEqual([
    { number: 1, label: '2027 Projected WAR (approx.)', value: '3.0', source: 'Snapshot (Marcel projection)' },
    { number: 2, label: 'Payroll room', value: '$42.50M', source: 'Club profile' },
    { number: 3, label: 'Trade report', value: 'Listening on offers', source: 'Bay Times', url: 'https://www.example.com/listening' },
  ])
})

test("a Brief is labeled as written by AI at the defaults, in the Brief page's words, and links to that page", async () => {
  const { brief, board_url, assumptions_changed } = await briefOf(String(BRIEFED.mlbam_id))
  expect(brief.label).toBe('Written by AI, at the default assumptions.')
  expect(assumptions_changed).toEqual([])
  expect(board_url).toBe(`https://board.example/brief/${BRIEFED.mlbam_id}`)
  const page = await briefPageAt(board_url, BRIEFS)
  expect(brief.title).toBe('Pía Published: Acquisition & Development Brief')
  for (const text of [brief.title, brief.written, brief.cannot_tell_you]) expect(page).toContain(text)
  expect(brief.written).toContain('Written for the Riverton Otters on December 20, 2026')
  expect(brief.cannot_tell_you).toContain("It hasn't seen medical records")
  for (const { number, label, value, source } of brief.facts) expect(page).toContain(`[${number}] ${label}: ${value}. ${source}`)
})

test('a Brief from an older snapshot says the data has been rebuilt since, as its page does', async () => {
  const older = { ...BRIEFS, snapshot_built_at: '2026-12-01T00:00:00Z' }
  const { brief, board_url } = await briefOf('Pía Published', older)
  expect(brief.written).toContain('has been rebuilt since')
  expect(await briefPageAt(board_url, older)).toContain(brief.written)
})

test('a blocked Brief is an error that says so and holds none of its content', async () => {
  const text = await briefError('Blake Blocked')
  expect(text).toMatch(/Blake Blocked.*was blocked.*failed the citation check twice/)
  expect(text).not.toMatch(/ungrounded|bbbb|3030/)
})

test('a hitter who is not a target, and a target with no Brief, are different errors', async () => {
  // Otto has one in the file, but he's no target.
  expect(await briefError('Otto Offpool')).toMatch(/Otto Offpool isn't one of the club's targets/)
  const text = await briefError('Nico Nobrief')
  expect(text).toMatch(/There's no Brief for Nico Nobrief/)
  expect(text).not.toMatch(/isn't one of/)
})

test('a site with Briefs turned off says they are unavailable, whoever is asked for', async () => {
  for (const name of ['Pía Published', 'Blake Blocked', 'Otto Offpool', 'Nobody Atall']) {
    expect(await briefError(name, null)).toContain('Briefs are unavailable on this site.')
  }
})

test('a Brief finds its hitter as the lookup does', async () => {
  expect(await briefError('Paul Skenes')).toContain('covers hitters only')
  const handler = connector({ briefs: BRIEFS })
  const { result } = await send(handler, 'tools/call', { name: 'get_brief', arguments: { hitter: 'Max Muncy' } })
  expect(result.content[0].text).toContain('"Max Muncy" matches 2 hitters')
})

test('a Brief takes no assumptions', async () => {
  expect((await briefResult('Pía Published', BRIEFS, { assumptions: { perWar: 9 } })).isError).toBe(true)
  const { result } = await send(connector(), 'tools/list')
  const tool = result.tools.find(({ name }: { name: string }) => name === 'get_brief')
  expect(Object.keys(tool.inputSchema.properties)).toEqual(['hitter'])
  expect(tool.annotations.readOnlyHint).toBe(true)
})

test('a Brief logs only the tool and whether it worked', async () => {
  await briefOf('Pía Published')
  await briefError('Blake Blocked')
  expect(logged).toEqual([true, false].map((worked) => [JSON.stringify({ connector: 'get_brief', worked })]))
})
