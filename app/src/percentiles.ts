/**
 * Percentiles among regulars: where the value in a hitter's projection ranks against the
 * regulars' projections. Worked out in the browser from the snapshot alone (ADR-0006), with
 * no React or URL in it, so v2's comparison view and v3's Brief can use it too.
 */

import { baseballDecimal } from './format.ts'
import { paIn, projectedLine } from './lines.ts'
import { firstProjectedSeason } from './marcel.ts'
import type { Hitter, ProjectedSeason, Snapshot } from './snapshot/snapshot.gen.ts'

/** A regular has at least this many PA in the snapshot's latest season. */
export const REGULAR_MIN_PA = 250

/** The groups the player card's percentile table puts its rows in. */
export type MetricGroup = 'Value' | 'Hitting'

/** One thing a hitter's projection is ranked by. */
export interface Metric {
  /** As the player card labels it. */
  label: string
  /** The group the player card shows it in. */
  group: MetricGroup
  /** Its value in a projected season, as the player card writes it: rounded to the places the
   * card shows, so two values that look the same on the card rank the same. */
  valueIn: (line: ProjectedSeason) => number
  /** How the player card writes the value. */
  format: (value: number) => string
  /** Whether only fielders rank and are ranked by it. */
  fieldersOnly: boolean
  /** Which way a value is better. Every percentile reads the same way: higher is better. */
  better: 'higher' | 'lower'
}

/** How the player card writes a metric's value: to `digits` places, in its own style. */
interface Style {
  digits: number
  write: (value: number) => string
}

/** Wins and runs, to one decimal: 11.7. */
const TENTHS: Style = { digits: 1, write: (value) => value.toFixed(1) }
/** A baseball decimal, to three places: .340. */
const BASEBALL_DECIMAL: Style = { digits: 3, write: (value) => baseballDecimal(value, 3) }
/** A percentage, to one decimal: 21.7%. */
const PERCENT: Style = { digits: 1, write: (value) => `${value.toFixed(1)}%` }

/** A metric whose value in a line is `valueIn`, ranked as the card writes it in `style`. */
function metric(
  label: string,
  group: MetricGroup,
  style: Style,
  valueIn: (line: ProjectedSeason) => number,
  { fieldersOnly = false, better = 'higher' }: Partial<Pick<Metric, 'fieldersOnly' | 'better'>> = {},
): Metric {
  return {
    label,
    group,
    valueIn: (line) => Number(valueIn(line).toFixed(style.digits)),
    format: style.write,
    fieldersOnly,
    better,
  }
}

/** The four projection value metrics shown in the board's percentile column group, in order,
 * keyed by their board sort suffix (`sort=percentile-<key>`). */
export type BoardPercentileKey = 'war' | 'batting' | 'baserunning' | 'fielding'

/** Every metric a projection is ranked by, in the order the player card shows them. Projected
 * WAR (approx.) and the runs behind it are the projection's totals, which the board ranks by. */
const METRICS: readonly Metric[] = [
  metric('Projected WAR (approx.)', 'Value', TENTHS, (line) => line.war),
  metric('Batting', 'Value', TENTHS, (line) => line.batting_runs),
  metric('Baserunning', 'Value', TENTHS, (line) => line.baserunning_runs),
  metric('Fielding', 'Value', TENTHS, (line) => line.fielding_runs, { fieldersOnly: true }),
  metric('wOBA', 'Hitting', BASEBALL_DECIMAL, (line) => line.woba),
  metric('K%', 'Hitting', PERCENT, (line) => (100 * line.so) / line.pa, { better: 'lower' }),
  // The projected line counts intentional walks among its walks, as Lahman and Savant do.
  metric('BB%', 'Hitting', PERCENT, (line) => (100 * line.bb) / line.pa),
  metric('ISO', 'Hitting', BASEBALL_DECIMAL, (line) => (line.doubles + 2 * line.triples + 3 * line.hr) / line.ab),
]

/** The four value metrics shown on the board's percentile column group, each paired with its sort
 * suffix and its index in `METRICS` (so the board and player card always read the same ranking). */
export const BOARD_PERCENTILE_METRICS: ReadonlyArray<{
  key: BoardPercentileKey
  metric: Metric
  index: number
}> = (['war', 'batting', 'baserunning', 'fielding'] as const).map((key, index) => ({
  key,
  metric: METRICS[index]!,
  index,
}))

const BOARD_METRIC_INDEX: Record<BoardPercentileKey, number> = Object.fromEntries(
  BOARD_PERCENTILE_METRICS.map(({ key, index }) => [key, index]),
) as Record<BoardPercentileKey, number>

