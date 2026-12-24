/** The hitters the board lists, given the snapshot, the club's pool and the board's view as a
 * link carries it, and the columns it can be sorted by. What each column's cells show is the
 * board's own. */

import { type AssumptionsInUse, DEFAULT_VALUATION } from './assumptions.ts'
import {
  type BoardLink,
  type BoardSearch,
  type ContractFilter,
  DIRECTIONS,
  type Direction,
  ORDER,
  STATUS_SEARCH,
  STATUSES,
  type Status,
  type View,
} from './board-link.ts'
import type { Pool } from './club.ts'
import { fitsPayrollRoom, valuationOf } from './hitter-valuation.ts'
import { paIn, projectedLine, seasonLine } from './lines.ts'
import { years } from './format.ts'
import { firstProjectedSeason } from './marcel.ts'
import { matchesName } from './name-search.ts'
import {
  BOARD_PERCENTILE_METRICS,
  type BoardPercentileKey,
  type MetricPercentile,
  valuePercentileOf,
} from './percentiles.ts'
import { POSITIONS, type Position, SCOREBOOK } from './positions.ts'
import type { HitterSeason } from './snapshot/rows.ts'
import type { Hitter, ProjectedSeason, Snapshot } from './snapshot/snapshot.gen.ts'
import { type BoardTeam, boardTeam } from './teams.ts'
import type { Valuation, ValuationAssumptions } from './valuation.ts'

/** One column of the board: its header, and how it orders hitters. */
export interface Column {
  /** Unique across both seasons' columns, as a link writes it: PA is a column in each. */
  id: string
  label: string
  /** What it is, wherever it's read: "PA in the 2027 projection". */
  name: string
  /** Orders two hitters lowest, or earliest, first. */
  compare: (a: Hitter, b: Hitter) => number
  /** Which way a first click sorts it: numbers most first, names A to Z. */
  first: Direction
  /** How each way reads: "highest first". */
  reads: Record<Direction, string>
  /** Whether a hitter has the column's measure, for a column that some hitters don't: they're
   * listed after the rest, whichever way it's sorted. */
  measured?: (hitter: Hitter) => boolean
}

/** A column of numbers, most first on the first click. */
export interface NumberColumn extends Column {
  /** What kind of number it is, which sets how a cell shows it: Projected WAR (approx.), a
   * projection's reliability, a wOBA, or a whole number such as an age or a count. */
  kind: 'war' | 'reliability' | 'woba' | 'whole'
  /** The hitter's number, if they have one. */
  value: (hitter: Hitter) => number | undefined
}

/** A column of the valuation's measures, surplus value or break-even salary, most first on the
 * first click. A hitter without the column's measure is listed after the rest, either way: one
 * with no contract, or with the other measure. */
export interface ValueColumn extends Column {
  kind: Valuation['measure']
  measured: (hitter: Hitter) => boolean
  /** The hitter's valuation, if they have a contract. */
  valuation: (hitter: Hitter) => Valuation | undefined
}

/** A column of a projection's percentile among regulars, highest first on the first click. A
 * hitter without a ranked percentile (no projection, a DH for Fielding, or no peers) is listed
 * after the rest, either way. */
export interface PercentileColumn extends Column {
  kind: 'percentile'
  metric: BoardPercentileKey
  measured: (hitter: Hitter) => boolean
  /** The hitter's percentile result from the same ranking the player card uses, or undefined when
   * they have no projection for the first projected season. */
  percentile: (hitter: Hitter) => MetricPercentile | undefined
}

/** What the board values hitters at: the assumptions the valuation reads, and payroll room, in
 * dollars, which the payroll-fit filter reads. */
export type BoardAssumptions = Pick<AssumptionsInUse, 'valuation' | 'payrollRoomDollars'>

// The counts a projection and a season line both have. A season line also has G.
const STATS = [
  ['PA', 'pa'],
  ['AB', 'ab'],
  ['R', 'r'],
  ['H', 'h'],
  ['2B', 'doubles'],
  ['3B', 'triples'],
  ['HR', 'hr'],
  ['RBI', 'rbi'],
  ['SB', 'sb'],
  ['CS', 'cs'],
  ['BB', 'bb'],
  ['SO', 'so'],
] as const satisfies ReadonlyArray<readonly [string, keyof ProjectedSeason & keyof HitterSeason]>

/** Hitters by name, as it's written: first name first. */
const NAME: Column = {
  id: 'name',
  label: 'Hitter',
  name: 'name',
  compare: (a, b) => a.name.localeCompare(b.name, 'en'),
  first: 'ascending',
  reads: { ascending: 'A to Z', descending: 'Z to A' },
}

