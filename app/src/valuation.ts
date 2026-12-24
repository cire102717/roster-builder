/** The valuation (ADR-0006, ADR-0008): the market value of a hitter's projected seasons against
 * what they're owed, under the assumptions. A hitter under contract or team control gets surplus
 * value; a free agent, who is owed nothing yet, gets a break-even salary instead. It reads
 * nothing but its inputs, so the board can value every target again whenever an assumption
 * changes. */

import type { defaultAssumptions } from './assumptions.ts'

/** A season of Projected WAR (approx.). The snapshot's projected seasons fit as they are. */
export interface ProjectedWar {
  season: number
  war: number
}

/** The assumptions the valuation reads, as numbers: dollars, percents and years. All but payroll
 * room. The minimum salary and dollars per WAR are read as 2027's. */
export type ValuationAssumptions = Record<
  Exclude<keyof ReturnType<typeof defaultAssumptions>, 'payrollRoom'>,
  number
>

/** What a hitter is owed from 2027, as a contract row gives it: a contract, under team control
 * or guaranteed, or nothing yet, as a free agent. */
export type ContractOrFreeAgent = { kind: 'free agent' } | TeamControl | GuaranteedContract

/** Team control through `lastSeason`, `estimated` when no report states it. */
export interface TeamControl {
  kind: 'team control'
  lastSeason: number
  estimated: boolean
}

/** A guaranteed contract: each guaranteed season's average annual value, the options on later
 * seasons, and the seasons after which the hitter can opt out. */
export interface GuaranteedContract {
  kind: 'guaranteed contract'
  salaries: GuaranteedSeason[]
  options: Option[]
  optOutsAfter: number[]
}

/** A guaranteed season and its average annual value. */
export interface GuaranteedSeason {
  season: number
  dollars: number
}

/** An option on a season: its price and the buyout owed if it's declined. */
export interface Option {
  season: number
  kind: 'club' | 'player' | 'mutual' | 'vesting'
  price: number
  buyout: number
}

/** How a season's salary is set. */
export type ContractStatus =
  | 'pre-arbitration'
  | 'arbitration year 1'
  | 'arbitration year 2'
  | 'arbitration year 3'
  | 'guaranteed'
  | 'option year'

/** A season's salary: sourced from the contract, estimated by its rule (the minimum salary or a
 * percentage of market value), or nothing, when the hitter doesn't play the season and no
 * buyout is owed. */
export type Salary =
  | { dollars: number; basis: 'sourced' }
  | { dollars: number; basis: 'estimated'; rule: 'minimum salary' | { percentOfMarketValue: number } }
  | { dollars: 0; basis: 'nothing owed' }

/** The option rule's decision on a season: an option, exercised or declined, or an opt-out after
 * the season before, taken or not. An opt-out is decided as a player option on the season,
 * whose salary is the one the hitter gives up by leaving. */
export type OptionDecision =
  | { kind: Option['kind']; price: number; buyout: number; exercised: boolean }
  | { kind: 'opt-out'; salary: number; optedOut: boolean }

/** A season in the valuation horizon. When its option is declined or the hitter opts out, they
 * don't play it: its market value isn't counted, its salary is any buyout, and the horizon ends
 * with it. */
export interface ValuedSeason {
  season: number
  war: number
  marketValue: number
  status: ContractStatus
  salary: Salary
  option?: OptionDecision
  /** What the club gains from the season less what it pays, in this season's dollars: market
   * value minus salary, or minus the buyout alone in a season the hitter doesn't play. */
  surplus: number
  /** The surplus discounted to 2027. */
  presentValue: number
}

/** A season's Projected WAR (approx.) and its market value. */
export interface MarketSeason {
  season: number
  war: number
  marketValue: number
}

/** A hitter's valuation: surplus value for a hitter under contract or team control, or
 * break-even salary for a free agent. */
