/** The connector's seam: its request handler. A test sends what an assistant would send, and reads
 * what comes back. */

import { screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { ClubProfile, Pool } from '../src/club.ts'
import { connectorHandler } from '../src/connector/handler.ts'
import type { Snapshot } from '../src/snapshot/snapshot.gen.ts'
import { FAKE_CLUB } from './fake-club.ts'
import { everyoneTargeted } from './fake-pool.ts'
import { hitter, snapshotOf } from './hitters.ts'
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
}: { on?: boolean; snapshot?: Snapshot; club?: ClubProfile; pool?: Pool } = {}) {
  return connectorHandler({ on, snapshot, club, pool })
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

async function lookUp(name: unknown, handler = connector()) {
  const { result } = await send(handler, 'tools/call', { name: 'look_up_hitter', arguments: { hitter: name } })
  return result
}

/** The one text a failed lookup gives, having checked it gives nothing else. */
async function errorOf(name: unknown, handler = connector()): Promise<string> {
  const result = await lookUp(name, handler)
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
})

test('a client on the 2026 protocol, which sends no handshake, is answered too', async () => {
  const response = await connector()(
    modern('tools/call', { name: 'look_up_hitter', arguments: { hitter: 'Rodolfo Duran' } }, { 'mcp-name': 'look_up_hitter' }),
  )
  expect((await message(response)).result.structuredContent.hitter.name).toBe('Rodolfo Durán')
})

test('the lookup is marked read-only and declares what it takes and returns', async () => {
  const { result } = await send(connector(), 'tools/list')
  expect(result.tools.map(({ name }: { name: string }) => name)).toEqual(['look_up_hitter'])
  const [tool] = result.tools
  expect(tool.annotations).toMatchObject({ readOnlyHint: true, openWorldHint: false })
  expect(tool.inputSchema.required).toEqual(['hitter'])
  expect(Object.keys(tool.outputSchema.properties)).toEqual(
    expect.arrayContaining(['club', 'hitter', 'projection', 'sources', 'data_built', 'notice', 'board_url']),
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