/** Hitters by position, in scorebook order. */
const POSITION: Column = {
  id: 'position',
  label: 'Position',
  name: 'position',
  compare: (a, b) => SCOREBOOK[a.position] - SCOREBOOK[b.position],
  first: 'ascending',
  reads: { ascending: 'C to DH', descending: 'DH to C' },
}

/** Hitters by their team as the board shows it, A to Z, then the free agents, then the hitters
 * with no contract whom Savant lists under no team. */
const TEAM: Column = {
  id: 'team',
  label: 'Team',
  name: 'team',
  compare: (a, b) => {
    const [first, second] = [boardTeam(a), boardTeam(b)]
    if (first.kind === 'team' && second.kind === 'team') return first.abbreviation.localeCompare(second.abbreviation, 'en')
    return TEAM_ORDER[first.kind] - TEAM_ORDER[second.kind]
  },
  first: 'ascending',
  reads: { ascending: 'A to Z', descending: 'Z to A' },
}

/** Where each kind of team sorts, A to Z: teams, then free agents, then the unknown. */
const TEAM_ORDER: Record<BoardTeam['kind'], number> = { team: 0, 'free agent': 1, unknown: 2 }

/** The board's columns for a snapshot of `latestSeason`: each hitter's name and position;
 * their team, which both views show after their position; Projected WAR (approx.) for the
 * season after, which both views show and the board is ranked by until another column is
 * chosen; the value columns, which both views show after it, valued at `assumptions`, the
 * defaults unless they're given; the four percentile columns under their group header, which both
 * views show after the value columns; each view's remaining stat columns; and every column it can
 * be sorted by. */
export function boardColumns(
  latestSeason: number,
  assumptions: ValuationAssumptions = DEFAULT_VALUATION,
  snapshot?: Snapshot,
) {
  const projectedSeason = firstProjectedSeason(latestSeason)
  const war = warColumn(projectedSeason)
  const [surplusValue, breakEvenSalary] = valueColumns(assumptions)
  const beforePercentiles: Array<NumberColumn | ValueColumn> = [war, surplusValue, breakEvenSalary]
  const percentileGroup = percentileColumns(projectedSeason, snapshot)
  const projectionAfterPercentiles = projectionColumns(projectedSeason)
  const seasonAfterPercentiles = seasonColumns(latestSeason)
  const projectionView = [...beforePercentiles, ...percentileGroup, ...projectionAfterPercentiles]
  const seasonView = [...beforePercentiles, ...percentileGroup, ...seasonAfterPercentiles]
  const sortable = [
    NAME,
    POSITION,
    TEAM,
    ...beforePercentiles,
    ...percentileGroup,
    ...projectionAfterPercentiles,
    ...seasonAfterPercentiles,
  ]
  return {
    name: NAME,
    position: POSITION,
    team: TEAM,
    war,
    beforePercentiles,
    percentileGroup,
    projectionAfterPercentiles,
    seasonAfterPercentiles,
    projectionView,
    seasonView,
    /** Each hitter's valuation, if they have a contract. */
    valuation: surplusValue.valuation,
    // Switching seasons keeps the order, so the board can be sorted by a column the other
    // season shows.
    sortable,
    /** The column a link's sort names, or Projected WAR (approx.) when it names none. */
    sortColumn: (id: string | undefined) => sortable.find((column) => column.id === id) ?? war,
  }
}

/** The ids of the columns the board can be sorted by, which don't depend on the season. */
export const SORTS: ReadonlySet<string> = new Set(boardColumns(0).sortable.map(({ id }) => id))

/** The hitters to list for `search`, in order; how many hitters each Position and Status choice
 * would list; and the column they're sorted by, and which way. Unless `search` says otherwise, the hitters are the
 * club's targets, in its `clubPool`, and they're sorted by Projected WAR (approx.), a column's own
 * first way. The Shortlist tab lists the pinned hitters in that order too, rather than the order
 * they were pinned in. The positional-need filter goes by the club's `clubPool` too. Hitters are
 * valued at `assumptions`, and the payroll-fit filter goes by its payroll room. */
