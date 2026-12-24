/** Seam 3, the valuation: table-driven cases whose figures are worked out by hand, in the
 * comments beside them. Each case's Projected WAR (approx.), contract or free-agent status and
 * assumptions go in; the whole valuation comes out, or, for what can't be valued, an error.
 *
 * Every case starts from round-number assumptions, $10M per WAR and a $1M minimum salary, with
 * no salary inflation or discounting. A case that's about growth or discounting sets its own
 * rates, different from each other, so neither can hide a mistake in the other. */

import { expect, test } from 'vitest'
import {
  type ContractOrFreeAgent,
  type GuaranteedContract,
  type Salary,
  type Valuation,
  type ValuationAssumptions,
  valuation,
} from '../src/valuation.ts'
import { dependencies } from './source.ts'

const ASSUMPTIONS: ValuationAssumptions = {
  minimumSalary: 1_000_000,
  dollarsPerWar: 10_000_000,
  salaryInflation: 0,
  arbitrationYear1: 40,
  arbitrationYear2: 60,
  arbitrationYear3: 80,
  discountRate: 0,
  freeAgentContractLength: 3,
}

/** Projected WAR (approx.) for each season from 2027, in order. */
function projected(...war: number[]) {
  return war.map((value, index) => ({ season: 2027 + index, war: value }))
}

/** A guaranteed contract paying each `[season, dollars]`, with no options or opt-outs. A case
 * adds its own by spreading this. */
function guaranteed(...salaries: [season: number, dollars: number][]): GuaranteedContract {
  return {
    kind: 'guaranteed contract',
    salaries: salaries.map(([season, dollars]) => ({ season, dollars })),
    options: [],
    optOutsAfter: [],
  }
}

/** A sourced salary. */
function sourced(dollars: number): Salary {
  return { dollars, basis: 'sourced' }
}

/** What a season costs when the hitter doesn't play it and no buyout is owed. */
const NOTHING_OWED: Salary = { dollars: 0, basis: 'nothing owed' }

/** An estimated salary of the minimum salary. */
function minimum(dollars: number): Salary {
  return { dollars, basis: 'estimated', rule: 'minimum salary' }
}

/** An estimated salary of `percent` of market value. */
function arbitrationShare(percent: number, dollars: number): Salary {
  return { dollars, basis: 'estimated', rule: { percentOfMarketValue: percent } }
}

/** `value` with every number in it rounded to the cent, so figures grown or discounted in
 * floating point compare equal to the ones worked out by hand. */
function toTheCent<T>(value: T): T {
  return JSON.parse(JSON.stringify(value), (_key, field: unknown) =>
    typeof field === 'number' ? Math.round(field * 100) / 100 : field,
  ) as T
}

interface Case {
  name: string
  war: ReturnType<typeof projected>
  contract: ContractOrFreeAgent
  assumptions?: Partial<ValuationAssumptions>
  expected: Valuation
}

