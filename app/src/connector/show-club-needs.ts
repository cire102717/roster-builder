/** The connector's view of the club's needs: each positional need as the needs guide has it, with the upgrades there. */

import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { type AssumptionsInUse, assumptionsSearchOf } from '../assumptions.ts'
import { dollars, medianOfTenths } from '../format.ts'
import { firstProjectedSeason } from '../marcel.ts'
import { buildNeedsGuide, type NeedsGuideRow } from '../needs-guide.ts'
import { REGULAR_MIN_PA } from '../percentiles.ts'
import { writeSearch } from '../shared-link.ts'
import type { Hitter } from '../snapshot/snapshot.gen.ts'
import { assumptionsInput, readAssumptions } from './assumptions-input.ts'
import { FOUND, foundOf } from './find-hitters.ts'
import { REPORT, reportsOf, rulesFor } from './hitter-parts.ts'
import { MOST_HITTERS } from './limits.ts'
import { type AnswerContext, registerTool } from './tool.ts'

const AT_NEED = FOUND.extend({
  upgrade: z
    .boolean()
    .describe('Whether they meet `rule`. If false, they are a target only for an upside flag: never call them an upgrade.'),
  reported_path: z
    .enum(['free agent', 'in trade talks'])
    .optional()
    .describe("Left out if the board has no report of a way to acquire them, which doesn't mean they can't be had."),
  trade_talks: z.object({ summary: z.string(), reports: z.array(REPORT) }).optional(),
})

const NEED = z.object({
  position: z.string(),
  club_best: z.string().describe("The club's best Projected WAR (approx.) there for the coming season."),
  regulars_median: z.string().describe('The median Projected WAR (approx.) of the regulars there.'),
  short_by: z.string().describe('How far the club is below that median. The needs are listed widest gap first.'),
  summary: z.string().describe('How many upgrades there are, and how to see any not given. Pass it on.'),
  upgrades: z.number().describe('How many targets there are upgrades, which may be more than are given.'),
  targets: z.number().describe('Every target there, including any who are targets only for an upside flag.'),
  targets_fitting_payroll_room: z.number(),
  hitters: z
    .array(AT_NEED)
    .describe(
      'Listed by Projected WAR (approx.), highest first. Holds those with a reported path first, then the best other ' +
        'upgrades, as far as there is room. Never rank a surplus value against a break-even salary.',
    ),
})

export function registerShowClubNeeds(server: McpServer, context: AnswerContext): void {
  const { club, snapshot, pool } = context
  registerTool(server, context, {
    name: 'show_club_needs',
    title: "Show the club's needs",
    description:
      `Shows where the ${club.name} are weakest: each positional need, how far short they are, and the hitters who would be ` +
      `an upgrade there, at the board's default assumptions or changed ones. Gives at most ${MOST_HITTERS} hitters in all.`,
    input: z.strictObject({ assumptions: assumptionsInput(club) }),
    data: {
      summary: z.string(),
      rule: z.string().describe('What makes a position a need and a hitter an upgrade. Explain it with the answer.'),
      payroll_room: z.string(),
      needs: z.array(NEED),
    },
    answer({ assumptions: given }) {
      const assumptions = readAssumptions(club, given)
      const rows = buildNeedsGuide(snapshot, pool, assumptions)
      const shares = shareOut(rows.map(worthGiving), MOST_HITTERS)
      const upgrades = rows.reduce((total, row) => total + row.upgrades.length, 0)
      return {
        data: {
          summary:
            rows.length === 0
              ? `The ${club.name} have no positional needs.`
              : `The ${club.name} have ${counted(rows.length, 'positional need')}, with ${counted(upgrades, 'upgrade')} among their targets.`,
          rule: ruleFor(context),
          payroll_room: dollars(assumptions.payrollRoomDollars),
          needs: rows.map((row, i) => needOf(row, shares[i]!, assumptions, context)),
        },
        rules: [
          `Positional needs and upgrades: this board's own rules: ${context.origin}/methodology#pool`,
          ...rulesFor('projection', context),
          "Contract facts: public reports. look_up_hitter lists each hitter's, with its publication date.",
          ...rulesFor('contract_and_value', context).slice(1),
          ...rulesFor('development', context),
        ],
        assumptions,
        boardPath: `/${writeSearch(assumptionsSearchOf(assumptions))}`,
      }
    },
  })
}