export function listHitters(
  snapshot: Snapshot,
  clubPool: Pool,
  search: BoardLink,
  assumptions: BoardAssumptions,
): {
  hitters: Hitter[]
  counts: Record<Position, number>
  atNeed: number
  anyPosition: number
  statusCounts: Record<Status, number>
  sort: Column
  direction: Direction
} {
  const { q = '', position, minAge, maxAge, minPa, need, flagged, fits, all, contract, market, shortlistOnly, shortlist = [] } = search
  const needs = new Set(clubPool.positional_needs.map((positionalNeed) => positionalNeed.position))
  const targets = new Set(clubPool.targets)
  const pinnedIds = new Set(shortlist)
  const projectedSeason = firstProjectedSeason(snapshot.season)
  const { war, sortColumn, valuation } = boardColumns(snapshot.season, assumptions.valuation, snapshot)
  const sort = sortColumn(search.sort)
  const direction = DIRECTIONS.find((way) => ORDER[way] === search.order) ?? sort.first
  const sign = direction === 'ascending' ? 1 : -1
  // Each choice's count is of the hitters the other controls leave. A positional need is one
  // of the position control's choices, and the contract and market filters are the Status
  // control's, so the hitters every other filter leaves come first.
  const others = snapshot.hitters.filter(
    (hitter) =>
      matchesName(hitter.name, q) &&
      inRange(projectedLine(hitter, projectedSeason)?.age, minAge, maxAge) &&
      inRange(paIn(hitter, snapshot.season), minPa, undefined) &&
      (flagged === undefined || hitter.upside_flags.length > 0) &&
      (fits === undefined || fitsPayrollRoom(valuation(hitter), assumptions.valuation, assumptions.payrollRoomDollars)) &&
      // The shortlist is a list of its own, like the pool and all hitters: every pinned hitter.
      (all === true || shortlistOnly === true || targets.has(hitter.mlbam_id)) &&
      (shortlistOnly === undefined || pinnedIds.has(hitter.mlbam_id)),
  )
  const hasStatus = (hitter: Hitter, filters: Pick<BoardSearch, 'contract' | 'market'>) =>
    (filters.contract === undefined || contractFilter(hitter) === filters.contract) &&
    (filters.market === undefined || isInMarket(hitter))
  const matching = others.filter((hitter) => hasStatus(hitter, { contract, market }))
  const countAt = (at: Position) => matching.filter((hitter) => hitter.position === at).length
  const atANeed = (hitter: Hitter) => needs.has(hitter.position)
  const atPosition = (hitter: Hitter) =>
    (position === undefined || hitter.position === position) && (need === undefined || atANeed(hitter))
  // Hitters without the column's measure go last, either way. Ties go to the higher Projected WAR
  // (approx.), so a position lists its best first.
  const unmeasured = (hitter: Hitter) => Number(sort.measured?.(hitter) === false)
  return {
    hitters: matching
      .filter(atPosition)
      .sort((a, b) => unmeasured(a) - unmeasured(b) || sign * sort.compare(a, b) || war.compare(b, a)),
    counts: Object.fromEntries(POSITIONS.map((at) => [at, countAt(at)])) as Record<Position, number>,
    atNeed: matching.filter(atANeed).length,
    anyPosition: matching.length,
    statusCounts: Object.fromEntries(
      STATUSES.map((status) => [status, others.filter((hitter) => atPosition(hitter) && hasStatus(hitter, STATUS_SEARCH[status])).length]),
    ) as Record<Status, number>,
    sort,
    direction,
  }
}

/** Which of the contract filter's choices lists `hitter`, if either does: none for a hitter with
 * no contract, who isn't any club's target. */
function contractFilter(hitter: Hitter): ContractFilter | undefined {
  if (hitter.contract === null) return undefined
  return hitter.contract.terms.kind === 'free agent' ? 'free-agent' : 'under-contract'
}

/** Whether `hitter` is a free agent or has a cited current-offseason trade report. */
function isInMarket(hitter: Hitter): boolean {
  return hitter.contract?.terms.kind === 'free agent' || hitter.trade_report !== null
}

/** Whether `value` is from `min` to `max`. Either can be left open; when neither is, so is
 * a missing value. */
function inRange(value: number | undefined, min: number | undefined, max: number | undefined) {
  if (min === undefined && max === undefined) return true
  return value !== undefined && value >= (min ?? value) && value <= (max ?? value)
}

/** A column of numbers, the most first on the first click. A hitter without one sorts as
 * the lowest. */
function numberColumn(column: Pick<NumberColumn, 'id' | 'label' | 'name' | 'kind' | 'value'>): NumberColumn {
  const key = (hitter: Hitter) => column.value(hitter) ?? Number.NEGATIVE_INFINITY
  return {
    ...column,
    compare: (a, b) => key(a) - key(b),
    first: 'descending',
    reads: { descending: 'highest first', ascending: 'lowest first' },
  }
}

/** The value columns, at `assumptions`: each target's surplus value, and each free agent's
 * break-even salary over the assumed contract length. A free agent whose break-even salary is
 * below the minimum salary sorts as the lowest. Each hitter is valued once. */
