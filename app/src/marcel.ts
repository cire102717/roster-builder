/** What the board and the methodology page both say about Marcel's projections. */

/** Marcel's reliability below this, about one full season of PA, is badged as low. */
export const LOW_RELIABILITY = 0.7

/** Whether a projection's reliability is low enough to be badged. */
export function isLowReliability(reliability: number): boolean {
  return reliability < LOW_RELIABILITY
}
/** Marcel projects the season after the snapshot's latest one first. */
export function firstProjectedSeason(latestSeason: number): number {
  return latestSeason + 1
}

/** The seasons Marcel projects `season` from, oldest first: the three before it. The pipeline reads Savant's files
 * for those before the first projected season, for their fielding and baserunning. */
export function marcelSeasons(season: number): number[] {
  return Array.from({ length: MARCEL_WEIGHTS.length }, (_, i) => season - MARCEL_WEIGHTS.length + i)
}

/** Marcel's weights for the three seasons it projects from, most recent first, as published. The pipeline weighs
 * fielding and baserunning by them too. */
export const MARCEL_WEIGHTS = [5, 4, 3] as const
