/** The connector's lookup: the parts asked for of one hitter, as the board shows them. */

import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { type AssumptionsInUse, assumptionsSearchOf } from '../assumptions.ts'
import type { BoardLink } from '../board-link.ts'
import { writeSearch } from '../shared-link.ts'
import type { Hitter } from '../snapshot/snapshot.gen.ts'
import { FREE_AGENT, OURS, shownTeam, UNKNOWN_TEAM } from '../teams.ts'
import { assumptionsInput, readAssumptions } from './assumptions-input.ts'
import { findHitter } from './find-hitter.ts'
import { PARTS_DATA, PARTS_INPUT, partsOf } from './hitter-parts.ts'
import { type AnswerContext, registerTool } from './tool.ts'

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

export function registerLookUpHitter(server: McpServer, context: AnswerContext): void {
  registerTool(server, context, {
    name: 'look_up_hitter',
    title: 'Look up a hitter',
    description:
      `Gets one hitter's projection, contract and value, or development from the ${context.club.name} acquisition board, at ` +
      'its default assumptions or changed ones. Covers major league hitters only, not pitchers.',
    input: z.strictObject({
      hitter: z
        .string()
        .max(100)
        .describe('The hitter\'s name, or their MLBAM ID in digits. Capitals and accents don\'t matter.'),
      parts: PARTS_INPUT,
      assumptions: assumptionsInput(context.club),
    }),
    data: { hitter: HITTER, ...PARTS_DATA },
    answer({ hitter: named, parts, assumptions: given }) {
      const assumptions = readAssumptions(context.club, given)
      const hitter = findHitter(context, named)
      const { data, rules } = partsOf(hitter, parts, assumptions, context)
      return {
        data: {
          hitter: {
            mlbam_id: hitter.mlbam_id,
            name: hitter.name,
            position: hitter.position,
            team: shownTeam(hitter, context.club.abbreviation),
          },
          ...data,
        },
        rules,
        assumptions,
        boardPath: boardPathTo(hitter, assumptions, context),
      }
    },
  })
}

/** The board at `assumptions` with only `hitter`'s name searched for, listing every hitter if they aren't a target. */
function boardPathTo(hitter: Hitter, assumptions: AssumptionsInUse, { pool }: AnswerContext): string {
  const search: BoardLink = {
    q: hitter.name,
    all: pool.targets.includes(hitter.mlbam_id) ? undefined : true,
    ...assumptionsSearchOf(assumptions),
  }
  return `/${writeSearch(search)}`
}
