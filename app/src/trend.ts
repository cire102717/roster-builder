/** A hitter's trend: their last five seasons, then the projection of the season after. */

import { lastSeasons, projectedLine } from './lines.ts'
import { firstProjectedSeason } from './marcel.ts'
import type { Hitter } from './snapshot/snapshot.gen.ts'

/** A season on a trend, by its wOBA. */
export interface TrendPoint {
  season: number
  woba: number
}

/** A hitter's trend in wOBA. */
export interface Trend {
  /** Each of the last five seasons they played, oldest first. */
  seasons: TrendPoint[]
  /** Their projection of the season after the latest. */
  projection: TrendPoint | undefined
}

/** The hitter's trend as of `latestSeason`. */
export function trendOf(hitter: Hitter, latestSeason: number): Trend {
  const projected = projectedLine(hitter, firstProjectedSeason(latestSeason))
  return {
    seasons: lastSeasons(hitter, latestSeason).map(({ season, woba }) => ({ season, woba })),
    projection: projected && { season: projected.season, woba: projected.woba },
  }
}