export function valueColumns(assumptions: ValuationAssumptions): [ValueColumn, ValueColumn] {
  const valuations = new WeakMap<Hitter, Valuation | undefined>()
  const valuation = (hitter: Hitter) => {
    if (!valuations.has(hitter)) valuations.set(hitter, valuationOf(hitter, assumptions))
    return valuations.get(hitter)
  }
  const surplusValue = (hitter: Hitter) => {
    const valued = valuation(hitter)
    return valued?.measure === 'surplus value' ? valued.surplusValue : undefined
  }
  const breakEvenSalary = (hitter: Hitter) => {
    const valued = valuation(hitter)
    if (valued?.measure !== 'break-even salary') return undefined
    return valued.breakEven === 'below the minimum salary' ? Number.NEGATIVE_INFINITY : valued.breakEven.dollars
  }
  const contractLength = years(assumptions.freeAgentContractLength)
  return [
    valueColumn({ id: 'surplus-value', label: 'Surplus value', name: 'surplus value', kind: 'surplus value' }, surplusValue, valuation),
    valueColumn(
      {
        id: 'break-even-salary',
        label: `Break-even salary (${contractLength})`,
        name: `break-even salary over ${contractLength}`,
        kind: 'break-even salary',
      },
      breakEvenSalary,
      valuation,
    ),
  ]
}

/** A value column whose measure for each hitter is `measure`, if they have it. */
function valueColumn(
  column: Pick<ValueColumn, 'id' | 'label' | 'name' | 'kind'>,
  measure: (hitter: Hitter) => number | undefined,
  valuation: (hitter: Hitter) => Valuation | undefined,
): ValueColumn {
  // Only hitters who both have the measure, or both don't, are compared.
  const key = (hitter: Hitter) => measure(hitter) ?? 0
  return {
    ...column,
    compare: (a, b) => (key(a) === key(b) ? 0 : key(a) - key(b)),
    first: 'descending',
    reads: { descending: 'highest first', ascending: 'lowest first' },
    measured: (hitter) => measure(hitter) !== undefined,
    valuation,
  }
}

/** The four percentile columns for `projectedSeason`, ranked among regulars using the same
 * ranking the player card reads from `snapshot`. */
function percentileColumns(projectedSeason: number, snapshot?: Snapshot): PercentileColumn[] {
  return BOARD_PERCENTILE_METRICS.map(({ key, metric }) => {
    const percentile = (hitter: Hitter) => (snapshot ? valuePercentileOf(snapshot, hitter, key) : undefined)
    const rankedValue = (hitter: Hitter) => {
      const result = percentile(hitter)
      return result?.kind === 'ranked' ? result.percentile : undefined
    }
    return {
      id: `percentile-${key}`,
      label: metric.label,
      name: `${metric.label} percentile in the ${projectedSeason} projection`,
      kind: 'percentile',
      metric: key,
      compare: (a, b) => (rankedValue(a) ?? 0) - (rankedValue(b) ?? 0),
      first: 'descending',
      reads: { descending: 'highest first', ascending: 'lowest first' },
      measured: (hitter) => rankedValue(hitter) !== undefined,
      percentile,
    }
  })
}

/** Each hitter's Projected WAR (approx.) for `season`. Always labeled approximate (ADR-0003):
 * it's our own, not FanGraphs' or Baseball-Reference's. */
function warColumn(season: number): NumberColumn {
  const label = `${season} Projected WAR (approx.)`
  const war = (hitter: Hitter) => projectedLine(hitter, season)?.war
  return numberColumn({ id: 'war', label, name: label, kind: 'war', value: war })
}

/** Makes one view's columns, each named for its season: "PA in the 2027 projection". */
function viewColumn(view: View, season: number) {
  return (label: string, value: (hitter: Hitter) => number | undefined, kind: NumberColumn['kind'] = 'whole') =>
    numberColumn({
      // As a link writes it: "projection-hr".
      id: `${view}-${label.toLowerCase()}`,
      label,
      name: `${label} in the ${season} ${view}`,
      kind,
      value,
    })
}

/** Each hitter's projection for `season`, with its age and reliability, then its wOBA ahead of
 * the counts: wOBA is the board's one rate, and the stat the backtest scores Marcel on, so it
 * leads the stats where a laptop shows it without scrolling the board sideways. */
function projectionColumns(season: number): NumberColumn[] {
  const line = (hitter: Hitter) => projectedLine(hitter, season)
  const column = viewColumn('projection', season)
  return [
    column('Age', (hitter) => line(hitter)?.age),
    column('Reliability', (hitter) => hitter.projection.reliability, 'reliability'),
    column('wOBA', (hitter) => line(hitter)?.woba, 'woba'),
    ...STATS.map(([label, field]) => column(label, (hitter) => line(hitter)?.[field])),
  ]
}

/** Each hitter's line for `season`, as it happened, with its wOBA first, as in the projection. */
function seasonColumns(season: number): NumberColumn[] {
  const line = (hitter: Hitter) => seasonLine(hitter, season)
  const column = viewColumn('season', season)
  return [
    column('wOBA', (hitter) => line(hitter)?.woba, 'woba'),
    ...[['G', 'g'] as const, ...STATS].map(([label, field]) => column(label, (hitter) => line(hitter)?.[field])),
  ]
}