const CASES: Case[] = [
  {
    name: 'under team control, pre-arbitration seasons are paid the minimum salary and arbitration years their share of market value, all grown by salary inflation',
    war: projected(2, 2, 2, 2, 2, 2),
    contract: { kind: 'team control', lastSeason: 2031, estimated: false },
    assumptions: { salaryInflation: 10 },
    expected: {
      measure: 'surplus value',
      teamControl: { lastSeason: 2031, estimated: false },
      seasons: [
        // Market value: 2 WAR × $10M = $20M. Salary: the $1M minimum.
        { season: 2027, war: 2, marketValue: 20_000_000, status: 'pre-arbitration', salary: minimum(1_000_000),
          surplus: 19_000_000, presentValue: 19_000_000 },
        // Both grown 10%: $22M, and a $1.1M minimum.
        { season: 2028, war: 2, marketValue: 22_000_000, status: 'pre-arbitration', salary: minimum(1_100_000),
          surplus: 20_900_000, presentValue: 20_900_000 },
        // 2031 is the last season of team control, so 2029–31 are arbitration years 1–3.
        // $22M × 1.1 = $24.2M; 40% of it is $9.68M.
        { season: 2029, war: 2, marketValue: 24_200_000, status: 'arbitration year 1',
          salary: arbitrationShare(40, 9_680_000), surplus: 14_520_000, presentValue: 14_520_000 },
        // $24.2M × 1.1 = $26.62M; 60% of it is $15.972M.
        { season: 2030, war: 2, marketValue: 26_620_000, status: 'arbitration year 2',
          salary: arbitrationShare(60, 15_972_000), surplus: 10_648_000, presentValue: 10_648_000 },
        // $26.62M × 1.1 = $29.282M; 80% of it is $23.4256M. The horizon ends with team control.
        { season: 2031, war: 2, marketValue: 29_282_000, status: 'arbitration year 3',
          salary: arbitrationShare(80, 23_425_600), surplus: 5_856_400, presentValue: 5_856_400 },
      ],
      // $20M + $22M + $24.2M + $26.62M + $29.282M; $1M + $1.1M + $9.68M + $15.972M + $23.4256M
      marketValue: 122_102_000,
      salary: 51_177_600,
      // $19M + $20.9M + $14.52M + $10.648M + $5.8564M
      surplusValue: 70_924_400,
    },
  },
  {
    name: 'arbitration years are counted back from the last season of team control, and estimated team control says so',
    war: projected(3, 2.5, 2, 2, 2, 2),
    contract: { kind: 'team control', lastSeason: 2028, estimated: true },
    expected: {
      measure: 'surplus value',
      teamControl: { lastSeason: 2028, estimated: true },
      seasons: [
        // 2028 is arbitration year 3, so 2027 is year 2. 3 WAR × $10M = $30M; 60% of it is $18M.
        { season: 2027, war: 3, marketValue: 30_000_000, status: 'arbitration year 2',
          salary: arbitrationShare(60, 18_000_000), surplus: 12_000_000, presentValue: 12_000_000 },
        // 2.5 WAR × $10M = $25M; 80% of it is $20M.
        { season: 2028, war: 2.5, marketValue: 25_000_000, status: 'arbitration year 3',
          salary: arbitrationShare(80, 20_000_000), surplus: 5_000_000, presentValue: 5_000_000 },
      ],
      marketValue: 55_000_000,
      salary: 38_000_000,
      // $12M + $5M
      surplusValue: 17_000_000,
    },
  },
  {
    name: 'guaranteed seasons are paid their sourced average annual value, through the end of the contract',
    war: projected(3, 2.5, 1.5, 1, 1, 1),
    contract: guaranteed([2027, 20_000_000], [2028, 20_000_000], [2029, 20_000_000]),
    expected: {
      measure: 'surplus value',
      seasons: [
        // 3 WAR × $10M = $30M, against the $20M AAV.
        { season: 2027, war: 3, marketValue: 30_000_000, status: 'guaranteed', salary: sourced(20_000_000),
          surplus: 10_000_000, presentValue: 10_000_000 },
        { season: 2028, war: 2.5, marketValue: 25_000_000, status: 'guaranteed', salary: sourced(20_000_000),
          surplus: 5_000_000, presentValue: 5_000_000 },
        // The contract ends here, so the horizon does too.
        { season: 2029, war: 1.5, marketValue: 15_000_000, status: 'guaranteed', salary: sourced(20_000_000),
          surplus: -5_000_000, presentValue: -5_000_000 },
      ],
      marketValue: 70_000_000,
      salary: 60_000_000,
      // $10M + $5M − $5M
      surplusValue: 10_000_000,
    },
  },
  {
    name: 'a club option is exercised when market value exceeds the price minus the buyout, and its price is paid',
    war: projected(3, 2.5, 2, 1, 1, 1),
    contract: {
      ...guaranteed([2027, 15_000_000], [2028, 15_000_000]),
      options: [{ season: 2029, kind: 'club', price: 12_000_000, buyout: 2_000_000 }],
    },
    expected: {
      measure: 'surplus value',
      seasons: [
        { season: 2027, war: 3, marketValue: 30_000_000, status: 'guaranteed', salary: sourced(15_000_000),
          surplus: 15_000_000, presentValue: 15_000_000 },
        { season: 2028, war: 2.5, marketValue: 25_000_000, status: 'guaranteed', salary: sourced(15_000_000),
          surplus: 10_000_000, presentValue: 10_000_000 },
        // Market value of $20M exceeds $12M − $2M = $10M, so the club exercises it and pays $12M.
        { season: 2029, war: 2, marketValue: 20_000_000, status: 'option year', salary: sourced(12_000_000),
          option: { kind: 'club', price: 12_000_000, buyout: 2_000_000, exercised: true },
          surplus: 8_000_000, presentValue: 8_000_000 },
      ],
      marketValue: 75_000_000,
      salary: 42_000_000,
      // $15M + $10M + $8M
      surplusValue: 33_000_000,
    },
  },
  {
    name: 'a declined club option costs its buyout, and the horizon ends with it',
    war: projected(3, 0.8, 2, 2, 2, 2),
    contract: {
      ...guaranteed([2027, 15_000_000]),
      options: [
        { season: 2028, kind: 'club', price: 12_000_000, buyout: 2_000_000 },
        { season: 2029, kind: 'club', price: 13_000_000, buyout: 0 },
      ],
    },
    expected: {
      measure: 'surplus value',
      seasons: [
        { season: 2027, war: 3, marketValue: 30_000_000, status: 'guaranteed', salary: sourced(15_000_000),
          surplus: 15_000_000, presentValue: 15_000_000 },
        // Market value of $8M doesn't exceed $12M − $2M = $10M, so the club declines it. The
        // hitter doesn't play for it: the $2M buyout is the season's only cost and its surplus.
        { season: 2028, war: 0.8, marketValue: 8_000_000, status: 'option year', salary: sourced(2_000_000),
          option: { kind: 'club', price: 12_000_000, buyout: 2_000_000, exercised: false },
          surplus: -2_000_000, presentValue: -2_000_000 },
        // The 2029 option is never reached, though its market value would beat its price.
      ],
      // 2028 isn't played, so its market value isn't counted, and its $2M buyout counts as salary.
      marketValue: 30_000_000,
      salary: 17_000_000,
      // $15M − $2M
      surplusValue: 13_000_000,
    },
  },
  {
    name: 'a declined option with no buyout owes nothing',
    war: projected(3, 0.5, 1, 1, 1, 1),
    contract: {
      ...guaranteed([2027, 15_000_000]),
      options: [{ season: 2028, kind: 'club', price: 8_000_000, buyout: 0 }],
    },
    expected: {
      measure: 'surplus value',
      seasons: [
        { season: 2027, war: 3, marketValue: 30_000_000, status: 'guaranteed', salary: sourced(15_000_000),
          surplus: 15_000_000, presentValue: 15_000_000 },
        // Market value of $5M doesn't exceed $8M − $0, so the club declines it, and owes nothing.
        { season: 2028, war: 0.5, marketValue: 5_000_000, status: 'option year', salary: NOTHING_OWED,
          option: { kind: 'club', price: 8_000_000, buyout: 0, exercised: false },
          surplus: 0, presentValue: 0 },
      ],
      marketValue: 30_000_000,
      salary: 15_000_000,
      surplusValue: 15_000_000,
    },
  },
  {
    name: 'a club option is exercised when market value falls between the price minus the buyout and the price, since the buyout is owed either way',
    war: projected(3, 1.1, 1, 1, 1, 1),
    contract: {
      ...guaranteed([2027, 15_000_000]),
      options: [{ season: 2028, kind: 'club', price: 12_000_000, buyout: 2_000_000 }],
    },
    expected: {
      measure: 'surplus value',
      seasons: [
        { season: 2027, war: 3, marketValue: 30_000_000, status: 'guaranteed', salary: sourced(15_000_000),
          surplus: 15_000_000, presentValue: 15_000_000 },
        // Market value of $11M is below the $12M price but above $12M − $2M = $10M. Exercising
        // loses $1M; declining would lose the $2M buyout.
        { season: 2028, war: 1.1, marketValue: 11_000_000, status: 'option year', salary: sourced(12_000_000),
          option: { kind: 'club', price: 12_000_000, buyout: 2_000_000, exercised: true },
          surplus: -1_000_000, presentValue: -1_000_000 },
      ],
      marketValue: 41_000_000,
      salary: 27_000_000,
      // $15M − $1M
      surplusValue: 14_000_000,
    },
  },
  {
    name: 'a vesting option is treated as a club option',
    war: projected(2.5, 1.5, 1, 1, 1, 1),
    contract: {
      ...guaranteed([2027, 20_000_000]),
      options: [{ season: 2028, kind: 'vesting', price: 12_000_000, buyout: 1_000_000 }],
    },
    expected: {
      measure: 'surplus value',
      seasons: [
        { season: 2027, war: 2.5, marketValue: 25_000_000, status: 'guaranteed', salary: sourced(20_000_000),
          surplus: 5_000_000, presentValue: 5_000_000 },
        // Market value of $15M exceeds $12M − $1M = $11M, so it's exercised as a club option
        // would be. (As a player option it would be declined: $12M doesn't exceed $15M.)
        { season: 2028, war: 1.5, marketValue: 15_000_000, status: 'option year', salary: sourced(12_000_000),
          option: { kind: 'vesting', price: 12_000_000, buyout: 1_000_000, exercised: true },
          surplus: 3_000_000, presentValue: 3_000_000 },
      ],
      marketValue: 40_000_000,
      salary: 32_000_000,
      // $5M + $3M
      surplusValue: 8_000_000,
    },
  },
  {
    name: 'a player option is exercised when the option salary exceeds market value',
    war: projected(2.5, 1.2, 1, 1, 1, 1),
    contract: {
      ...guaranteed([2027, 20_000_000]),
      options: [{ season: 2028, kind: 'player', price: 18_000_000, buyout: 0 }],
    },
    expected: {
      measure: 'surplus value',
      seasons: [
        { season: 2027, war: 2.5, marketValue: 25_000_000, status: 'guaranteed', salary: sourced(20_000_000),
          surplus: 5_000_000, presentValue: 5_000_000 },
        // The $18M option salary exceeds the $12M market value, so the hitter takes it. (As a
        // club option it would be declined: $12M doesn't exceed $18M − $0.)
        { season: 2028, war: 1.2, marketValue: 12_000_000, status: 'option year', salary: sourced(18_000_000),
          option: { kind: 'player', price: 18_000_000, buyout: 0, exercised: true },
          surplus: -6_000_000, presentValue: -6_000_000 },
      ],
      marketValue: 37_000_000,
      salary: 38_000_000,
      // $5M − $6M
      surplusValue: -1_000_000,
    },
  },
  {
    name: 'a declined player option costs its buyout, and the horizon ends with it',
    war: projected(2.5, 2, 2, 2, 2, 2),
    contract: {
      ...guaranteed([2027, 20_000_000]),
      options: [
        { season: 2028, kind: 'player', price: 15_000_000, buyout: 1_000_000 },
        { season: 2029, kind: 'club', price: 5_000_000, buyout: 0 },
      ],
    },
    expected: {
      measure: 'surplus value',
      seasons: [
        { season: 2027, war: 2.5, marketValue: 25_000_000, status: 'guaranteed', salary: sourced(20_000_000),
          surplus: 5_000_000, presentValue: 5_000_000 },
        // The $15M option salary doesn't exceed the $20M market value, so the hitter declines
        // it and leaves. The $1M buyout is the season's only cost.
        { season: 2028, war: 2, marketValue: 20_000_000, status: 'option year', salary: sourced(1_000_000),
          option: { kind: 'player', price: 15_000_000, buyout: 1_000_000, exercised: false },
          surplus: -1_000_000, presentValue: -1_000_000 },
      ],
      marketValue: 25_000_000,
      salary: 21_000_000,
      // $5M − $1M
      surplusValue: 4_000_000,
    },
  },
  {
    name: 'an opt-out after a season is treated as a player option on the next: the hitter leaves when market value reaches the salary they give up',
    war: projected(2.5, 1.8, 1.8, 1.6, 1, 1),
    contract: {
      ...guaranteed([2027, 20_000_000], [2028, 20_000_000], [2029, 15_000_000], [2030, 15_000_000]),
      optOutsAfter: [2027, 2028],
    },
    expected: {
      measure: 'surplus value',
      seasons: [
        { season: 2027, war: 2.5, marketValue: 25_000_000, status: 'guaranteed', salary: sourced(20_000_000),
          surplus: 5_000_000, presentValue: 5_000_000 },
        // The $20M he'd give up exceeds his $18M market value, so he stays.
        { season: 2028, war: 1.8, marketValue: 18_000_000, status: 'guaranteed', salary: sourced(20_000_000),
          option: { kind: 'opt-out', salary: 20_000_000, optedOut: false },
          surplus: -2_000_000, presentValue: -2_000_000 },
        // The $15M he'd give up doesn't exceed his $18M market value, so he opts out. Nothing is
        // owed, and the horizon ends: 2030 isn't valued.
        { season: 2029, war: 1.8, marketValue: 18_000_000, status: 'guaranteed', salary: NOTHING_OWED,
          option: { kind: 'opt-out', salary: 15_000_000, optedOut: true },
          surplus: 0, presentValue: 0 },
      ],
      marketValue: 43_000_000,
      salary: 40_000_000,
      // $5M − $2M + $0
      surplusValue: 3_000_000,
    },
  },
  {
    name: 'a mutual option is always declined: its buyout counts, and the horizon ends with it',
    war: projected(2, 0.95, 1, 1, 1, 1),
    contract: {
      ...guaranteed([2027, 15_000_000]),
      options: [{ season: 2028, kind: 'mutual', price: 10_000_000, buyout: 1_000_000 }],
    },
    expected: {
      measure: 'surplus value',
      seasons: [
        { season: 2027, war: 2, marketValue: 20_000_000, status: 'guaranteed', salary: sourced(15_000_000),
          surplus: 5_000_000, presentValue: 5_000_000 },
        // Declined, though each side alone would take it: $9.5M of market value exceeds
        // $10M − $1M = $9M, as the club rule reads it, and the $10M price exceeds $9.5M, as the
        // player rule does. The $1M buyout is the season's only cost.
        { season: 2028, war: 0.95, marketValue: 9_500_000, status: 'option year', salary: sourced(1_000_000),
          option: { kind: 'mutual', price: 10_000_000, buyout: 1_000_000, exercised: false },
          surplus: -1_000_000, presentValue: -1_000_000 },
      ],
      // Mutual option declined: 2028 counts no market value, and its $1M buyout counts as salary.
      marketValue: 20_000_000,
      salary: 16_000_000,
      // $5M − $1M
      surplusValue: 4_000_000,
    },
  },
  {
    name: 'the horizon covers at most six seasons, though team control runs longer',
    war: projected(1, 1, 1, 1, 1, 1),
    contract: { kind: 'team control', lastSeason: 2034, estimated: false },
    expected: {
      measure: 'surplus value',
      teamControl: { lastSeason: 2034, estimated: false },
      seasons: [
        // 2032–34 are arbitration years 1–3, so 2027–31 are pre-arbitration. Each has a market
        // value of 1 WAR × $10M = $10M, against the $1M minimum.
        { season: 2027, war: 1, marketValue: 10_000_000, status: 'pre-arbitration', salary: minimum(1_000_000),
          surplus: 9_000_000, presentValue: 9_000_000 },
        { season: 2028, war: 1, marketValue: 10_000_000, status: 'pre-arbitration', salary: minimum(1_000_000),
          surplus: 9_000_000, presentValue: 9_000_000 },
        { season: 2029, war: 1, marketValue: 10_000_000, status: 'pre-arbitration', salary: minimum(1_000_000),
          surplus: 9_000_000, presentValue: 9_000_000 },
        { season: 2030, war: 1, marketValue: 10_000_000, status: 'pre-arbitration', salary: minimum(1_000_000),
          surplus: 9_000_000, presentValue: 9_000_000 },
        { season: 2031, war: 1, marketValue: 10_000_000, status: 'pre-arbitration', salary: minimum(1_000_000),
          surplus: 9_000_000, presentValue: 9_000_000 },
        // 40% of $10M is $4M. The sixth season, 2032, is the last one valued.
        { season: 2032, war: 1, marketValue: 10_000_000, status: 'arbitration year 1', salary: arbitrationShare(40, 4_000_000),
          surplus: 6_000_000, presentValue: 6_000_000 },
      ],
      marketValue: 60_000_000,
      salary: 9_000_000,
      // 5 × $9M + $6M
      surplusValue: 51_000_000,
    },
  },
  {
    name: "each season's surplus is discounted to 2027, and surplus value sums the discounted figures",
    war: projected(2, 2, 2, 2, 2, 2),
    contract: guaranteed([2027, 10_000_000], [2028, 10_000_000], [2029, 10_000_000]),
    assumptions: { discountRate: 10 },
    expected: {
      measure: 'surplus value',
      seasons: [
        // $20M − $10M = $10M a season, in that season's dollars. 2027's isn't discounted.
        { season: 2027, war: 2, marketValue: 20_000_000, status: 'guaranteed', salary: sourced(10_000_000),
          surplus: 10_000_000, presentValue: 10_000_000 },
        // $10M ÷ 1.1 = $9,090,909.09
        { season: 2028, war: 2, marketValue: 20_000_000, status: 'guaranteed', salary: sourced(10_000_000),
          surplus: 10_000_000, presentValue: 9_090_909.09 },
        // $10M ÷ 1.1² = $10M ÷ 1.21 = $8,264,462.81
        { season: 2029, war: 2, marketValue: 20_000_000, status: 'guaranteed', salary: sourced(10_000_000),
          surplus: 10_000_000, presentValue: 8_264_462.81 },
      ],
      // $20M + $20M ÷ 1.1 + $20M ÷ 1.21; $10M + $10M ÷ 1.1 + $10M ÷ 1.21
      marketValue: 54_710_743.8,
      salary: 27_355_371.9,
      // $10M + $9,090,909.0909… + $8,264,462.8099…
      surplusValue: 27_355_371.9,
    },
  },
  {
    name: 'with salary inflation and discounting at different rates, market value and salary totals in 2027 dollars still subtract to surplus value',
    war: projected(2, 2, 2, 2, 2, 2),
    contract: guaranteed([2027, 10_000_000], [2028, 10_000_000]),
    assumptions: { salaryInflation: 10, discountRate: 5 },
    expected: {
      measure: 'surplus value',
      seasons: [
        // 2027: $20M − $10M = $10M.
        { season: 2027, war: 2, marketValue: 20_000_000, status: 'guaranteed', salary: sourced(10_000_000),
          surplus: 10_000_000, presentValue: 10_000_000 },
        // 2028: $20M × 1.1 = $22M market value; $22M − $10M = $12M surplus, ÷ 1.05 = $11,428,571.43.
        { season: 2028, war: 2, marketValue: 22_000_000, status: 'guaranteed', salary: sourced(10_000_000),
          surplus: 12_000_000, presentValue: 11_428_571.43 },
      ],
      // $20M + $22M ÷ 1.05 = $40,952,380.95; $10M + $10M ÷ 1.05 = $19,523,809.52.
      marketValue: 40_952_380.95,
      salary: 19_523_809.52,
      // $10M + $11,428,571.43 = $21,428,571.43.
      surplusValue: 21_428_571.43,
    },
  },
  {
    name: 'a season of negative Projected WAR (approx.) has a market value of zero, not less, and a guaranteed salary is still owed in full',
    war: projected(1.5, -0.5, 0, 0, 0, 0),
    contract: guaranteed([2027, 5_000_000], [2028, 5_000_000]),
    expected: {
      measure: 'surplus value',
      seasons: [
        { season: 2027, war: 1.5, marketValue: 15_000_000, status: 'guaranteed', salary: sourced(5_000_000),
          surplus: 10_000_000, presentValue: 10_000_000 },
        // −0.5 WAR × $10M would be −$5M, but the club could play a replacement-level hitter
        // instead, so its market value is $0. The $5M is owed all the same.
        { season: 2028, war: -0.5, marketValue: 0, status: 'guaranteed', salary: sourced(5_000_000),
          surplus: -5_000_000, presentValue: -5_000_000 },
      ],
      marketValue: 15_000_000,
      salary: 10_000_000,
      // $10M − $5M
      surplusValue: 5_000_000,
    },
  },
  {
    name: "an arbitration salary is never less than that season's minimum salary, and then says the minimum is its rule",
    war: projected(-0.5, -0.3, 0, 0, 0, 0),
    contract: { kind: 'team control', lastSeason: 2028, estimated: false },
    assumptions: { salaryInflation: 10 },
    expected: {
      measure: 'surplus value',
      teamControl: { lastSeason: 2028, estimated: false },
      seasons: [
        // Market value is floored at $0, and 60% of $0 is below the $1M minimum, so it's $1M.
        { season: 2027, war: -0.5, marketValue: 0, status: 'arbitration year 2', salary: minimum(1_000_000),
          surplus: -1_000_000, presentValue: -1_000_000 },
        // 80% of $0 is below 2028's minimum, grown 10% to $1.1M.
        { season: 2028, war: -0.3, marketValue: 0, status: 'arbitration year 3', salary: minimum(1_100_000),
          surplus: -1_100_000, presentValue: -1_100_000 },
      ],
      marketValue: 0,
      salary: 2_100_000,
      // −$1M − $1.1M
      surplusValue: -2_100_000,
    },
  },
  {
    name: "a free agent's break-even salary is the flat yearly salary that makes discounted surplus value zero over the assumed contract length",
    war: projected(3, 2.5, 2, 1.5, 1, 1),
    contract: { kind: 'free agent' },
    assumptions: { discountRate: 10, freeAgentContractLength: 3 },
    expected: {
      measure: 'break-even salary',
      contractLength: 3,
      // The three seasons of the assumed contract: market values of 3, 2.5 and 2 WAR × $10M.
      seasons: [
        { season: 2027, war: 3, marketValue: 30_000_000 },
        { season: 2028, war: 2.5, marketValue: 25_000_000 },
        { season: 2029, war: 2, marketValue: 20_000_000 },
      ],
      // $30M + $25M ÷ 1.1 + $20M ÷ 1.21 = $69,256,198.35
      marketValue: 69_256_198.35,
      // The salary S where (30 − S) + (25 − S) ÷ 1.1 + (20 − S) ÷ 1.21 = 0, in millions.
      // Times 1.21: 36.3 + 27.5 + 20 = (1.21 + 1.1 + 1) × S, so S = 83.8 ÷ 3.31 = 25.3172205…
      breakEven: { dollars: 25_317_220.54 },
    },
  },
  {
    name: 'a break-even salary below the minimum salary says so, rather than giving a number to be misread as an offer',
    war: projected(0.06, 0.03, -0.2, -0.3, -0.4, -0.5),
    contract: { kind: 'free agent' },
    expected: {
      measure: 'break-even salary',
      contractLength: 3,
      // 0.06 and 0.03 WAR × $10M, and −0.2 WAR floored at $0.
      seasons: [
        { season: 2027, war: 0.06, marketValue: 600_000 },
        { season: 2028, war: 0.03, marketValue: 300_000 },
        { season: 2029, war: -0.2, marketValue: 0 },
      ],
      marketValue: 900_000,
      // Undiscounted, S is their average: $900,000 ÷ 3 = $300,000, below the $1M minimum.
      breakEven: 'below the minimum salary',
    },
  },
  {
    name: "a free agent's break-even salary covers at most six seasons, though the assumed contract runs longer",
    war: projected(2, 2, 1.5, 1.5, 1, 1),
    contract: { kind: 'free agent' },
    assumptions: { freeAgentContractLength: 8 },
    expected: {
      measure: 'break-even salary',
      contractLength: 6,
      seasons: [
        { season: 2027, war: 2, marketValue: 20_000_000 },
        { season: 2028, war: 2, marketValue: 20_000_000 },
        { season: 2029, war: 1.5, marketValue: 15_000_000 },
        { season: 2030, war: 1.5, marketValue: 15_000_000 },
        { season: 2031, war: 1, marketValue: 10_000_000 },
        { season: 2032, war: 1, marketValue: 10_000_000 },
      ],
      marketValue: 90_000_000,
      // Undiscounted, S is their average: $90M ÷ 6 = $15M.
      breakEven: { dollars: 15_000_000 },
    },
  },
]