function ruleFor({ club, snapshot: { season, upgrade_margin: margin } }: AnswerContext): string {
  const projected = firstProjectedSeason(season)
  return (
    `A positional need is a position where the best ${projected} Projected WAR (approx.) on the ${club.name} is below the ` +
    `median of the regulars there, the hitters with at least ${REGULAR_MIN_PA} PA in ${season}. An upgrade is a regular ` +
    `who isn't on the ${club.name} and projects at least ${margin.toFixed(1)} Projected WAR (approx.) more than their best ` +
    `there in ${projected}. The needs rest on the ${season} roster, so they don't reflect moves since.`
  )
}

/** Who's worth giving at a need, in the order to make room for them: everyone the needs guide names, then the other upgrades. */
function worthGiving({ freeAgents, tradeTalks, upgrades }: NeedsGuideRow): Hitter[] {
  return [...new Set([...freeAgents, ...tradeTalks].map(({ hitter }) => hitter).concat(upgrades))]
}

/** As many of each of `lists` as fit in `room` in all, taken from each in turn so that no need crowds out another. */
function shareOut<Item>(lists: Item[][], room: number): Item[][] {
  const shares = lists.map((): Item[] => [])
  const longest = Math.max(0, ...lists.map((list) => list.length))
  let left = room
  for (let i = 0; i < longest; i++) {
    for (const [n, list] of lists.entries()) {
      if (i < list.length && left > 0) {
        shares[n]!.push(list[i]!)
        left--
      }
    }
  }
  return shares
}

function needOf(
  row: NeedsGuideRow,
  hitters: Hitter[],
  assumptions: AssumptionsInUse,
  context: AnswerContext,
): z.input<typeof NEED> {
  const { need, shortBy, targetCount, fitCount, upgrades, freeAgents } = row
  const upgradesGiven = hitters.filter((hitter) => upgrades.includes(hitter)).length
  return {
    position: need.position,
    club_best: need.club_best.toFixed(1),
    regulars_median: medianOfTenths(need.regulars_median),
    short_by: shortBy,
    summary:
      upgrades.length === 0
        ? `No upgrade at ${need.position}.`
        : `${counted(upgrades.length, 'upgrade')} at ${need.position}.` +
          (upgradesGiven < upgrades.length
            ? ` ${upgradesGiven} are given here: any with a reported path first, then the best of the others. To see the rest, use find_hitters for targets at position ${need.position}.`
            : ''),
    upgrades: upgrades.length,
    targets: targetCount,
    targets_fitting_payroll_room: fitCount,
    hitters: hitters
      .map((hitter) => {
        const isFreeAgent = freeAgents.some((freeAgent) => freeAgent.hitter === hitter)
        const talks = isFreeAgent ? null : hitter.trade_report
        return {
          ...foundOf(hitter, assumptions, context),
          upgrade: upgrades.includes(hitter),
          reported_path: isFreeAgent ? ('free agent' as const) : talks ? ('in trade talks' as const) : undefined,
          trade_talks: talks ? { summary: talks.summary, reports: reportsOf([['trade talks', talks.sources]]) } : undefined,
        }
      })
      .sort((a, b) => b.projected_war_approx - a.projected_war_approx),
  }
}

/** A count of something, in words: "1 upgrade", "3 upgrades". */
function counted(count: number, thing: string): string {
  return `${count} ${thing}${count === 1 ? '' : 's'}`
}
