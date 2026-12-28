/** The parts of a hitter a person can ask for: the projection, the contract and value, and development. Each comes
 * from the board's own modules, written as the board writes it, or fails if the board lacks it. */

import { z } from 'zod'
import type { AssumptionsInUse } from '../assumptions.ts'
import { estimatedControlRule, NO_CONTRACT, optionText, salaryRuns } from '../contract-text.ts'
import { SAVANT } from '../credits.ts'
import { day, dollars, LIST, reliabilityText, roundedAsWritten, seasonSpan, whole, years } from '../format.ts'
import { costIn2027, fitsPayrollRoom, payrollFitReading, valuationOf } from '../hitter-valuation.ts'
import { projectedLine } from '../lines.ts'
import { firstProjectedSeason, isLowReliability, LOW_RELIABILITY } from '../marcel.ts'
import { isRegular, REGULAR_MIN_PA } from '../percentiles.ts'
import type { Citation, Contract, Hitter, ProjectedSeason } from '../snapshot/snapshot.gen.ts'
import { statcastFacts } from '../statcast-text.ts'
import { FREE_AGENT, OURS, shownTeam, UNKNOWN_TEAM } from '../teams.ts'
import { FLAG_NAMES, flagFacts } from '../upside-flags.ts'
import type { Valuation, ValuationAssumptions } from '../valuation.ts'
import { decisionText, leavingText, salaryRule, statusName, WHAT_A_TRADE_COSTS } from '../valuation-text.ts'
import { type AnswerContext, CannotAnswer, forEach } from './tool.ts'

const PARTS = ['projection', 'contract_and_value', 'development'] as const

type Part = (typeof PARTS)[number]

/** The input that says which parts are wanted. */
export const PARTS_INPUT = z
  .array(z.enum(PARTS))
  .min(1)
  .describe(
    'Which parts to get. Ask only for what the question needs, because the whole request fails if the board lacks one. ' +
      '"projection": the coming season\'s stats, Projected WAR (approx.) and reliability. ' +
      '"contract_and_value": the contract, 2027 salary, payroll fit, and surplus value or break-even salary. ' +
      '"development": upside flags and Statcast metrics, which the board has for regulars only.',
  )

