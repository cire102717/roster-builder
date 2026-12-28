/** The connector: a read-only MCP server that answers from the board (ADR-0013). It keeps nothing
 * between requests, each of which gets a server of its own. */

import { createMcpHandler, McpServer, originValidationResponse } from '@modelcontextprotocol/server'
import type { ClubProfile } from '../club.ts'
import { registerCompareHitters } from './compare-hitters.ts'
import { registerFindHitters } from './find-hitters.ts'
import { registerGetBrief } from './get-brief.ts'
import { registerLookUpHitter } from './look-up-hitter.ts'
import { registerShowClubNeeds } from './show-club-needs.ts'
import type { AnswerContext } from './tool.ts'

/** The most a request may hold, in bytes. The longest a tool takes is far shorter. */
const MOST_BYTES = 64 * 1024

/** The connector's one address. The router also sends it /MCP, /mcp/ and /%6dcp, which the
 * firewall's rate limit, set on this path, might not cover. */
const PATH = '/mcp'

/** What answers a request at the connector's address: not found when it's switched off. */
export function connectorHandler({
  on,
  ...data
}: { on: boolean } & Omit<AnswerContext, 'origin'>): (request: Request) => Promise<Response> {
  if (!on) return async () => notFound()
  const { club } = data

  function serve(origin: string): McpServer {
    const server = new McpServer(
      {
        name: `roster-builder-${club.abbreviation.toLowerCase()}`,
        title: `${club.name} acquisition board`,
        version: '1.0.0',
      },
      { instructions: instructionsFor(club) },
    )
    registerLookUpHitter(server, { ...data, origin })
    registerFindHitters(server, { ...data, origin })
    registerCompareHitters(server, { ...data, origin })
    registerShowClubNeeds(server, { ...data, origin })
    registerGetBrief(server, { ...data, origin })
    return server
  }

  const handler = createMcpHandler(({ requestInfo }) => serve(new URL(requestInfo!.url).origin), {
    maxRequestBodySize: MOST_BYTES,
    // The tools never change while it runs, so there's nothing to hold a connection open for.
    maxSubscriptions: 0,
  })

  return async (request) => {
    const { hostname, pathname } = new URL(request.url)
    if (pathname !== PATH) return notFound()
    // A browser sends Origin with a page's request. Only the site's own pages may use it; an
    // assistant's servers send none.
    return originValidationResponse(request, [hostname]) ?? handler.fetch(request)
  }
}

function notFound(): Response {
  return new Response('Not found', { status: 404 })
}

/** What the connector tells an assistant about using it. */
function instructionsFor(club: ClubProfile): string {
  return [
    `This is the ${club.name} acquisition board: projections, contracts and values for the hitters the club could acquire.`,
    'Report only what these tools return. Give each number as it came, with its source, the date the data was built and the link to the board. If you work out a difference between two of them, give it exactly: don\'t round it.',
    "If a tool returns an error, pass it on: say what's missing. Don't fill the gap from memory, from another source or with an estimate.",
    "If an answer lists changed assumptions, say it's a what-if and what was changed.",
    "The board covers hitters only. It has nothing on pitchers, and nothing newer than the date its data was built.",
  ].join('\n')
}
