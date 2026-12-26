/** The connector's lookup: one hitter's projection, as the board shows it. */

import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import type { BoardLink } from '../board-link.ts'
import { reliabilityText, whole } from '../format.ts'
import { projectedLine } from '../lines.ts'
import { firstProjectedSeason, isLowReliability, LOW_RELIABILITY } from '../marcel.ts'
import { writeSearch } from '../shared-link.ts'
import type { Hitter } from '../snapshot/snapshot.gen.ts'
import { FREE_AGENT, OURS, shownTeam, UNKNOWN_TEAM } from '../teams.ts'
import { findHitter } from './find-hitter.ts'
import { type AnswerContext, CannotAnswer, registerTool } from './tool.ts'

const HITTER = z.object({
  mlbam_id: z.number(),
  name: z.string(),
  position: z.string().describe('Primary position.'),
  team: z
    .string()
    .describe(
      `Team as of the lockout for a hitter whose contract the board has on file, or "${FREE_AGENT}". For anyone else, their ` +
        `team at the end of the latest season, or "${UNKNOWN_TEAM}". "${OURS}" marks the club's own. It may have changed since.`,
    ),
})

const PROJECTION = z.object({
  season: z.number().describe('The season projected.'),
  age: z.number().describe('Age in that season.'),
  pa: z.number().describe('Projected plate appearances.'),
  hr: z.number(),
  sb: z.number(),
  bb: z.number(),
  so: z.number(),
  woba: z.number(),
  projected_war_approx: z
    .number()
    .describe('Projected WAR (approx.): this board\'s own approximation, not fWAR or bWAR. Always call it approximate.'),
  reliability: z
    .number()
    .describe("Marcel's reliability, from 0 to 1: how much the projection rests on the hitter's history rather than the league average."),
  low_reliability: z
    .boolean()
    .describe(`Whether reliability is below ${LOW_RELIABILITY}, which the board marks as low. If so, say it.`),
})

export function registerLookUpHitter(server: McpServer, context: AnswerContext): void {
  registerTool(server, context, {
    name: 'look_up_hitter',
    title: 'Look up a hitter',
    description:
      `Gets one hitter's projection for the coming season, with its reliability, from the ${context.club.name} acquisition board. ` +
      'Covers major league hitters only, not pitchers.',
    input: z.object({
      hitter: z
        .string()
        .max(100)
        .describe('The hitter\'s name, or their MLBAM ID in digits. Capitals and accents don\'t matter.'),
    }),
    data: { hitter: HITTER, projection: PROJECTION },
    answer({ hitter: named }) {
      const hitter = findHitter(context, named)
      return {
        data: {
          hitter: {
            mlbam_id: hitter.mlbam_id,
            name: hitter.name,
            position: hitter.position,
            team: shownTeam(hitter, context.club.abbreviation),
          },
          projection: projectionOf(hitter, firstProjectedSeason(context.snapshot.season)),
        },
        rules: [
          `Projection and reliability: Marcel, a published projection method, worked out by this board: ${context.origin}/methodology#marcel`,
          `Projected WAR (approx.): this board's own approximation: ${context.origin}/methodology#war`,
        ],
        boardPath: boardPathTo(hitter, context),
      }
    },
  })
}

/** The hitter's projection for `season`, each number rounded as the board writes it. */
function projectionOf(hitter: Hitter, season: number): z.input<typeof PROJECTION> {
  const line = projectedLine(hitter, season)
  if (line === undefined) throw new CannotAnswer(`The board has no ${season} projection for ${hitter.name}.`)
  const { reliability } = hitter.projection
  return {
    season,
    age: line.age,
    pa: whole(line.pa),
    hr: whole(line.hr),
    sb: whole(line.sb),
    bb: whole(line.bb),
    so: whole(line.so),
    // The snapshot stores both of these to the decimals the board shows.
    woba: line.woba,
    projected_war_approx: line.war,
    reliability: Number(reliabilityText(reliability)),
    low_reliability: isLowReliability(reliability),
  }
}

/** The board with only `hitter`'s name searched for, listing every hitter if they aren't a target. */
function boardPathTo(hitter: Hitter, { pool }: AnswerContext): string {
  const search: BoardLink = { q: hitter.name, all: pool.targets.includes(hitter.mlbam_id) ? undefined : true }
  return `/${writeSearch(search)}`
}