test.for(CASES)('$name', ({ war, contract, assumptions, expected }) => {
  const actual = valuation(war, contract, { ...ASSUMPTIONS, ...assumptions })
  expect(toTheCent(actual)).toEqual(expected)
  if (actual.measure === 'surplus value') {
    expect(actual.marketValue - actual.salary).toBeCloseTo(actual.surplusValue, 6)
  }
})

test('the valuation depends on nothing from React, the router or the snapshot, directly or through what it imports', () => {
  const forbidden = dependencies('src/valuation.ts').filter((specifier) => /react|router|snapshot/.test(specifier))

  expect(forbidden).toEqual([])
})

/** Inputs the valuation can't value, and the error each one raises. */
const UNVALUABLE: Array<Omit<Case, 'expected'> & { error: string }> = [
  {
    name: 'a season in the horizon with no Projected WAR (approx.)',
    war: projected(2),
    contract: { kind: 'team control', lastSeason: 2028, estimated: false },
    error: 'No Projected WAR (approx.) for 2028, a season in the valuation horizon',
  },
  {
    name: 'team control that ended before 2027',
    war: projected(2, 2, 2, 2, 2, 2),
    contract: { kind: 'team control', lastSeason: 2026, estimated: true },
    error: 'Team control ends in 2026, before the valuation horizon starts in 2027',
  },
  {
    name: 'a guaranteed contract that ended before 2027',
    war: projected(2, 2, 2, 2, 2, 2),
    contract: guaranteed([2026, 10_000_000]),
    error: 'The guaranteed contract ends in 2026, before the valuation horizon starts in 2027',
  },
  {
    name: 'a guaranteed contract with a season it gives no salary or option for',
    war: projected(2, 2, 2, 2, 2, 2),
    contract: guaranteed([2027, 10_000_000], [2029, 10_000_000]),
    error: 'The guaranteed contract gives no salary or option for 2028',
  },
  {
    name: 'an opt-out before an option season, which the option rule doesn\'t cover',
    war: projected(2, 2, 2, 2, 2, 2),
    contract: {
      ...guaranteed([2027, 10_000_000]),
      options: [{ season: 2028, kind: 'club', price: 12_000_000, buyout: 1_000_000 }],
      optOutsAfter: [2027],
    },
    error: 'The opt-out after 2027 comes before an option season, which the option rule doesn\'t cover',
  },
  {
    name: 'a free-agent contract length under a season',
    war: projected(2, 2, 2, 2, 2, 2),
    contract: { kind: 'free agent' },
    assumptions: { freeAgentContractLength: 0 },
    error: 'The free-agent contract length is 0 years, but a contract covers at least one season',
  },
]

test.for(UNVALUABLE)('$name is an error, never valued as zero', ({ war, contract, assumptions, error }) => {
  expect(() => valuation(war, contract, { ...ASSUMPTIONS, ...assumptions })).toThrow(error)
})
