/** A hitter's trend: their last five seasons, then the projection of the season after, and the scales that chart
 * it. */

import { type ScaleLinear, type ScalePoint, scaleLinear, scalePoint } from 'd3-scale'
import { lastSeasons, projectedLine, SEASONS_SHOWN } from './lines.ts'
import { firstProjectedSeason } from './marcel.ts'
import type { Hitter } from './snapshot/snapshot.gen.ts'

/** A season on a hitter's trend, by its wOBA: one they played, or the projection. */
export interface TrendPoint {
  season: number
  woba: number
  projected: boolean
}

/** The hitter's trend as of `latestSeason`: the wOBA of each of the last five seasons they played, oldest first,
 * then of their projection of the season after. */
export function trendOf(hitter: Hitter, latestSeason: number): TrendPoint[] {
  const projected = projectedLine(hitter, firstProjectedSeason(latestSeason))
  return [
    ...lastSeasons(hitter, latestSeason).map(({ season, woba }) => ({ season, woba, projected: false })),
    ...(projected ? [{ season: projected.season, woba: projected.woba, projected: true }] : []),
  ]
}

/** A trend chart's plot, in the SVG's own units, one to a pixel at the player card's width, less the wOBA axis's
 * labels beside it. Its margins keep the top and bottom points whole. */
export const CHART_SIZE = { width: 312, height: 152, margin: { top: 8, bottom: 8 } } as const

/** About how many values the wOBA axis is ruled at. D3 picks round ones near it. */
export const WOBA_TICKS = 4

/** Where a trend chart draws each point. */
export interface TrendScales {
  /** Across: each of the last five seasons, then the projection's, evenly spaced. */
  season: ScalePoint<number>
  /** Up: a wOBA, from the lowest of the hitters' to the highest, rounded out to the axis's ticks. */
  woba: ScaleLinear<number, number>
}

/** Scales that chart each of `hitters`' trends as of `latestSeason` on the same axes, so the charts can be compared
 * at a glance. */
export function trendScales(hitters: Hitter[], latestSeason: number): TrendScales {
  const first = latestSeason - SEASONS_SHOWN + 1
  const seasons = Array.from({ length: firstProjectedSeason(latestSeason) - first + 1 }, (_, i) => first + i)
  const wobas = hitters.flatMap((hitter) => trendOf(hitter, latestSeason).map(({ woba }) => woba))
  const { width, height, margin } = CHART_SIZE
  return {
    season: scalePoint<number>()
      .domain(seasons)
      .range([0, width])
      .padding(0.5),
    woba: scaleLinear()
      .domain([Math.min(...wobas), Math.max(...wobas)])
      .nice(WOBA_TICKS)
      .range([height - margin.bottom, margin.top]),
  }
}