/** Who a hitter is, which every answer about one gives. */
export const HITTER = z.object({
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

export const REPORT = z.object({
  supports: z.array(z.enum(['team as of the lockout', 'contract', 'trade talks'])).describe('What it was cited for.'),
  title: z.string(),
  publisher: z.string(),
  url: z.string(),
  published: z.string().describe('The day it was published. Give it with any fact the report supports.'),
})

export const SALARY_IN_2027 = z.object({
  amount: z.string().optional().describe("Left out if they don't play 2027 under the contract."),
  basis: z
    .enum(['sourced', 'estimated', 'break-even', 'none'])
    .describe(
      '"sourced" from the contract; "estimated" by `rule`; "break-even" for a free agent, who has no salary yet, so ' +
        'payroll fit counts their break-even salary, or the minimum salary if that\'s higher; or "none", for the reason in `rule`. ' +
        'Say which.',
    ),
  rule: z.string().optional(),
})

export const VALUE = z.object({
  measure: z
    .enum(['surplus value', 'break-even salary'])
    .describe(
      'Two different measures: always name which, and never rank or compare one against the other. Surplus value is ' +
        'market value minus salary over `seasons`, in 2027 dollars. Break-even salary is the highest yearly salary ' +
        `at which a free agent's surplus value is zero. ${WHAT_A_TRADE_COSTS}`,
    ),
  amount: z.string().describe('In total for surplus value; a year for a break-even salary.'),
  seasons: z.string().describe('The seasons valued, which may stop before the contract does.'),
  contract_length: z.string().optional().describe('For a break-even salary: the contract length assumed.'),
  market_value: z.string().describe('Over those seasons, in 2027 dollars.'),
  salary: z.string().optional().describe('For surplus value: over those seasons, in 2027 dollars.'),
  option_decisions: z.array(z.string()).optional().describe('How the board assumes each option or opt-out goes.'),
})

const CONTRACT_AND_VALUE = z.object({
  contract: z.object({
    team_as_of_lockout: z.string().describe('"None" for a free agent.'),
    status: z.string().describe('If it says estimated, say so.'),
    guaranteed_salaries: z.array(z.string()).optional().describe("The contract's average annual value, by season."),
    options: z.array(z.string()).optional(),
    opt_outs: z.string().optional().describe('The seasons after which the hitter can opt out.'),
    trade_talks: z.string().optional().describe('What reports say of their team trading them.'),
    reports: z.array(REPORT).describe('The public reports the contract facts come from.'),
  }),
  salary_2027: SALARY_IN_2027,
  payroll_fit: z.object({
    fits: z.boolean().describe('Whether the 2027 salary is within payroll room. False if there is none.'),
    payroll_room: z.string().describe("The club's payroll room in use."),
    over_by: z.string().optional().describe('How far the 2027 salary is over payroll room. Left out if it fits or there is none.'),
  }),
  value: VALUE,
})

const DEVELOPMENT = z.object({
  season: z.number().describe('The season these facts happened in. They are not a projection.'),
  upside_summary: z.string(),
  upside_flags: z
    .array(z.object({ flag: z.string(), facts: z.string().describe('What set it off, with its thresholds.') }))
    .describe('Signs that Statcast metrics run ahead of results. Empty if they have none, which is an answer, not a gap.'),
  statcast: z.array(z.object({ metric: z.string(), value: z.string() })),
})

/** The parts as an answer declares them, each there only if it was asked for. */
export const PARTS_DATA = {
  projection: PROJECTION.optional(),
  contract_and_value: CONTRACT_AND_VALUE.optional(),
  development: DEVELOPMENT.optional(),
}

type PartsData = z.input<z.ZodObject<typeof PARTS_DATA>>

/** `hitter`'s `parts`, with the rule behind each. Throws, naming everything that's missing, if the board lacks any. */
export function partsOf(
  hitter: Hitter,
  parts: Part[],
  assumptions: AssumptionsInUse,
  context: AnswerContext,
): { data: PartsData; rules: string[] } {
  const data: PartsData = {}
  forEach(new Set(parts), (part) => {
    if (part === 'projection') data.projection = projectionOf(hitter, context)
    else if (part === 'contract_and_value') data.contract_and_value = contractAndValueOf(hitter, assumptions, context)
    else data.development = developmentOf(hitter, context)
  })
  return { data, rules: PARTS.filter((part) => parts.includes(part)).flatMap((part) => rulesFor(part, context)) }
}

/** The rule or source behind each number in `part`. */
export function rulesFor(part: Part, { origin, snapshot }: AnswerContext): string[] {
  switch (part) {
    case 'projection':
      return [
        `Projection and reliability: Marcel, a published projection method, worked out by this board: ${origin}/methodology#marcel`,
        `Projected WAR (approx.): this board's own approximation: ${origin}/methodology#war`,
      ]
    case 'contract_and_value':
      return [
        'Contract facts: the public reports listed with the contract, unless marked as estimated.',
        `Market value, estimated salaries, surplus value and break-even salary: this board's own valuation: ${origin}/methodology#valuation`,
        `Default assumptions and payroll room, with their sources: ${origin}/methodology#assumptions`,
      ]
    case 'development':
      return [
        `Upside flags: this board's own rules: ${origin}/methodology#upside-flags`,
        `Statcast metrics, and the facts behind the upside flags: what happened in ${snapshot.season}, from ${SAVANT.name}, ${SAVANT.copyright}: ${SAVANT.url}`,
      ]
  }
}

/** Who `hitter` is, with their team as the board shows it. */
export function hitterOf(hitter: Hitter, { club }: AnswerContext): z.input<typeof HITTER> {
  return {
    mlbam_id: hitter.mlbam_id,
    name: hitter.name,
    position: hitter.position,
    team: shownTeam(hitter, club.abbreviation),
  }
}

/** The hitter's line for the first projected season. */
function firstProjectionOf(hitter: Hitter, { snapshot }: AnswerContext): ProjectedSeason {
  const season = firstProjectedSeason(snapshot.season)
  const line = projectedLine(hitter, season)
  if (line === undefined) throw new CannotAnswer(`The board has no ${season} projection for ${hitter.name}.`)
  return line
}

/** The hitter's projection, each number rounded as the board writes it. */
export function projectionOf(hitter: Hitter, context: AnswerContext): z.input<typeof PROJECTION> {
  const line = firstProjectionOf(hitter, context)
  const { reliability } = hitter.projection
  return {
    season: line.season,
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

/** The hitter's contract, what they'd cost in 2027 and whether that fits, and their value, at `assumptions`. */
function contractAndValueOf(
  hitter: Hitter,
  { valuation: assumptions, payrollRoomDollars }: AssumptionsInUse,
  context: AnswerContext,
): z.input<typeof CONTRACT_AND_VALUE> {
  // Without a projection there's nothing to value.
  firstProjectionOf(hitter, context)
  const valued = valuationOf(hitter, assumptions)
  if (hitter.contract === null || valued === undefined) {
    throw new CannotAnswer(
      `${NO_CONTRACT} for ${hitter.name}: they aren't any club's target, so the board has no salary, payroll fit or value for them.`,
    )
  }
  return {
    contract: contractOf(hitter.contract, hitter.trade_report),
    salary_2027: salaryIn2027(valued, assumptions),
    payroll_fit: payrollFitOf(valued, assumptions, payrollRoomDollars),
    value: valueOf(valued),
  }
}

function contractOf(
  { team, terms }: Contract,
  tradeReport: Hitter['trade_report'],
): z.input<typeof CONTRACT_AND_VALUE>['contract'] {
  return {
    team_as_of_lockout: team?.abbreviation ?? 'None',
    status: statusOf(terms),
    ...(terms.kind === 'guaranteed contract' && {
      guaranteed_salaries: salaryRuns(terms.salaries).map(
        ({ first, last, dollars: salary }) => `${seasonSpan(first, last)}: ${dollars(salary)} a year`,
      ),
      options: terms.options.map((option) => `${option.season}: ${optionText(option)}`),
      opt_outs: terms.opt_outs_after.length > 0 ? `After ${LIST.format(terms.opt_outs_after.map(String))}` : undefined,
    }),
    trade_talks: tradeReport?.summary,
    reports: reportsOf([
      ['team as of the lockout', team?.sources ?? []],
      ['contract', 'sources' in terms ? terms.sources : []],
      ['trade talks', tradeReport?.sources ?? []],
    ]),
  }
}

export function statusOf(terms: Contract['terms']): string {
  switch (terms.kind) {
    case 'free agent':
      return 'Free agent'
    case 'guaranteed contract':
      return 'Guaranteed contract'
    case 'team control':
      return `Team control through ${terms.last_season}`
    case 'estimated team control':
      return `Team control through ${terms.last_season}, estimated: ${estimatedControlRule(terms)}`
  }
}

type Report = z.input<typeof REPORT>

/** Each report cited, once, with everything it was cited for. */
export function reportsOf(cited: [Report['supports'][number], Citation[]][]): Report[] {
  const reports = new Map<string, Report>()
  for (const [fact, sources] of cited) {
    for (const { title, publisher, url, published } of sources) {
      const listed = reports.get(url)
      if (listed) listed.supports.push(fact)
      else reports.set(url, { supports: [fact], title, publisher, url, published: day(published) })
    }
  }
  return [...reports.values()]
}

function payrollFitOf(
  valued: Valuation,
  assumptions: ValuationAssumptions,
  payrollRoomDollars: number,
): z.input<typeof CONTRACT_AND_VALUE>['payroll_fit'] {
  const fits = fitsPayrollRoom(valued, assumptions, payrollRoomDollars)
  const payroll_room = dollars(payrollRoomDollars)
  const cost = costIn2027(valued, assumptions)?.dollars
  if (fits || cost === undefined) return { fits, payroll_room }
  // From the salary as written, as the comparison works out its total, unless that rounds down to within payroll room.
  const asWritten = roundedAsWritten(cost) - payrollRoomDollars
  return { fits, payroll_room, over_by: dollars(asWritten > 0 ? asWritten : cost - payrollRoomDollars) }
}

export function salaryIn2027(
  valued: Valuation,
  assumptions: ValuationAssumptions,
): z.input<typeof CONTRACT_AND_VALUE>['salary_2027'] {
  const reading = payrollFitReading(valued, assumptions)
  if (!('cost' in reading)) return { basis: 'none', rule: leavingText(reading.leaves) }
  const { dollars: amount, basis } = reading.cost
  const [first] = valued.measure === 'surplus value' ? valued.seasons : []
  return {
    amount: dollars(amount),
    basis,
    rule: first?.salary.basis === 'estimated' ? `${statusName(first.status)}: ${salaryRule(first.salary)}` : undefined,
  }
}

export function valueOf(valued: Valuation): z.input<typeof CONTRACT_AND_VALUE>['value'] {
  const shared = {
    measure: valued.measure,
    seasons: seasonSpan(valued.seasons[0]!.season, valued.seasons.at(-1)!.season),
    market_value: dollars(valued.marketValue),
  }
  if (valued.measure === 'break-even salary') {
    const { breakEven, contractLength } = valued
    return {
      ...shared,
      amount: breakEven === 'below the minimum salary' ? 'Below the minimum salary' : dollars(breakEven.dollars),
      contract_length: years(contractLength),
    }
  }
  const decisions = valued.seasons.flatMap(({ option, season }) => (option ? [decisionText(option, season)] : []))
  return {
    ...shared,
    amount: dollars(valued.surplusValue),
    salary: dollars(valued.salary),
    option_decisions: decisions.length > 0 ? decisions : undefined,
  }
}

/** The hitter's upside flags and Statcast metrics. The board shows them for regulars only. */
function developmentOf(hitter: Hitter, { snapshot: { season } }: AnswerContext): z.input<typeof DEVELOPMENT> {
  const { name, statcast, upside_flags: flags } = hitter
  if (!isRegular(hitter, season)) {
    throw new CannotAnswer(
      `The board has no upside flags or Statcast metrics for ${name}: it gives them for regulars only, ` +
        `hitters with ${REGULAR_MIN_PA} or more PA in ${season}.`,
    )
  }
  if (statcast === null) throw new CannotAnswer(`The board has no Statcast metrics for ${name}.`)
  return {
    season: statcast.season,
    upside_summary:
      flags.length === 0
        ? `${name} has no upside flag.`
        : `${name} has ${flags.length} upside ${flags.length === 1 ? 'flag' : 'flags'}.`,
    upside_flags: flags.map((flag) => ({ flag: FLAG_NAMES[flag.rule], facts: flagFacts(flag, season) })),
    statcast: statcastFacts(statcast),
  }
}
