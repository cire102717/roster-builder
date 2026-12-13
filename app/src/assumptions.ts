/** The assumptions (ADR-0006): the inputs that depend on the next CBA, the free-agent contract
 * length and the club's payroll room. Their defaults are defined here and nowhere else, and the
 * board and the methodology page read them from here. */

import type { Citation, ClubProfile } from './club.ts'
import { dollars } from './format.ts'

/** The basis of a default that's neither the expired CBA's figure nor a cited estimate. */
export const JUDGMENT = 'judgment'

export interface Assumption {
  /** What it is, as the pages name it. */
  label: string
  /** Its default, in its unit. */
  value: number
  unit: 'dollars' | '% a year' | '% of market value' | 'years'
  /** Where the default comes from: a cited public report, or a judgment. */
  basis: Citation | typeof JUDGMENT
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

/** Each assumption with its default, for `club`, with `projectedSeason` the first season the
 * board values. */
export function defaultAssumptions(club: ClubProfile, projectedSeason: number) {
  return {
    minimumSalary: {
      label: 'Minimum salary',
      value: 780_000,
      unit: 'dollars',
      basis: CBA_2022_26,
      reason: "The expired CBA's figure for 2026, its last season. The next CBA will set the minimum from 2027.",
    },
    dollarsPerWar: {
      label: 'Dollars per Projected WAR (approx.)',
      value: 11_230_000,
      unit: 'dollars',
      basis: COST_OF_A_WIN_2026,
      reason:
        "What free agents were paid per projected win in the 2025–26 offseason, across 89 signings, in the study's " +
        'one-tier model. The board has one price for a win, so it takes the one-tier figure. The study measured it ' +
        "against FanGraphs' own wins above replacement, which Projected WAR (approx.) approximates but doesn't match.",
    },
    salaryInflation: {
      label: 'Salary inflation',
      value: 5,
      unit: '% a year',
      basis: COST_OF_A_WIN_2026,
      reason:
        'The rate the same study grows future contract years by, so the price of a win and its growth come from ' +
        'one method.',
    },
    arbitrationYear1: arbitrationYear(1, 40),
    arbitrationYear2: arbitrationYear(2, 60),
    arbitrationYear3: arbitrationYear(3, 80),
    discountRate: {
      label: 'Discount rate',
      value: 5,
      unit: '% a year',
      basis: JUDGMENT,
      reason:
        `The same as salary inflation, so a projected win is worth the same in every season, in ${projectedSeason} ` +
        'dollars. When the club wants its wins is left to the competitive window, not hidden in a rate.',
    },
    freeAgentYears: {
      label: 'Free-agent contract length',
      value: 3,
      unit: 'years',
      basis: JUDGMENT,
      reason:
        "Long enough to value a multi-year deal, short enough that the projection hasn't aged far from its first " +
        'season.',
    },
    payrollRoom: {
      label: `Payroll room for ${projectedSeason}`,
      value: club.payroll_room.dollars,
      unit: 'dollars',
      basis: club.payroll_room.source,
      reason: club.payroll_room.reason,
    },
  } satisfies Record<string, Assumption>
}

/** An assumption's value, as the pages write it. */
export function shownValue({ value, unit }: Assumption): string {
  switch (unit) {
    case 'dollars':
      return dollars(value)
    case 'years':
      return `${value} years`
    default:
      return `${value}${unit}`
  }
}

/** Arbitration year `year`'s salary as a share of market value: 40, 60 and 80% (the spec's
 * judgment). */
function arbitrationYear(year: 1 | 2 | 3, percent: number): Assumption {
  return {
    label: `Arbitration year ${year}`,
    value: percent,
    unit: '% of market value',
    basis: JUDGMENT,
    reason:
      'A common rule of thumb: arbitration pays a rising share of market value, 40%, 60% and 80% over the three ' +
      'years, as free agency nears.',
  }
}
