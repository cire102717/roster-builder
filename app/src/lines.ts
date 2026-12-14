/** A hitter's lines: each season as it happened, and Marcel's projection of each to come. */

import type { HitterSeason } from './snapshot/rows.ts'
import type { Hitter, ProjectedSeason } from './snapshot/snapshot.gen.ts'

/** The hitter's line for `season` as it happened, if they played. */
export function seasonLine(hitter: Hitter, season: number): HitterSeason | undefined {
  return hitter.seasons.find((line) => line.season === season)
}

/** How many seasons, the latest last, the player card shows a hitter's lines for. The pipeline's snapshot covers as
 * many, by its own SEASONS_SHOWN. */
export const SEASONS_SHOWN = 5

/** The first of the last five seasons up to `latestSeason`. */
export function firstSeasonShown(latestSeason: number): number {
  return latestSeason - SEASONS_SHOWN + 1
}

/** The hitter's lines in the last five seasons up to `latestSeason`, oldest first: only the
 * seasons they played. */
export function lastSeasons(hitter: Hitter, latestSeason: number): HitterSeason[] {
  return hitter.seasons.filter(({ season }) => season >= firstSeasonShown(latestSeason) && season <= latestSeason)
}

/** The hitter's PA in `season`. A hitter with no line for it had none. */
export function paIn(hitter: Hitter, season: number): number {
  return seasonLine(hitter, season)?.pa ?? 0
}

/** Marcel's projection of the hitter for `season`. */
export function projectedLine(hitter: Hitter, season: number): ProjectedSeason | undefined {
  return hitter.projection.seasons.find((line) => line.season === season)
}

/** The counts the player card and the comparison show from a line, each with its label. */
export const COUNTS_SHOWN = [
  ['PA', 'pa'],
  ['HR', 'hr'],
  ['SB', 'sb'],
  ['BB', 'bb'],
  ['SO', 'so'],
] as const satisfies ReadonlyArray<readonly [string, keyof ProjectedSeason & keyof HitterSeason]>
