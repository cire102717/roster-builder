/** How the pages name a valuation's terms, so the player card, the comparison, the methodology
 * page and the connector say them the same way. */

import { dollars, seasonSpan } from './format.ts'
import { type ContractStatus, FIRST_SEASON_VALUED, type OptionDecision, type Salary, type ValuedSeason } from './valuation.ts'

/** The rule an estimated salary is set by: "the minimum salary", or "40% of market value". */
export function salaryRule({ rule }: Extract<Salary, { basis: 'estimated' }>): string {
  return rule === 'minimum salary' ? 'the minimum salary' : `${rule.percentOfMarketValue}% of market value`
}

/** The rule behind a hitter's estimated salaries across `seasons`, in the methodology's words,
 * using the arbitration shares in use. Returns undefined when no season is estimated. */
export function estimatedSalaryRule(seasons: readonly ValuedSeason[]): string | undefined {
  const estimated = seasons.filter(
    (season): season is ValuedSeason & { salary: Extract<Salary, { basis: 'estimated' }> } =>
      season.salary.basis === 'estimated',
  )
  if (estimated.length === 0) return undefined

  type Run =
    | { kind: 'minimum'; seasons: number[] }
    | { kind: 'arbitration'; years: number[]; percents: number[] }

  const runs: Run[] = []
  for (const season of estimated) {
    if (season.salary.rule === 'minimum salary') {
      const previous = runs.at(-1)
      if (previous?.kind === 'minimum') previous.seasons.push(season.season)
      else runs.push({ kind: 'minimum', seasons: [season.season] })
    } else {
      const year = arbitrationYearOf(season.status)
      const previous = runs.at(-1)
      if (previous?.kind === 'arbitration') {
        previous.years.push(year)
        previous.percents.push(season.salary.rule.percentOfMarketValue)
      } else {
        runs.push({ kind: 'arbitration', years: [year], percents: [season.salary.rule.percentOfMarketValue] })
      }
    }
  }

  return runs
    .map((run) => {
      if (run.kind === 'minimum') {
        return `the minimum salary in ${seasonSpan(run.seasons[0]!, run.seasons[run.seasons.length - 1]!)}`
      }
      if (run.years.length === 1) {
        return `arbitration year ${run.years[0]} at ${run.percents[0]}% of market value`
      }
      if (run.years.length === 2) {
        return `arbitration years ${run.years[0]} and ${run.years[1]} at ${run.percents[0]}% and ${run.percents[1]}% of market value`
      }
      const span = `${run.years[0]}–${run.years[run.years.length - 1]}`
      const shares = `${run.percents.slice(0, -1).join(', ')} and ${run.percents.at(-1)}%`
      return `arbitration years ${span} at ${shares} of market value`
    })
    .join(', then ')
}

function arbitrationYearOf(status: ContractStatus): number {
  switch (status) {
    case 'arbitration year 1':
      return 1
    case 'arbitration year 2':
      return 2
    case 'arbitration year 3':
      return 3
    default:
      throw new Error(`Expected an arbitration status, got ${status}`)
  }
}

/** What a trade for a hitter would cost, which surplus value leaves out, said where it's broken down
 * and among the methodology page's limits: about as much as their surplus value. */
export const WHAT_A_TRADE_COSTS =
  'Surplus value is what a hitter is worth over their salary to any team, their own included, so their team would ' +
  'want about as much back in a trade.'

/** A contract status as a cell starts it: "Arbitration year 1". */
export function statusName(status: ContractStatus): string {
  return status.charAt(0).toUpperCase() + status.slice(1)
}

/** Why a hitter doesn't play 2027 under their contract, from the option rule's `decision`: it
 * declines their option on 2027, or has them take the opt-out after 2026. */
export function leavingText(decision: OptionDecision): string {
  const why =
    decision.kind === 'opt-out' ? `opt-out after ${FIRST_SEASON_VALUED - 1} taken` : `${decision.kind} option declined`
  return `Doesn't play ${FIRST_SEASON_VALUED}: ${why}`
}

/** The option rule's decision on a season, and why, as a sentence: whether an option is
 * exercised, or an opt-out after the season before is taken, and any buyout that counts. */
export function decisionText(decision: OptionDecision, season: number): string {
  if (decision.kind === 'opt-out') {
    return decision.optedOut
      ? `Opt-out after ${season - 1} taken: market value is above the ${season} salary. Nothing is owed.`
      : `Opt-out after ${season - 1} not taken: the ${season} salary is above market value.`
  }
  const buyout = !decision.exercised && decision.buyout > 0 ? ` The ${dollars(decision.buyout)} buyout counts.` : ''
  return `${OPTION_DECISIONS[decision.kind](decision)}${buyout}`
}

/** Each kind of option's decision, and why, without the buyout. */
const OPTION_DECISIONS: Record<Exclude<OptionDecision['kind'], 'opt-out'>, (option: OptionYearDecision) => string> = {
  club: (option) => `Club option ${clubDecision(option)}`,
  vesting: (option) => `Vesting option, counted as a club option, ${clubDecision(option)}`,
  player: ({ exercised }) =>
    exercised
      ? 'Player option exercised: the price is above market value.'
      : 'Player option declined: market value is above the price.',
  mutual: () => 'Mutual option declined: a mutual option is always declined, since both sides would have to want it.',
}

type OptionYearDecision = Exclude<OptionDecision, { kind: 'opt-out' }>

function clubDecision({ exercised, buyout }: OptionYearDecision): string {
  const cost = buyout > 0 ? 'the price minus the buyout' : 'the price'
  return exercised ? `exercised: market value is above ${cost}.` : `declined: market value is below ${cost}.`
}