/** A hitter's value for one metric, and where it ranks among their peers:
 * - `ranked`: its percentile, from 0 to 100;
 * - `unranked`: there are no peers to rank it against;
 * - `doesntField`: a DH has no value for a fielders' metric. */
export type MetricPercentile = { metric: Metric } & (
  | { kind: 'ranked'; value: number; percentile: number }
  | { kind: 'unranked'; value: number }
  | { kind: 'doesntField' }
)

/** Whether `hitter` is a regular in `latestSeason`. */
export function isRegular(hitter: Hitter, latestSeason: number): boolean {
  return paIn(hitter, latestSeason) >= REGULAR_MIN_PA
}

/** Whether `hitter` fields. A DH gets no fielding runs, so isn't ranked by fielding or a
 * fielder's peer. */
function fields(hitter: Hitter): boolean {
  return hitter.position !== 'DH'
}

/** Whether `hitter` is ranked by `metric`. */
function rankedBy(metric: Metric, hitter: Hitter): boolean {
  return !metric.fieldersOnly || fields(hitter)
}

/** How many hitters each metric ranks against: the regulars, and the fielders among them. */
export function peerCounts(snapshot: Snapshot): { regulars: number; fielders: number } {
  const regulars = regularsOf(snapshot)
  return { regulars: regulars.length, fielders: regulars.filter(fields).length }
}

function regularsOf(snapshot: Snapshot): Hitter[] {
  return snapshot.hitters.filter((hitter) => isRegular(hitter, snapshot.season))
}

/** Each metric's values among its peers, the regulars it ranks. Worked out once per snapshot,
 * however many cards ask. */
const PEER_VALUES = new WeakMap<Snapshot, Map<Metric, number[]>>()

function peerValues(snapshot: Snapshot): Map<Metric, number[]> {
  let values = PEER_VALUES.get(snapshot)
  if (!values) {
    const season = firstProjectedSeason(snapshot.season)
    const regulars = regularsOf(snapshot)
    values = new Map(
      METRICS.map((metric) => [
        metric,
        regulars
          .filter((hitter) => rankedBy(metric, hitter))
          .flatMap((hitter) => {
            const line = projectedLine(hitter, season)
            return line ? [metric.valueIn(line)] : []
          }),
      ]),
    )
    PEER_VALUES.set(snapshot, values)
  }
  return values
}

/** Each hitter's percentiles within a snapshot, memoized so sorting and drawing the board's
 * percentile columns never recompute them. */
const HITTER_PERCENTILES = new WeakMap<Snapshot, WeakMap<Hitter, MetricPercentile[] | undefined>>()

/** Where `hitter`'s projection for the first projected season ranks among the regulars', for
 * every metric. Undefined if they have no projection for it. */
export function percentilesOf(snapshot: Snapshot, hitter: Hitter): MetricPercentile[] | undefined {
  let byHitter = HITTER_PERCENTILES.get(snapshot)
  if (!byHitter) {
    byHitter = new WeakMap()
    HITTER_PERCENTILES.set(snapshot, byHitter)
  }
  if (byHitter.has(hitter)) return byHitter.get(hitter)
  const line = projectedLine(hitter, firstProjectedSeason(snapshot.season))
  if (!line) {
    byHitter.set(hitter, undefined)
    return undefined
  }
  const peers = peerValues(snapshot)
  const computed = METRICS.map((metric): MetricPercentile => {
    if (!rankedBy(metric, hitter)) return { metric, kind: 'doesntField' }
    const value = metric.valueIn(line)
    const values = peers.get(metric)!
    return values.length === 0
      ? { metric, kind: 'unranked', value }
      : { metric, kind: 'ranked', value, percentile: percentile(value, values, metric.better) }
  })
  byHitter.set(hitter, computed)
  return computed
}

/** `hitter`'s percentile for one of the board's four percentile columns, read from the same
 * ranking the player card uses. Undefined if `hitter` has no projection for the first projected
 * season. */
export function valuePercentileOf(
  snapshot: Snapshot,
  hitter: Hitter,
  key: BoardPercentileKey,
): MetricPercentile | undefined {
  return percentilesOf(snapshot, hitter)?.[BOARD_METRIC_INDEX[key]]
}

/** The share of `peers` whose value is worse than `value`, with equal values counting half, as
 * a whole number from 0 to 100. Worse is below it, or above it where lower is `better`. */
function percentile(value: number, peers: readonly number[], better: Metric['better']): number {
  const worse = peers.filter((peer) => (better === 'higher' ? peer < value : peer > value)).length
  const equal = peers.filter((peer) => peer === value).length
  return Math.round(((worse + equal / 2) / peers.length) * 100)
}