export type Valuation =
  | {
      measure: 'surplus value'
      seasons: ValuedSeason[]
      /** Each played season's market value, discounted to 2027 and summed. */
      marketValue: number
      /** Each season's salary (or buyout), discounted to 2027 and summed. */
      salary: number
      /** The seasons' present values, summed. Equals marketValue minus salary before rounding. */
      surplusValue: number
      /** For a hitter under team control: its last season, and whether it's estimated. */
      teamControl?: { lastSeason: number; estimated: boolean }
    }
  | {
      measure: 'break-even salary'
      /** The assumed contract length, at most six seasons. */
      contractLength: number
      seasons: MarketSeason[]
      /** Each season's market value over the assumed contract length, discounted to 2027 and summed. */
      marketValue: number
      breakEven: { dollars: number } | 'below the minimum salary'
    }

/** The first season valued, and the one every season's surplus is discounted to. */
export const FIRST_SEASON_VALUED = 2027
// The most seasons the valuation horizon covers.
const MOST_SEASONS = 6
/** The last season the valuation horizon can cover. What's owed after it isn't counted. */
export const LAST_SEASON_VALUED = FIRST_SEASON_VALUED + MOST_SEASONS - 1

// What a season costs when the hitter doesn't play it and no buyout is owed.
const NOTHING_OWED: Salary = { dollars: 0, basis: 'nothing owed' }

/** `contract`'s valuation, given the hitter's `projected` Projected WAR (approx.) for each
 * season. Throws for what it can't value, rather than valuing it as zero. */
export function valuation(
  projected: readonly ProjectedWar[],
  contract: ContractOrFreeAgent,
  assumptions: ValuationAssumptions,
): Valuation {
  switch (contract.kind) {
    case 'free agent':
      return breakEvenSalary(projected, assumptions)
    case 'team control':
      return {
        measure: 'surplus value',
        teamControl: { lastSeason: contract.lastSeason, estimated: contract.estimated },
        ...withSurplusValue(underTeamControl(projected, contract, assumptions), assumptions),
      }
    case 'guaranteed contract':
      return {
        measure: 'surplus value',
        ...withSurplusValue(underContract(projected, contract, assumptions), assumptions),
      }
  }
}

/** A free agent's break-even salary: the flat yearly salary at which their surplus value over
 * the assumed contract length, at most six seasons, is zero. */
function breakEvenSalary(projected: readonly ProjectedWar[], assumptions: ValuationAssumptions): Valuation {
  const length = assumptions.freeAgentContractLength
  if (!(length >= 1)) {
    throw new Error(`The free-agent contract length is ${length} years, but a contract covers at least one season`)
  }
  const contractLength = Math.min(length, MOST_SEASONS)
  const seasons = horizon(FIRST_SEASON_VALUED + contractLength - 1, 'The free-agent contract').map((season) =>
    marketSeason(projected, season, assumptions),
  )
  // The salary S where each season's market value less S, discounted, sums to zero:
  // S = Σ market value × discount ÷ Σ discount.
  const discounts = seasons.map(({ season }) => discount(season, assumptions))
  const marketValue = sum(seasons.map(({ marketValue }, index) => marketValue * discounts[index]!))
  const dollars = marketValue / sum(discounts)
  return {
    measure: 'break-even salary',
    contractLength,
    seasons,
    marketValue,
    breakEven: dollars < assumptions.minimumSalary ? 'below the minimum salary' : { dollars },
  }
}

/** Each season of team control in the valuation horizon, its salary estimated by rule. */
function underTeamControl(
  projected: readonly ProjectedWar[],
  contract: TeamControl,
  assumptions: ValuationAssumptions,
): ValuedSeason[] {
  return horizon(contract.lastSeason, 'Team control').map((season) => {
    const market = marketSeason(projected, season, assumptions)
    return valued(market, estimatedSalary(market, contract.lastSeason, assumptions), assumptions)
  })
}

/** How a season of team control ending in `lastSeason` is paid. Its last three seasons are
 * arbitration years 1–3, paid their share of market value; earlier ones are pre-arbitration,
 * paid the minimum salary. Neither is less than the season's minimum salary. */
