/** The assumptions (ADR-0006): the inputs that depend on the next CBA, the free-agent contract
 * length and the club's payroll room. Their defaults, the values each accepts and how a link names
 * each are defined here and nowhere else, and the board, the comparison and the methodology page
 * read them from here. */

import type { Citation, ClubProfile } from './club.ts'
import { dollars, LIST, years } from './format.ts'
import type { ValuationAssumptions } from './valuation.ts'

/** Where a default comes from: a figure a public report gives, or a judgment. A judgment can
 * rest on reports, read in a way they don't state, or on none. */
export type Basis = { kind: 'cited'; source: Citation } | { kind: 'judgment'; sources: Citation[] }

/** What an assumption's value counts. Dollars from a million up are counted in millions, as the
 * pages write them. */
type Unit = 'dollars' | 'millions of dollars' | 'percent a year' | 'percent of market value' | 'years'

/** How a link names each assumption. Each is left out while it's at its default. */
export interface AssumptionsSearch {
  minSalary?: number
  perWar?: number
  inflation?: number
  arb1?: number
  arb2?: number
  arb3?: number
  discount?: number
  contractYears?: number
  payroll?: number
}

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
  /** How a link names it. */
  param: keyof AssumptionsSearch
  /** The values it accepts, in its unit: wide enough for any scenario, narrow enough to catch a
   * slip such as an extra zero. */
  accepts: { min: number; max: number }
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

// FanGraphs' study of what standard three-year arbitration hitters were paid per win above the
// minimum salary from 2013 to 2021 ($1.36M, $2.13M and $3.59M in years 1–3).
const ARBITRATION_COMPENSATION_2022: Citation = {
  title: 'An Arbitration Compensation Update',
  publisher: 'FanGraphs',
  url: 'https://blogs.fangraphs.com/an-arbitration-compensation-update/',
  published: '2022-02-04',
}

// Salary inflation, in percent a year, which the discount rate matches.
const SALARY_INFLATION = 5

// Each arbitration year's salary, in percent of market value.
const ARBITRATION_SHARES = { 1: 12, 2: 19, 3: 32 } as const

// The assumptions the valuation reads (ADR-0006), at their defaults: every one but payroll room,
// so they're the same for every club.
const VALUATION_ASSUMPTIONS = {
  minimumSalary: {
    label: 'Minimum salary',
    value: 780_000,
    unit: 'dollars',
    basis: { kind: 'cited', source: CBA_2022_26 },
    reason: "The expired CBA's figure for 2026, its last season. The next CBA will set the minimum from 2027.",
    param: 'minSalary',
    accepts: { min: 100_000, max: 5_000_000 },
  },
  dollarsPerWar: {
    label: 'Dollars per Projected WAR (approx.)',
    value: 11.23,
    unit: 'millions of dollars',
    basis: { kind: 'cited', source: COST_OF_A_WIN_2026 },
    reason:
      "What free agents were paid per projected win in the 2025–26 offseason, across 89 signings, in the study's " +
      'one-tier model. The board has one price for a win, so it takes the one-tier figure. The study measured it ' +
      "against FanGraphs' own wins above replacement, which Projected WAR (approx.) approximates but doesn't match.",
    param: 'perWar',
    accepts: { min: 1, max: 50 },
  },
  salaryInflation: {
    label: 'Salary inflation',
    value: SALARY_INFLATION,
    unit: 'percent a year',
    basis: { kind: 'cited', source: COST_OF_A_WIN_2026 },
    reason:
      'The rate the same study grows future contract years by, so the price of a win and its growth come from ' +
      'one method.',
    param: 'inflation',
    accepts: { min: 0, max: 20 },
  },
  arbitrationYear1: arbitrationYear(1),
  arbitrationYear2: arbitrationYear(2),
  arbitrationYear3: arbitrationYear(3),
  discountRate: {
    label: 'Discount rate',
    value: SALARY_INFLATION,
    unit: 'percent a year',
    basis: { kind: 'judgment', sources: [] },
    reason:
      'The same as salary inflation, so once discounted a projected win is worth the same in every season. When ' +
      'the club wants its wins is left to the competitive window, not hidden in a rate.',
    param: 'discount',
    accepts: { min: 0, max: 20 },
  },
  freeAgentContractLength: {
    label: 'Free-agent contract length',
    value: 3,
    unit: 'years',
    basis: { kind: 'judgment', sources: [] },
    reason:
      "Long enough to value a multi-year contract, short enough that the projection hasn't aged far from its " +
      'first season.',
    param: 'contractYears',
    // The valuation covers at most six seasons.
    accepts: { min: 1, max: 6 },
  },
} satisfies Record<string, Assumption>

