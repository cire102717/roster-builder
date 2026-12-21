/** The assumptions (ADR-0006): the inputs that depend on the next CBA, the free-agent contract
 * length and the club's payroll room. Their defaults are defined here and nowhere else, and the
 * board and the methodology page read them from here. */

import type { Citation, ClubProfile } from './club.ts'
import { dollars, LIST, years } from './format.ts'
import type { ValuationAssumptions } from './valuation.ts'

/** Where a default comes from: a figure a public report gives, or a judgment. A judgment can
 * rest on a report, read in a way the report doesn't state. */
export type Basis = { kind: 'cited'; source: Citation } | { kind: 'judgment'; source?: Citation }

/** What an assumption's value counts. */
export type Unit = 'dollars' | 'percent a year' | 'percent of market value' | 'years'

/** One of the assumptions, at its default. */
export interface Assumption {
  /** What it is, as the pages name it. */
  label: string
  /** Its default, in its unit. */
  value: number
  unit: Unit
  basis: Basis
  /** Why it's the default. */
  reason: string
}

// MLB.com's summary of the 2022–26 CBA, which gives the minimum salary for each of its seasons.
const CBA_2022_26: Citation = {
  title: 'MLB, MLBPA agree to new CBA; season to start April 7',
  publisher: 'MLB.com',
  url: 'https://www.mlb.com/news/mlb-mlbpa-agree-to-cba',
  published: '2022-03-11',
}

// FanGraphs' study of what the 2025–26 free agents were paid for each projected win.
const COST_OF_A_WIN_2026: Citation = {
  title: 'What Are Teams Paying For A Win In Free Agency? 2026 Edition',
  publisher: 'FanGraphs',
  url: 'https://blogs.fangraphs.com/what-are-teams-paying-for-a-win-in-free-agency-2026-edition/',
  published: '2026-02-24',
}

// Salary inflation, in percent a year, which the discount rate matches.
const SALARY_INFLATION = 5

// Each arbitration year's salary, in percent of market value.
const ARBITRATION_SHARES = { 1: 40, 2: 60, 3: 80 } as const

// The assumptions the valuation reads (ADR-0006), at their defaults: every one but payroll room,
// so they're the same for every club.
const VALUATION_ASSUMPTIONS = {
  minimumSalary: {
    label: 'Minimum salary',
    value: 780_000,
    unit: 'dollars',
    basis: { kind: 'cited', source: CBA_2022_26 },
    reason: "The expired CBA's figure for 2026, its last season. The next CBA will set the minimum from 2027.",
  },
  dollarsPerWar: {
    label: 'Dollars per Projected WAR (approx.)',
    value: 11_230_000,
    unit: 'dollars',
    basis: { kind: 'cited', source: COST_OF_A_WIN_2026 },
    reason:
      "What free agents were paid per projected win in the 2025–26 offseason, across 89 signings, in the study's " +
      'one-tier model. The board has one price for a win, so it takes the one-tier figure. The study measured it ' +
      "against FanGraphs' own wins above replacement, which Projected WAR (approx.) approximates but doesn't match.",
  },
  salaryInflation: {
    label: 'Salary inflation',
    value: SALARY_INFLATION,
    unit: 'percent a year',
    basis: { kind: 'cited', source: COST_OF_A_WIN_2026 },
    reason:
      'The rate the same study grows future contract years by, so the price of a win and its growth come from ' +
      'one method.',
  },
  arbitrationYear1: arbitrationYear(1),
  arbitrationYear2: arbitrationYear(2),
  arbitrationYear3: arbitrationYear(3),
  discountRate: {
    label: 'Discount rate',
    value: SALARY_INFLATION,
    unit: 'percent a year',
    basis: { kind: 'judgment' },
    reason:
      'The same as salary inflation, so once discounted a projected win is worth the same in every season. When ' +
      'the club wants its wins is left to the competitive window, not hidden in a rate.',
  },
  freeAgentContractLength: {
    label: 'Free-agent contract length',
    value: 3,
    unit: 'years',
    basis: { kind: 'judgment' },
    reason:
      "Long enough to value a multi-year contract, short enough that the projection hasn't aged far from its " +
      'first season.',
  },
} satisfies Record<string, Assumption>

/** Each assumption with its default, for `club`. */
export function defaultAssumptions(club: ClubProfile) {
  return {
    ...VALUATION_ASSUMPTIONS,
    payrollRoom: {
      label: `Payroll room for ${club.payroll_room.season}`,
      value: club.payroll_room.dollars,
      unit: 'dollars',
      // The club profile says how the figure is read from its report, which the report doesn't.
      basis: { kind: 'judgment', source: club.payroll_room.source },
      reason: club.payroll_room.reason,
    },
  } satisfies Record<string, Assumption>
}

/** The assumptions the valuation reads, at their defaults, as numbers in their units. */
export const DEFAULT_VALUATION: ValuationAssumptions = {
  minimumSalary: VALUATION_ASSUMPTIONS.minimumSalary.value,
  dollarsPerWar: VALUATION_ASSUMPTIONS.dollarsPerWar.value,
  salaryInflation: VALUATION_ASSUMPTIONS.salaryInflation.value,
  arbitrationYear1: VALUATION_ASSUMPTIONS.arbitrationYear1.value,
  arbitrationYear2: VALUATION_ASSUMPTIONS.arbitrationYear2.value,
  arbitrationYear3: VALUATION_ASSUMPTIONS.arbitrationYear3.value,
  discountRate: VALUATION_ASSUMPTIONS.discountRate.value,
  freeAgentContractLength: VALUATION_ASSUMPTIONS.freeAgentContractLength.value,
}

// How the pages write a value in each unit.
const SHOWN: Record<Unit, (value: number) => string> = {
  dollars,
  'percent a year': (value) => `${value}% a year`,
  'percent of market value': (value) => `${value}% of market value`,
  years,
}

/** An assumption's value, as the pages write it. */
export function shownValue({ value, unit }: Assumption): string {
  return SHOWN[unit](value)
}

/** Arbitration year `year`'s salary, as a share of market value. */
function arbitrationYear(year: 1 | 2 | 3): Assumption {
  return {
    label: `Arbitration year ${year}`,
    value: ARBITRATION_SHARES[year],
    unit: 'percent of market value',
    basis: { kind: 'judgment' },
    reason:
      'A common rule of thumb: arbitration pays a rising share of market value, ' +
      `${LIST.format(Object.values(ARBITRATION_SHARES).map((share) => `${share}%`))} over the three years, as free ` +
      'agency nears.',
  }
}