function estimatedSalary(
  { season, marketValue }: MarketSeason,
  lastSeason: number,
  assumptions: ValuationAssumptions,
): Terms {
  const minimumSalary: Salary = {
    dollars: assumptions.minimumSalary * growth(season, assumptions),
    basis: 'estimated',
    rule: 'minimum salary',
  }
  const arbitrationYear = season - lastSeason + 3
  if (arbitrationYear !== 1 && arbitrationYear !== 2 && arbitrationYear !== 3) {
    return { status: 'pre-arbitration', salary: minimumSalary }
  }
  const percent = assumptions[`arbitrationYear${arbitrationYear}`]
  const share = (marketValue * percent) / 100
  return {
    status: `arbitration year ${arbitrationYear}`,
    salary:
      share < minimumSalary.dollars
        ? minimumSalary
        : { dollars: share, basis: 'estimated', rule: { percentOfMarketValue: percent } },
  }
}

/** Each season of a guaranteed contract in the valuation horizon, through the first one the
 * hitter doesn't play: a declined option or an opt-out taken ends the horizon. */
function underContract(
  projected: readonly ProjectedWar[],
  contract: GuaranteedContract,
  assumptions: ValuationAssumptions,
): ValuedSeason[] {
  const seasons: ValuedSeason[] = []
  for (const season of horizon(guaranteedThrough(contract), 'The guaranteed contract')) {
    const market = marketSeason(projected, season, assumptions)
    const valuedSeason = valued(market, contractTerms(contract, market), assumptions)
    seasons.push(valuedSeason)
    if (leaves(valuedSeason.option)) {
      break
    }
  }
  return seasons
}

/** How a guaranteed contract pays a season: its sourced salary, or its option's price or buyout,
 * with the option rule's decision on any option or opt-out. */
function contractTerms(contract: GuaranteedContract, { season, marketValue }: MarketSeason): Terms {
  const option = contract.options.find((option) => option.season === season)
  const optOut = contract.optOutsAfter.includes(season - 1)
  if (option && optOut) {
    throw new Error(
      `The opt-out after ${season - 1} comes before an option season, which the option rule doesn't cover`,
    )
  }
  if (option) {
    const exercised = optionExercised(option, marketValue)
    return {
      status: 'option year',
      salary: exercised ? sourced(option.price) : buyout(option),
      option: { kind: option.kind, price: option.price, buyout: option.buyout, exercised },
    }
  }
  const guaranteed = contract.salaries.find((salary) => salary.season === season)
  if (guaranteed === undefined) {
    throw new Error(`The guaranteed contract gives no salary or option for ${season}`)
  }
  if (!optOut) {
    return { status: 'guaranteed', salary: sourced(guaranteed.dollars) }
  }
  const optedOut = !playerTakes(guaranteed.dollars, marketValue)
  return {
    status: 'guaranteed',
    salary: optedOut ? NOTHING_OWED : sourced(guaranteed.dollars),
    option: { kind: 'opt-out', salary: guaranteed.dollars, optedOut },
  }
}

/** The option rule: whether `option` is exercised at its season's market value. */
function optionExercised({ kind, price, buyout }: Option, marketValue: number): boolean {
  switch (kind) {
    case 'club':
    case 'vesting':
      // The buyout is owed either way, so exercising costs the price less the buyout.
      return marketValue > price - buyout
    case 'player':
      return playerTakes(price, marketValue)
    case 'mutual':
      return false
  }
}

/** The option rule's reading of a player's choice, on a player option or an opt-out: they take
 * `salary` when it exceeds their market value. */
function playerTakes(salary: number, marketValue: number): boolean {
  return salary > marketValue
}

/** Whether the option rule's `decision` means the hitter doesn't play its season: its option is
 * declined, or he takes the opt-out before it. The pages read it to say a season isn't played. */
export function leaves(decision: OptionDecision | undefined): boolean {
  if (decision === undefined) {
    return false
  }
  return decision.kind === 'opt-out' ? decision.optedOut : !decision.exercised
}

