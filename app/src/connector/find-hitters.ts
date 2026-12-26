/** The connector's search: the hitters the board lists for the same choices, in the same order. */

import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { type AssumptionsInUse, assumptionsSearchOf } from '../assumptions.ts'
import type { BoardSearch } from '../board-link.ts'
import { listHitters } from '../board-list.ts'
import { NO_CONTRACT } from '../contract-text.ts'
import { fitsPayrollRoom, valuationOf } from '../hitter-valuation.ts'
import { isRegular, REGULAR_MIN_PA } from '../percentiles.ts'
import { POSITIONS } from '../positions.ts'
import { writeSearch } from '../shared-link.ts'
import type { Hitter } from '../snapshot/snapshot.gen.ts'
import { FLAG_NAMES } from '../upside-flags.ts'
import { assumptionsInput, readAssumptions } from './assumptions-input.ts'
import { HITTER, hitterOf, projectionOf, rulesFor, SALARY_IN_2027, salaryIn2027, statusOf, VALUE, valueOf } from './hitter-parts.ts'
import { MOST_HITTERS } from './limits.ts'
import { type AnswerContext, registerTool } from './tool.ts'

const WAR = 'Projected WAR (approx.)'

/** What each order asks of the board. Each value measure lists only the hitters who have it, so the two are
 * never ranked against each other. */
const ORDERS = {
  [WAR]: {},
  'surplus value': { sort: 'surplus-value', contract: 'under-contract' },
  'break-even salary': { sort: 'break-even-salary', contract: 'free-agent' },
} as const satisfies Record<string, BoardSearch>

const OTHER_MEASURE = {
  'surplus value': 'Free agents, who have a break-even salary instead of surplus value. The two are never ranked together.',
  'break-even salary': 'Hitters under contract or team control, who have surplus value instead of a break-even salary. The two are never ranked together.',
}

/** A hitter as a list gives them. */
export const FOUND = HITTER.extend({
  age: z.number().describe('Age in the season projected.'),
  projected_war_approx: z
    .number()
    .describe("Projected WAR (approx.) for the coming season: this board's own approximation, not fWAR or bWAR. Always call it approximate."),
  low_reliability: z.boolean().describe('Whether the board marks the projection as low reliability. If so, say it.'),
  upside_flags: z
    .array(z.string())
    .optional()
    .describe('Empty if they have none. Left out for a hitter who isn\'t a regular, whom the board doesn\'t check for them.'),
  contract_status: z.string().describe(`"${NO_CONTRACT}" if the board has none, and so no salary or value. If it says estimated, say so.`),
  salary_2027: SALARY_IN_2027.optional(),
  fits_payroll_room: z.boolean().optional(),
  value: VALUE.pick({ measure: true, amount: true }).optional(),
})