/** Each assumption with its default, for `club`. */
export function defaultAssumptions(club: ClubProfile) {
  return {
    ...VALUATION_ASSUMPTIONS,
    payrollRoom: {
      label: `Payroll room for ${club.payroll_room.season}`,
      value: club.payroll_room.dollars / MILLION,
      unit: 'millions of dollars',
      // The club profile says how the figure is read from its reports, which they don't.
      basis: { kind: 'judgment', sources: club.payroll_room.sources },
      reason: club.payroll_room.reason,
      param: 'payroll',
      accepts: { min: 0, max: 500 },
    },
  } satisfies Record<string, Assumption>
}

/** The assumptions, each by its name. */
type Assumptions = ReturnType<typeof defaultAssumptions>

/** What's in use for an assumption: the value a link sets, or its default when it doesn't. */
interface InUse {
  /** The value in use, in its unit. */
  inUse: number
  /** Whether that's other than the default. */
  changed: boolean
}

/** An assumption with the value in use. */
export type AssumptionInUse = Assumption & InUse

/** The assumptions in use, with what the board reads from them. */
export interface AssumptionsInUse {
  /** Each assumption, with the value in use. */
  assumptions: { [Key in keyof Assumptions]: Assumptions[Key] & InUse }
  /** Those whose value in use is other than the default, in the order the panel lists them. */
  changed: AssumptionInUse[]
  /** What the valuation reads. */
  valuation: ValuationAssumptions
  /** Payroll room in use, in dollars, which the payroll-fit filter reads. */
  payrollRoomDollars: number
}

/** The assumptions `search`, a link's, sets for `club`: each it names, and the default for the rest. */
export function assumptionsInUse(club: ClubProfile, search: AssumptionsSearch): AssumptionsInUse {
  const defaults = defaultAssumptions(club)
  const assumptions = Object.fromEntries(
    Object.entries(defaults).map(([key, assumption]) => {
      const inUse = search[assumption.param] ?? assumption.value
      return [key, { ...assumption, inUse, changed: inUse !== assumption.value }]
    }),
  ) as AssumptionsInUse['assumptions']
  const { payrollRoom, ...rest } = assumptions
  return {
    assumptions,
    changed: Object.values(assumptions).filter(({ changed }) => changed),
    valuation: valuationInputs(rest, ({ inUse }) => inUse),
    payrollRoomDollars: asTheValuationReads(payrollRoom, payrollRoom.inUse),
  }
}

/** `search` without the assumptions it sets to their defaults for `club`, as a link leaves them out. */
export function withoutDefaultAssumptions<Search extends AssumptionsSearch>(search: Search, club: ClubProfile): Search {
  const without = { ...search }
  for (const { param, value } of Object.values(defaultAssumptions(club))) {
    if (without[param] === value) without[param] = undefined
  }
  return without
}

/** The assumptions `search` sets for `club` other than at their defaults, for a link to another
 * page to carry, so both pages show the same scenario. */
export function carriedAssumptions(search: AssumptionsSearch, club: ClubProfile): AssumptionsSearch {
  return withoutDefaultAssumptions(Object.fromEntries(PARAMS.map((param) => [param, search[param]])), club)
}

/** The assumptions `inUse` has other than at their defaults, for a link to carry. */
export function assumptionsSearchOf({ changed }: AssumptionsInUse): AssumptionsSearch {
  return Object.fromEntries(changed.map(({ param, inUse }) => [param, inUse]))
}

/** Each assumption's link parameter, in the order the panel lists them. */
const PARAMS = [
  ...Object.values(VALUATION_ASSUMPTIONS).map(({ param }) => param),
  'payroll',
] as const satisfies ReadonlyArray<keyof AssumptionsSearch>

/** Every assumption at its default, as a link leaves them all out. */
export const AT_DEFAULTS: AssumptionsSearch = Object.fromEntries(PARAMS.map((param) => [param, undefined]))

/** `value` as `assumption` accepts it, if it does: a number in its range, and a whole one if its
 * unit counts only those. A link and a box give it as text, "12.5"; a route's own changes pass it
 * as a number. */
export function acceptedValue({ accepts, unit }: Assumption, value: unknown): number | undefined {
  const number = typeof value === 'string' && /^\d+(\.\d+)?$/.test(value) ? Number(value) : value
  if (typeof number !== 'number' || !Number.isFinite(number)) return undefined
  if (number < accepts.min || number > accepts.max) return undefined
  return UNITS[unit].whole && !Number.isInteger(number) ? undefined : number
}

/** What `assumption` accepts, in its unit: "a number from 1 to 50". */
export function acceptedRange({ accepts, unit }: Assumption): string {
  const range = `from ${COUNT.format(accepts.min)} to ${COUNT.format(accepts.max)}`
  return `${UNITS[unit].whole ? 'a whole number' : 'a number'} ${range}`
}

