/** The connector's comparison: the same parts for two to four hitters, each as the lookup gives them. */

import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { assumptionsSearchOf } from '../assumptions.ts'
import { type ComparisonLink, FEWEST_COMPARED, MOST_COMPARED } from '../comparison-link.ts'
import { LIST } from '../format.ts'
import { writeSearch } from '../shared-link.ts'
import type { Hitter } from '../snapshot/snapshot.gen.ts'
import { assumptionsInput, readAssumptions } from './assumptions-input.ts'
import { findHitter, HITTER_INPUT } from './find-hitter.ts'
import { HITTER, hitterOf, PARTS_DATA, PARTS_INPUT, partsOf } from './hitter-parts.ts'
import { type AnswerContext, CannotAnswer, forEach, registerTool } from './tool.ts'

const WRONG_NUMBER = 'Name two to four hitters to compare.'

export function registerCompareHitters(server: McpServer, context: AnswerContext): void {
  registerTool(server, context, {
    name: 'compare_hitters',
    title: 'Compare hitters',
    description:
      `Gets the same parts for two to four hitters from the ${context.club.name} acquisition board, to set side by side, at ` +
      'its default assumptions or changed ones. If the board lacks a part for any of them, the whole request fails. ' +
      'Covers major league hitters only, not pitchers.',
    input: z.strictObject({
      hitters: z
        .array(HITTER_INPUT)
        .min(FEWEST_COMPARED, WRONG_NUMBER)
        .max(MOST_COMPARED, WRONG_NUMBER)
        .describe('Two to four different hitters.'),
      parts: PARTS_INPUT,
      assumptions: assumptionsInput(context.club),
    }),
    data: {
      hitters: z
        .array(z.object({ hitter: HITTER, ...PARTS_DATA }))
        .describe(
          'In the order asked for. Payroll fit is for each hitter alone, not for acquiring them together. If one has ' +
            "surplus value and another a break-even salary, don't say which is worth more by those.",
        ),
    },
    answer({ hitters: named, parts, assumptions: given }) {
      const assumptions = readAssumptions(context.club, given)
      const hitters = forEach(named, (name) => findHitter(context, name))
      refuseRepeats(hitters)
      const compared = forEach(hitters, (hitter) => ({ hitter, ...partsOf(hitter, parts, assumptions, context) }))
      const ids = hitters.map(({ mlbam_id }) => mlbam_id)
      // The comparison takes its hitters from the shortlist, so the link pins them too.
      const link: ComparisonLink = { shortlist: ids, compare: ids, ...assumptionsSearchOf(assumptions) }
      return {
        data: { hitters: compared.map(({ hitter, data }) => ({ hitter: hitterOf(hitter, context), ...data })) },
        // The same parts have the same rules behind them for every hitter.
        rules: compared[0]!.rules,
        assumptions,
        boardPath: `/compare${writeSearch(link)}`,
      }
    },
  })
}

/** Throws if any hitter is in `hitters` twice, as one named by both name and MLBAM ID is. */
function refuseRepeats(hitters: Hitter[]): void {
  const repeated = new Set(hitters.filter((hitter, i) => hitters.indexOf(hitter) !== i).map(({ name }) => name))
  if (repeated.size === 0) return
  throw new CannotAnswer(`The request names ${LIST.format(repeated)} more than once. Name two to four different hitters.`)
}
