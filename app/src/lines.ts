/** A hitter's lines: each season as it happened, and Marcel's projection of each to come. */

import type { HitterSeason } from './snapshot/rows.ts'
import type { Hitter, ProjectedSeason } from './snapshot/snapshot.gen.ts'

/** The hitter's line for `season` as it happened, if they played. */
export function seasonLine(hitter: Hitter, season: number): HitterSeason | undefined {
  return hitter.seasons.find((line) => line.season === season)
}

/** The hitter's PA in `season`. A hitter with no line for it had none. */
export function paIn(hitter: Hitter, season: number): number {
  return seasonLine(hitter, season)?.pa ?? 0
}

/** Marcel's projection of the hitter for `season`. */
export function projectedLine(hitter: Hitter, season: number): ProjectedSeason | undefined {
  return hitter.projection.seasons.find((line) => line.season === season)
}
