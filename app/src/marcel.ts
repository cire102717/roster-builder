/** What the board and the methodology page both say about Marcel's projections. */

/** Marcel's reliability below this, about one full season of PA, is badged as low. */
export const LOW_RELIABILITY = 0.7
/** Marcel projects the season after the snapshot's latest one first. */
export function firstProjectedSeason(latestSeason: number): number {
  return latestSeason + 1
}

/** Marcel's weights for the three seasons it projects from, most recent first, as published. The pipeline weighs
 * fielding and baserunning by them too. */
export const MARCEL_WEIGHTS = [5, 4, 3] as const
