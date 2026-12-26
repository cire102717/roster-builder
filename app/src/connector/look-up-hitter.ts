/** The connector's lookup: the parts asked for of one hitter, as the board shows them. */

import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { type AssumptionsInUse, assumptionsSearchOf } from '../assumptions.ts'
import type { BoardLink } from '../board-link.ts'
import { writeSearch } from '../shared-link.ts'
import type { Hitter } from '../snapshot/snapshot.gen.ts'
import { assumptionsInput, readAssumptions } from './assumptions-input.ts'
import { findHitter } from './find-hitter.ts'
import { HITTER, hitterOf, PARTS_DATA, PARTS_INPUT, partsOf } from './hitter-parts.ts'
import { type AnswerContext, registerTool } from './tool.ts'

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
          hitter: hitterOf(hitter, context),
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
