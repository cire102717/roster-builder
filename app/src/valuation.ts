/** The valuation (ADR-0006, ADR-0008): what a hitter's projected seasons are worth against what
 * they're owed, under the assumptions. A hitter under contract or team control gets surplus
 * value; a free agent, who is owed nothing yet, gets a break-even salary instead. It reads
 * nothing but its inputs, so the board can value every target again whenever an assumption
 * changes. */

/** A season of Projected WAR (approx.). The snapshot's projected seasons fit as they are. */
export interface ProjectedWar {
  season: number
  war: number
}

/** The assumptions the valuation reads, under the keys and in the units `defaultAssumptions`
 * gives them: dollars, percents and years. The minimum salary and dollars per WAR are 2027's. */
export interface ValuationAssumptions {
  minimumSalary: number
  dollarsPerWar: number
  /** Percent a year. */
  salaryInflation: number
  /** Percent of market value. */
  arbitrationYear1: number
  arbitrationYear2: number
  arbitrationYear3: number
  /** Percent a year. */
  discountRate: number
  /** Years. */
  freeAgentContractLength: number
}

/** What a hitter is owed from 2027, as a contract row gives it. */
export type Contract =
  | { status: 'free agent' }
  /** Team control through `lastSeason`, `estimated` when no report states it. */
  | { status: 'team control'; lastSeason: number; estimated: boolean }
  | {
      status: 'guaranteed'
      /** Each guaranteed season's average annual value. */
      salaries: GuaranteedSeason[]
      options: Option[]
      /** The seasons after which the hitter can opt out. */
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

/** A season's salary: sourced from the contract, or estimated by its rule, the minimum salary or
 * a percentage of market value. */
export type Salary =
  | { dollars: number; basis: 'sourced' }
  | { dollars: number; basis: 'estimated'; rule: 'minimum salary' | { percentOfMarketValue: number } }

/** The option rule's decision on a season: an option, exercised or declined, or an opt-out after
 * the season before, taken or not. An opt-out is decided as a player option on the season,
 * whose salary is the one the hitter gives up by leaving. */
export type OptionDecision =
  | { kind: Option['kind']; price: number; buyout: number; exercised: boolean }
  | { kind: 'opt-out'; salary: number; optedOut: boolean }

/** A season in the valuation horizon. When its option is declined or the hitter opts out, they
 * don't play it: its salary is any buyout, its surplus is minus that, and the horizon ends with
 * it. */
export interface ValuedSeason {
  season: number
  war: number
  marketValue: number
  status: ContractStatus
  salary: Salary
  option?: OptionDecision
  /** Market value minus salary, in this season's dollars. */
  surplus: number
  /** The surplus discounted to 2027. */
  presentValue: number
}

/** A free agent's season: what it's worth. */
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
      /** The seasons' present values, summed. */
      surplusValue: number
      /** For a hitter under team control: its last season, and whether it's estimated. */
      teamControl?: { lastSeason: number; estimated: boolean }
    }
  | {
      measure: 'break-even salary'
      /** The assumed contract length, at most six seasons. */
      contractLength: number
      seasons: MarketSeason[]
      breakEven: { dollars: number } | 'below the minimum salary'
    }

// The first season valued.
const FIRST_SEASON = 2027
// The most seasons the valuation horizon covers.
const MOST_SEASONS = 6