export function registerFindHitters(server: McpServer, context: AnswerContext): void {
  const { club, snapshot, pool } = context
  registerTool(server, context, {
    name: 'find_hitters',
    title: 'Find hitters',
    description:
      `Lists the hitters on the ${club.name} acquisition board that match a search, best first, at its default assumptions or ` +
      `changed ones. Gives at most ${MOST_HITTERS}, with no paging. Covers major league hitters only, not pitchers.`,
    input: z.strictObject({
      search: z
        .enum(['targets', 'all hitters'])
        .default('targets')
        .describe(
          '"targets": the hitters who suit the club, which the board starts from. "all hitters": everyone, including the ' +
            "club's own and many with no contract on file. Say which was searched.",
        ),
      position: z.enum(POSITIONS).optional().describe('Primary position.'),
      min_age: z.int().min(0).optional().describe('Youngest age to include, in the season projected.'),
      max_age: z.int().min(0).optional().describe('Oldest age to include, in the season projected. For "under 30", give 29.'),
      upside_flag: z.literal(true).optional().describe('Only hitters with an upside flag. Leave out otherwise.'),
      fits_payroll_room: z
        .literal(true)
        .optional()
        .describe("Only hitters whose 2027 salary, or a free agent's break-even salary, fits payroll room. Leave out otherwise."),
      order_by: z
        .enum(Object.keys(ORDERS) as (keyof typeof ORDERS)[])
        .default(WAR)
        .describe(
          'What to rank by, highest first. "surplus value" lists only hitters under contract or team control, and ' +
            '"break-even salary" only free agents: never merge or compare the two lists.',
        ),
      assumptions: assumptionsInput(club),
    }),
    data: {
      summary: z.string().describe('How many matched, how many are given, and in what order. Pass it on.'),
      matched: z.number().describe('How many hitters matched, which may be more than are given.'),
      hitters: z.array(FOUND).max(MOST_HITTERS),
      left_out: z
        .array(z.object({ hitters: z.number(), reason: z.string() }))
        .describe("Hitters who might suit the search but couldn't be checked or ranked. If there are any, say so: the list isn't complete."),
    },
    answer({ search: from, position, min_age, max_age, upside_flag, fits_payroll_room, order_by, assumptions: given }) {
      const assumptions = readAssumptions(club, given)
      const list = (search: BoardSearch) => listHitters(snapshot, pool, search, assumptions).hitters
      const everyone = from === 'all hitters'
      // What every hitter can be checked for, and then what some can't.
      const checkable: BoardSearch = { all: everyone || undefined, position, minAge: min_age, maxAge: max_age }
      const flagged: BoardSearch = { flagged: upside_flag && 1 }
      const fits: BoardSearch = { fits: fits_payroll_room }
      const order: BoardSearch = ORDERS[order_by]
      const search = { ...checkable, ...flagged, ...fits, ...order }
      const matching = list(search)

      const noContract = (hitter: Hitter) =>
        hitter.contract === null ? `${NO_CONTRACT}, so the board has no salary or value for them.` : undefined
      const leftOut = leftOutOf(list(checkable), [
        {
          passes: new Set(list({ ...checkable, ...flagged })),
          unchecked: (hitter) =>
            upside_flag && !isRegular(hitter, snapshot.season)
              ? `Not regulars (${REGULAR_MIN_PA} or more PA in ${snapshot.season}), the only hitters the board checks for upside flags.`
              : undefined,
        },
        { passes: new Set(list({ ...checkable, ...fits })), unchecked: (hitter) => (fits_payroll_room ? noContract(hitter) : undefined) },
        {
          passes: new Set(list({ ...checkable, ...order })),
          unchecked: (hitter) => (order_by === WAR ? undefined : (noContract(hitter) ?? OTHER_MEASURE[order_by])),
        },
      ])

      return {
        data: {
          summary: summaryOf(matching.length, everyone ? 'all hitters' : "the club's targets", order_by),
          matched: matching.length,
          hitters: matching.slice(0, MOST_HITTERS).map((hitter) => foundOf(hitter, assumptions, context)),
          left_out: leftOut,
        },
        rules: [
          ...rulesFor('projection', context),
          'Contract facts: public reports. look_up_hitter lists each hitter\'s, with its publication date.',
          ...rulesFor('contract_and_value', context).slice(1),
          ...rulesFor('development', context),
        ],
        assumptions,
        boardPath: `/${writeSearch({ ...search, ...assumptionsSearchOf(assumptions) })}`,
      }
    },
  })
}

/** A filter, or an order, that can't be checked for every hitter: who passes it, and why it can't be checked for a
 * hitter, if it can't. */
interface Check {
  passes: ReadonlySet<Hitter>
  unchecked: (hitter: Hitter) => string | undefined
}

/** How many of `hitters` can't be checked, by reason. One who fails any check that can be made isn't counted, since
 * they'd be ruled out anyway. One who can't be checked in two ways is counted once, for the first. */
function leftOutOf(hitters: Hitter[], checks: Check[]): { hitters: number; reason: string }[] {
  const counts = new Map<string, number>()
  for (const hitter of hitters) {
    const readings = checks.map(({ passes, unchecked }) => ({ passes: passes.has(hitter), reason: unchecked(hitter) }))
    if (readings.some(({ passes, reason }) => !passes && reason === undefined)) continue
    const missed = readings.find(({ passes }) => !passes)
    if (missed?.reason) counts.set(missed.reason, (counts.get(missed.reason) ?? 0) + 1)
  }
  return [...counts].map(([reason, count]) => ({ hitters: count, reason }))
}

/** How many of `searched` matched, in words, and whether that's more than an answer gives. */
function summaryOf(matched: number, searched: string, order: string): string {
  if (matched === 0) return `None of ${searched} match.`
  const found = `${matched} of ${searched} ${matched === 1 ? 'matches' : 'match'}`
  if (matched <= MOST_HITTERS) return `${found}, listed by ${order}, highest first.`
  return `${found}. These are the first ${MOST_HITTERS} by ${order}, highest first. To see the others, narrow the search.`
}

export function foundOf(hitter: Hitter, { valuation, payrollRoomDollars }: AssumptionsInUse, context: AnswerContext): z.input<typeof FOUND> {
  const { age, projected_war_approx, low_reliability } = projectionOf(hitter, context)
  const valued = valuationOf(hitter, valuation)
  return {
    ...hitterOf(hitter, context),
    age,
    projected_war_approx,
    low_reliability,
    upside_flags: isRegular(hitter, context.snapshot.season) ? hitter.upside_flags.map(({ rule }) => FLAG_NAMES[rule]) : undefined,
    contract_status: hitter.contract === null ? NO_CONTRACT : statusOf(hitter.contract.terms),
    ...(valued && {
      salary_2027: salaryIn2027(valued, valuation),
      fits_payroll_room: fitsPayrollRoom(valued, valuation, payrollRoomDollars),
      value: valueOf(valued),
    }),
  }
}
