/**
 * The board's view as a link carries it: the name search, the filters, the sort and whose
 * lines are shown. A link reproduces exactly what its sender saw. The router keeps a link's
 * parameters as text (src/router.tsx); this reads the board's.
 */

import type { ComparisonSearch } from './comparison-link.ts'
import { isPosition, type Position } from './positions.ts'
import { asWritten, type LinkReading, type SharedSearch, wholeNumber } from './shared-link.ts'

/** Which way the board is sorted. */
export type Direction = 'ascending' | 'descending'

/** How a link writes each direction. */
export const ORDER = { ascending: 'asc', descending: 'desc' } as const satisfies Record<Direction, string>

export const DIRECTIONS = Object.keys(ORDER) as Direction[]

/** Which hitters the contract filter lists: the free agents, or the hitters under contract,
 * whether under team control, estimated or not, or on a guaranteed contract. */
export const CONTRACT_FILTERS = ['free-agent', 'under-contract'] as const

export type ContractFilter = (typeof CONTRACT_FILTERS)[number]

/** Whose lines the board shows: Marcel's projection, or the latest season's as it happened. */
export const VIEWS = ['projection', 'season'] as const

export type View = (typeof VIEWS)[number]

/** The board's view, as a link carries it. Each is left out when it's the default. */
export interface BoardSearch {
  /** The name search. */
  q?: string
  /** Only hitters at this position. */
  position?: Position
  /** Only hitters at least this old in the first projected season. */
  minAge?: number
  /** Only hitters at most this old in the first projected season. */
  maxAge?: number
  /** Only hitters with at least this many PA in the latest season. */
  minPa?: number
  /** Only hitters at one of the club's positional needs. */
  need?: true
  /** Only hitters whose 2027 salary, or a free agent's break-even salary, fits within payroll room. */
  fits?: true
  /** Every hitter, rather than only the pool's: the club's targets. */
  all?: true
  /** Only the free agents, or only the hitters under contract. */
  contract?: ContractFilter
  /** Only free agents and targets with a cited current-offseason trade report. */
  market?: true
  /** Only the hitters pinned to the shortlist. */
  shortlistOnly?: true
  /** The column the board is sorted by, when it isn't the first projected season's Projected
   * WAR (approx.). */
  sort?: string
  /** Which way it's sorted, when it isn't the column's own first way. */
  order?: (typeof ORDER)[Direction]
  /** Whose lines the board shows, when it isn't the projection's. */
  view?: View
}

/** Everything the board's link carries: its own view; the shortlist and the assumptions every
 * route shares; and the comparison's choice from the shortlist, which the board keeps for the
 * way back to the comparison. */
export type BoardLink = BoardSearch & SharedSearch & ComparisonSearch

/** The parameters that narrow the board, which Clear filters resets. The shortlist itself isn't
 * one: clearing turns Shortlist only off and leaves the pins. */
export const FILTERS = [
  'q',
  'position',
  'minAge',
  'maxAge',
  'minPa',
  'need',
  'fits',
  'all',
  'contract',
  'market',
  'shortlistOnly',
] as const satisfies ReadonlyArray<keyof BoardSearch>

/** A link's value the board can't use. */
const INVALID = Symbol('invalid')

/** How the board reads each of its parameters from a link, given the ids of the columns it
 * can be sorted by. */
const PARAMS: {
  [K in keyof BoardSearch]-?: (value: unknown, sorts: ReadonlySet<string>) => BoardSearch[K] | typeof INVALID
} = {
  q: (value) => (typeof value === 'string' ? value : INVALID),
  position: (value) => (isPosition(value) ? value : INVALID),
  minAge: (value) => wholeNumber(value) ?? INVALID,
  maxAge: (value) => wholeNumber(value) ?? INVALID,
  minPa: (value) => wholeNumber(value) ?? INVALID,
  need: (value) => on(value) ?? INVALID,
  fits: (value) => on(value) ?? INVALID,
  all: (value) => on(value) ?? INVALID,
  contract: (value) => CONTRACT_FILTERS.find((filter) => filter === value) ?? INVALID,
  market: (value) => on(value) ?? INVALID,
  shortlistOnly: (value) => on(value) ?? INVALID,
  sort: (value, sorts) => (typeof value === 'string' && sorts.has(value) ? value : INVALID),
  order: (value) => DIRECTIONS.map((way) => ORDER[way]).find((order) => order === value) ?? INVALID,
  view: (value) => VIEWS.find((view) => view === value) ?? INVALID,
}

/**
 * The view `link`, a link's parameters, describes, given the ids of the columns the board can
 * be sorted by. Also each value the board can't use, as it was written, "position=XX", which
 * is left at its default. An empty value means the default too. Parameters that aren't the
 * board's are left alone.
 */
export function readLink(link: Record<string, unknown>, sorts: ReadonlySet<string>): LinkReading<BoardSearch> {
  const search: Record<string, unknown> = {}
  const ignored: string[] = []
  for (const [key, value] of Object.entries(link)) {
    if (!Object.hasOwn(PARAMS, key) || value === '') continue
    const read = PARAMS[key as keyof BoardSearch](value, sorts)
    if (read === INVALID) ignored.push(asWritten(key, value))
    else search[key] = read
  }
  return { search, ignored }
}

/** Whether `value` turns a filter on: true, which a link writes as "true". A filter that's
 * off is left out of the link. */
function on(value: unknown): true | undefined {
  return value === true || value === 'true' ? true : undefined
}