/** `contract`'s valuation, given the hitter's Projected WAR (approx.) for each season. */
export function valuation(
  war: readonly ProjectedWar[],
  contract: Contract,
  assumptions: ValuationAssumptions,
): Valuation {
  if (contract.status === 'free agent') {
    const contractLength = Math.min(assumptions.freeAgentContractLength, MOST_SEASONS)
    const seasons = Array.from({ length: contractLength }, (_, index) =>
      marketSeason(war, FIRST_SEASON + index, assumptions),
    )
    // The flat salary S where the discounted market values, less S discounted, sum to zero.
    const discounts = seasons.map(({ season }) => discount(season, assumptions))
    const dollars =
      seasons.reduce((sum, { marketValue }, index) => sum + marketValue * discounts[index]!, 0) /
      discounts.reduce((sum, factor) => sum + factor, 0)
    return {
      measure: 'break-even salary',
      contractLength,
      seasons,
      breakEven: dollars < assumptions.minimumSalary ? 'below the minimum salary' : { dollars },
    }
  }
  const seasons: ValuedSeason[] = []
  const lastSeason =
    contract.status === 'team control'
      ? contract.lastSeason
      : Math.max(...[...contract.salaries, ...contract.options].map(({ season }) => season))
  for (let season = FIRST_SEASON; season <= Math.min(lastSeason, FIRST_SEASON + MOST_SEASONS - 1); season++) {
    const { war: projectedWar, marketValue } = marketSeason(war, season, assumptions)
    let status: ContractStatus
    let salary: Salary
    let decision: OptionDecision | undefined
    if (contract.status === 'guaranteed') {
      const option = contract.options.find((option) => option.season === season)
      if (option) {
        const exercised =
          option.kind === 'mutual'
            ? false
            : option.kind === 'player'
              ? option.price > marketValue
              : marketValue > option.price - option.buyout
        status = 'option year'
        decision = { kind: option.kind, price: option.price, buyout: option.buyout, exercised }
        salary = { dollars: exercised ? option.price : option.buyout, basis: 'sourced' }
      } else {
        status = 'guaranteed'
        const owed = contract.salaries.find((guaranteed) => guaranteed.season === season)!.dollars
        if (contract.optOutsAfter.includes(season - 1)) {
          const optedOut = !(owed > marketValue)
          decision = { kind: 'opt-out', salary: owed, optedOut }
          salary = { dollars: optedOut ? 0 : owed, basis: 'sourced' }
        } else {
          salary = { dollars: owed, basis: 'sourced' }
        }
      }
    } else {
      const minimumSalary: Salary = {
        dollars: assumptions.minimumSalary * growth(season, assumptions),
        basis: 'estimated',
        rule: 'minimum salary',
      }
      const arbitrationYear = season - (contract.lastSeason - 3)
      if (arbitrationYear === 1 || arbitrationYear === 2 || arbitrationYear === 3) {
        const percent = assumptions[`arbitrationYear${arbitrationYear}`]
        const share = (marketValue * percent) / 100
        status = `arbitration year ${arbitrationYear}`
        salary =
          share < minimumSalary.dollars
            ? minimumSalary
            : { dollars: share, basis: 'estimated', rule: { percentOfMarketValue: percent } }
      } else {
        status = 'pre-arbitration'
        salary = minimumSalary
      }
    }
    // A hitter whose option is declined, or who opts out, doesn't play the season, so its market
    // value isn't counted.
    const leaves = decision !== undefined && (decision.kind === 'opt-out' ? decision.optedOut : !decision.exercised)
    const surplus = (leaves ? 0 : marketValue) - salary.dollars
    seasons.push({
      season,
      war: projectedWar,
      marketValue,
      status,
      salary,
      ...(decision && { option: decision }),
      surplus,
      presentValue: surplus * discount(season, assumptions),
    })
    if (leaves) {
      break
    }
  }
  return {
    measure: 'surplus value',
    ...(contract.status === 'team control' && {
      teamControl: { lastSeason: contract.lastSeason, estimated: contract.estimated },
    }),
    seasons,
    surplusValue: seasons.reduce((sum, { presentValue }) => sum + presentValue, 0),
  }
}

/** `season`'s Projected WAR (approx.) and what it's worth. */
function marketSeason(war: readonly ProjectedWar[], season: number, assumptions: ValuationAssumptions): MarketSeason {
  const projection = war.find((projection) => projection.season === season)
  if (projection === undefined) {
    throw new Error(`No Projected WAR (approx.) for ${season}, a season in the valuation horizon`)
  }
  const projectedWar = projection.war
  return {
    season,
    war: projectedWar,
    // Never less than zero: the club can always play a replacement-level hitter instead.
    marketValue: Math.max(0, projectedWar * assumptions.dollarsPerWar * growth(season, assumptions)),
  }
}

/** What salary inflation has grown a 2027 dollar to by `season`. */
function growth(season: number, assumptions: ValuationAssumptions): number {
  return (1 + assumptions.salaryInflation / 100) ** (season - FIRST_SEASON)
}

/** What a dollar in `season` is worth in 2027, at the discount rate. */
function discount(season: number, assumptions: ValuationAssumptions): number {
  return 1 / (1 + assumptions.discountRate / 100) ** (season - FIRST_SEASON)
}