/** How a season is paid: its contract status, its salary, and the option rule's decision on it. */
interface Terms {
  status: ContractStatus
  salary: Salary
  option?: OptionDecision
}

/** `market`'s season, paid as `terms` say, with its surplus in its own dollars and in 2027's. */
function valued(market: MarketSeason, terms: Terms, assumptions: ValuationAssumptions): ValuedSeason {
  const surplus = (leaves(terms.option) ? 0 : market.marketValue) - terms.salary.dollars
  return { ...market, ...terms, surplus, presentValue: surplus * discount(market.season, assumptions) }
}

/** `seasons`, with their market value, salary and surplus totals in 2027 dollars. A season the
 * hitter doesn't play counts no market value, and its buyout, if any, as salary. */
function withSurplusValue(seasons: ValuedSeason[], assumptions: ValuationAssumptions) {
  return {
    seasons,
    marketValue: sum(seasons.map((season) => (leaves(season.option) ? 0 : season.marketValue) * discount(season.season, assumptions))),
    salary: sum(seasons.map((season) => season.salary.dollars * discount(season.season, assumptions))),
    surplusValue: sum(seasons.map(({ presentValue }) => presentValue)),
  }
}

/** The last season `contract` owes the hitter anything, options included: the end of team control, or
 * a guaranteed contract's last salary or option. None for a free agent, who is owed nothing yet. */
export function owedThrough(contract: ContractOrFreeAgent): number | undefined {
  switch (contract.kind) {
    case 'free agent':
      return undefined
    case 'team control':
      return contract.lastSeason
    case 'guaranteed contract':
      return guaranteedThrough(contract)
  }
}

/** A guaranteed contract's last salary or option, whichever is later. */
function guaranteedThrough(contract: GuaranteedContract): number {
  return Math.max(...[...contract.salaries, ...contract.options].map(({ season }) => season))
}

/** The valuation horizon for what's owed through `lastSeason`: the seasons from 2027, at most
 * six. `owed` names what ends then, for the error when it ended before 2027. */
function horizon(lastSeason: number, owed: string): number[] {
  if (lastSeason < FIRST_SEASON_VALUED) {
    throw new Error(`${owed} ends in ${lastSeason}, before the valuation horizon starts in ${FIRST_SEASON_VALUED}`)
  }
  const seasons = Math.min(lastSeason - FIRST_SEASON_VALUED + 1, MOST_SEASONS)
  return Array.from({ length: seasons }, (_, index) => FIRST_SEASON_VALUED + index)
}

/** `season`'s Projected WAR (approx.) and its market value. */
function marketSeason(
  projected: readonly ProjectedWar[],
  season: number,
  assumptions: ValuationAssumptions,
): MarketSeason {
  const projectedSeason = projected.find((projectedSeason) => projectedSeason.season === season)
  if (projectedSeason === undefined) {
    throw new Error(`No Projected WAR (approx.) for ${season}, a season in the valuation horizon`)
  }
  return {
    season,
    war: projectedSeason.war,
    // Never less than zero: the club can always play a replacement-level hitter instead.
    marketValue: Math.max(0, projectedSeason.war * assumptions.dollarsPerWar * growth(season, assumptions)),
  }
}

/** A sourced salary of `dollars`. */
function sourced(dollars: number): Salary {
  return { dollars, basis: 'sourced' }
}

/** What a declined option costs: its buyout, or nothing when it has none. */
function buyout(option: Option): Salary {
  return option.buyout > 0 ? sourced(option.buyout) : NOTHING_OWED
}

/** What salary inflation has grown a 2027 dollar to by `season`. */
function growth(season: number, assumptions: ValuationAssumptions): number {
  return (1 + assumptions.salaryInflation / 100) ** (season - FIRST_SEASON_VALUED)
}

/** What a dollar in `season` is worth in 2027, at the discount rate. */
function discount(season: number, assumptions: ValuationAssumptions): number {
  return 1 / (1 + assumptions.discountRate / 100) ** (season - FIRST_SEASON_VALUED)
}

/** `values` added up. */
function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0)
}
