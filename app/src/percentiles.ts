/**
 * Percentiles among regulars: where the value in a hitter's projection ranks against the
 * regulars' projections. Worked out in the browser from the snapshot alone (ADR-0006), with
 * no React or URL in it, so any view or server function can use it.
 */

import { projectedLine, seasonLine } from './lines.ts'
import { firstProjectedSeason } from './marcel.ts'
import type { Hitter, ProjectedSeason, Snapshot } from './snapshot/snapshot.gen.ts'

/** A regular has at least this many PA in the snapshot's latest season. */
export const REGULAR_MIN_PA = 250

/** One thing a hitter's projection is ranked by. */
export interface Metric {
  /** As the player card labels it. */
  label: string
  /** Its value in a projected season. */
  value: (line: ProjectedSeason) => number
  /** How the player card writes the value. */
  format: (value: number) => string
  /** Whether a DH goes without it: they don't field, so neither ranks nor are ranked by it. */
  fieldersOnly?: boolean
}

/** Projected WAR (approx.) and the runs are ranked as the projection's totals, as the board
 * ranks hitters, and written to one decimal, as the card writes them. */
const runs = (label: string, value: Metric['value'], fieldersOnly?: boolean): Metric => ({
  label,
  value,
  format: (total) => total.toFixed(1),
  fieldersOnly,
})

/** Every metric a projection is ranked by, in the order the player card shows them: what the
 * projection is worth, in wins and in the runs behind them. */
export const METRICS: readonly Metric[] = [
  runs('Projected WAR (approx.)', (line) => line.war),
  runs('Batting', (line) => line.batting_runs),
  runs('Baserunning', (line) => line.baserunning_runs),
  runs('Fielding', (line) => line.fielding_runs, true),
]

/** A hitter's value for one metric and where it ranks. A DH has neither for a fielders' metric. */
export type Rank = { metric: Metric } & ({ value: number; percentile: number } | { value: null; percentile: null })

/** Whether `hitter` is a regular in `latestSeason`. A hitter with no line for it had 0 PA. */
export function isRegular(hitter: Hitter, latestSeason: number): boolean {
  return (seasonLine(hitter, latestSeason)?.pa ?? 0) >= REGULAR_MIN_PA
}

/** The snapshot's regulars. */
export function regularsOf(snapshot: Snapshot): Hitter[] {
  return snapshot.hitters.filter((hitter) => isRegular(hitter, snapshot.season))
}

/** Each metric's values among its peers: the regulars, less the DHs for a fielders' metric.
 * Worked out once per snapshot, however many cards ask. */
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
          .filter((hitter) => !(metric.fieldersOnly && hitter.position === 'DH'))
          .flatMap((hitter) => {
            const line = projectedLine(hitter, season)
            return line ? [metric.value(line)] : []
          }),
      ]),
    )
    PEER_VALUES.set(snapshot, values)
  }
  return values
}

/** Where `hitter`'s projection for the first projected season ranks among the regulars', for
 * every metric. Undefined if they have no projection for it. */
export function percentilesOf(snapshot: Snapshot, hitter: Hitter): Rank[] | undefined {
  const line = projectedLine(hitter, firstProjectedSeason(snapshot.season))
  if (!line) return undefined
  const peers = peerValues(snapshot)
  return METRICS.map((metric) => {
    if (metric.fieldersOnly && hitter.position === 'DH') return { metric, value: null, percentile: null }
    const value = metric.value(line)
    return { metric, value, percentile: percentile(value, peers.get(metric)!) }
  })
}

/** The share of `peers` whose value is below `value`, with equal values counting half, as a
 * whole number from 0 to 100. */
function percentile(value: number, peers: readonly number[]): number {
  const below = peers.filter((peer) => peer < value).length
  const equal = peers.filter((peer) => peer === value).length
  return Math.round(((below + equal / 2) / peers.length) * 100)
}