/** What `assumption` accepts, as a box says it when what's typed in it isn't that: "Enter a
 * number from 1 to 50." */
export function acceptsText(assumption: Assumption): string {
  return `Enter ${acceptedRange(assumption)}.`
}

// How a box's range writes a number: with commas, 100,000.
const COUNT = new Intl.NumberFormat('en-US')

// A million dollars, which an assumption in millions of dollars counts.
const MILLION = 1_000_000

/** What each unit means for an assumption counted in it. */
const UNITS: Record<
  Unit,
  {
    /** How the pages write a value. */
    shown: (value: number) => string
    /** How the pages write the values from `min` to `max`. */
    range: (min: number, max: number) => string
    /** A value as the valuation reads it: in dollars, percents and years. */
    read: (value: number) => number
    /** How far a box steps with the arrow keys. */
    step: number
    /** Whether it counts only whole numbers. */
    whole: boolean
  }
> = {
  dollars: {
    shown: dollars,
    range: (min, max) => `${dollars(min)}–${dollars(max)}`,
    read: (value) => value,
    step: 10_000,
    whole: false,
  },
  'millions of dollars': {
    shown: (value) => dollars(value * MILLION),
    range: (min, max) => `${dollars(min * MILLION)}–${dollars(max * MILLION)}`,
    // In whole dollars, so 11.23 is $11,230,000 exactly.
    read: (value) => Math.round(value * MILLION),
    step: 0.5,
    whole: false,
  },
  'percent a year': {
    shown: (value) => `${value}% a year`,
    range: (min, max) => `${min}–${max}% a year`,
    read: (value) => value,
    step: 1,
    whole: false,
  },
  'percent of market value': {
    shown: (value) => `${value}% of market value`,
    range: (min, max) => `${min}–${max}% of market value`,
    read: (value) => value,
    step: 1,
    whole: false,
  },
  years: {
    shown: years,
    range: (min, max) => `${min}–${max} whole years`,
    read: (value) => value,
    step: 1,
    whole: true,
  },
}

/** What the valuation reads from `assumptions`, each with its value as `valueOf` gives it in its
 * unit: in dollars, percents and years. */
function valuationInputs<Read extends Assumption>(
  assumptions: Record<keyof typeof VALUATION_ASSUMPTIONS, Read>,
  valueOf: (assumption: Read) => number,
): ValuationAssumptions {
  return Object.fromEntries(
    Object.entries(assumptions).map(([key, assumption]) => [
      key,
      asTheValuationReads(assumption, valueOf(assumption)),
    ]),
  ) as ValuationAssumptions
}

/** `value`, in `assumption`'s unit, as the valuation reads it: in dollars, percents and years. */
function asTheValuationReads({ unit }: Assumption, value: number): number {
  return UNITS[unit].read(value)
}

/** The assumptions the valuation reads, at their defaults: in dollars, percents and years. */
export const DEFAULT_VALUATION: ValuationAssumptions = valuationInputs(VALUATION_ASSUMPTIONS, ({ value }) => value)

/** `value`, in `assumption`'s unit, as the pages write it. */
function shownAs({ unit }: Assumption, value: number): string {
  return UNITS[unit].shown(value)
}

/** An assumption's default, as the pages write it. */
export function shownValue(assumption: Assumption): string {
  return shownAs(assumption, assumption.value)
}

/** The value in use for an assumption, as the pages write it. */
export function shownInUse(assumption: AssumptionInUse): string {
  return shownAs(assumption, assumption.inUse)
}

/** The values `assumption` accepts, as the pages write them: "$1.0M–$50.0M", "0–20% a year",
 * "1–6 whole years". */
export function shownRange({ unit, accepts }: Assumption): string {
  return UNITS[unit].range(accepts.min, accepts.max)
}

/** How far `assumption`'s box steps with the arrow keys. */
export function stepOf({ unit }: Assumption): number {
  return UNITS[unit].step
}

/** Arbitration year `year`'s salary, as a share of market value. */
function arbitrationYear(year: 1 | 2 | 3): Assumption {
  return {
    param: `arb${year}`,
    accepts: { min: 0, max: 100 },
    label: `Arbitration year ${year}`,
    value: ARBITRATION_SHARES[year],
    unit: 'percent of market value',
    basis: { kind: 'judgment', sources: [ARBITRATION_COMPENSATION_2022, COST_OF_A_WIN_2026] },
    reason:
      "FanGraphs' 2013–21 study found standard three-year arbitration hitters earned $1.36M, $2.13M and $3.59M per " +
      `win above the minimum salary in years 1–3: ${LIST.format(Object.values(ARBITRATION_SHARES).map((share) => `${share}%`))} ` +
      'of the $11.23M cost of a win.',
  }
}
