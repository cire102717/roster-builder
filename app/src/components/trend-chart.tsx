import { type ScaleLinear, type ScalePoint, scaleLinear, scalePoint } from 'd3-scale'
import { line } from 'd3-shape'
import { useId } from 'react'
import { baseballDecimal, reliabilityText } from '../format.ts'
import { firstSeasonShown } from '../lines.ts'
import { firstProjectedSeason, isLowReliability } from '../marcel.ts'
import type { Hitter } from '../snapshot/snapshot.gen.ts'
import { type Trend, type TrendPoint, trendOf } from '../trend.ts'
import { Reliability } from './reliability.tsx'

/** A trend chart's plot, in the SVG's own units, one to a pixel at the player card's width, less the wOBA axis's
 * labels beside it. Its margins keep the top and bottom points whole. */
const PLOT = { width: 312, height: 152, margin: { top: 8, bottom: 8 } } as const

/** About how many values the wOBA axis is ruled at. D3 picks round ones near it. */
const WOBA_TICKS = 4

// The trend's marks are painted in the data palette's first color, which stands out 3:1 on the page. The projection's
// point is left open, filled with the page, so it reads as a different kind of value. Each is written out, so the
// design tokens' test can read it.
const LINE = { fill: 'none', stroke: 'var(--data-1)' }
const POINT = { fill: 'var(--data-1)', stroke: 'var(--data-1)' }
const PROJECTED_POINT = { fill: 'var(--background)', stroke: 'var(--data-1)' }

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
  const first = firstSeasonShown(latestSeason)
  const seasons = Array.from({ length: firstProjectedSeason(latestSeason) - first + 1 }, (_, i) => first + i)
  const wobas = hitters.flatMap((hitter) => pointsOf(trendOf(hitter, latestSeason)).map(({ woba }) => woba))
  const { width, height, margin } = PLOT
  return {
    season: scalePoint<number>().domain(seasons).range([0, width]).padding(0.5),
    woba: scaleLinear()
      .domain([Math.min(...wobas), Math.max(...wobas)])
      .nice(WOBA_TICKS)
      .range([height - margin.bottom, margin.top]),
  }
}

/**
 * A hitter's trend in wOBA: each of their last five seasons, then the projection with its reliability. It's drawn on
 * the scales it's given, so several hitters' charts can share them. A missed season breaks the line, the latest
 * included, so a projection after a missed season stands alone. A screen reader reads the chart as the list of its
 * values.
 *
 * D3 works out where everything goes, and React draws it.
 */
export function TrendChart({
  hitter,
  latestSeason,
  scales,
}: {
  hitter: Hitter
  latestSeason: number
  scales: TrendScales
}) {
  const trend = trendOf(hitter, latestSeason)
  const { seasons, projection } = trend
  const latest = seasons.find(({ season }) => season === latestSeason)
  const { reliability } = hitter.projection
  const { width, height } = PLOT
  const ticks = scales.woba.ticks(WOBA_TICKS)
  const captionId = useId()
  const x = ({ season }: TrendPoint) => scales.season(season)!
  const y = ({ woba }: TrendPoint) => scales.woba(woba)
  // One line through the seasons they played, broken where they missed one.
  const path = line<TrendPoint | undefined>()
    .defined((point) => point !== undefined)
    .x((point) => x(point!))
    .y((point) => y(point!))(scales.season.domain().map((season) => seasons.find((point) => point.season === season)))
  return (
    // Named for its caption outright, as not every screen reader names a figure for one.
    <figure aria-labelledby={captionId}>
      <figcaption id={captionId} className="type-small text-muted-foreground">
        wOBA by season, then the {firstProjectedSeason(latestSeason)} projection at reliability{' '}
        <Reliability value={reliability} />
      </figcaption>
      {/* The axes' labels are text beside and under the plot, not in it, so they're seen against the page and their
          contrast can be measured: axe can't tell what's behind text in an SVG. The image says every value, so a
          screen reader skips them. */}
      <div className="mt-2 grid max-w-88 grid-cols-[2.5rem_minmax(0,1fr)]">
        <div aria-hidden="true" className="relative type-label text-muted-foreground tabular-nums">
          {ticks.map((woba) => (
            <span key={woba} className="absolute right-2 -translate-y-1/2" style={{ top: share(scales.woba(woba), height) }}>
              {baseballDecimal(woba, 3)}
            </span>
          ))}
        </div>
        <svg role="img" aria-label={spoken(hitter.name, trend, reliability)} viewBox={`0 0 ${width} ${height}`} className="block w-full">
          {ticks.map((woba) => (
            <line key={woba} x1={0} x2={width} y1={scales.woba(woba)} y2={scales.woba(woba)} className="stroke-border" />
          ))}
          {path && <path d={path} strokeWidth={2} style={LINE} />}
          {latest && projection && (
            <line
              x1={x(latest)}
              y1={y(latest)}
              x2={x(projection)}
              y2={y(projection)}
              strokeWidth={2}
              strokeDasharray="4 3"
              style={LINE}
            />
          )}
          {seasons.map((point) => (
            <Point key={point.season} at={[x(point), y(point)]} style={POINT} title={`${point.season}, ${woba(point)}`} />
          ))}
          {projection && (
            <Point
              at={[x(projection), y(projection)]}
              style={PROJECTED_POINT}
              title={`${projection.season} projection, ${woba(projection)}`}
            />
          )}
        </svg>
        <div aria-hidden="true" className="relative col-start-2 h-6 type-label text-muted-foreground">
          {scales.season.domain().map((season) => (
            <span key={season} className="absolute top-1 -translate-x-1/2" style={{ left: share(scales.season(season)!, width) }}>
              {season}
            </span>
          ))}
        </div>
      </div>
    </figure>
  )
}

/** A point on the trend, which reads `title` when hovered. */
function Point({ at: [cx, cy], style, title }: { at: [number, number]; style: typeof POINT; title: string }) {
  return (
    <circle cx={cx} cy={cy} r={3.5} strokeWidth={2} style={style}>
      {/* React renders a title with anything but a single string as empty on the server. */}
      <title>{title}</title>
    </circle>
  )
}

/** The chart as a screen reader says it: each season and its wOBA, then the projection's, with its reliability. */
function spoken(name: string, { seasons, projection }: Trend, reliability: number): string {
  const played = seasons.map((point) => `${point.season}, ${woba(point)}; `).join('')
  const low = isLowReliability(reliability) ? ', which is low' : ''
  return (
    `wOBA by season for ${name}: ${played}` +
    (projection
      ? `then the ${projection.season} projection, ${woba(projection)}, at reliability ${reliabilityText(reliability)}${low}.`
      : '')
  )
}

/** Every point on the trend: the seasons, then the projection. */
function pointsOf({ seasons, projection }: Trend): TrendPoint[] {
  return projection ? [...seasons, projection] : seasons
}

/** A point's wOBA, as baseball writes it. */
function woba({ woba }: TrendPoint): string {
  return baseballDecimal(woba, 3)
}

/** Where `at` falls along an axis `length` long, as a share of it, for placing a label beside the plot. */
function share(at: number, length: number): string {
  return `${(at / length) * 100}%`
}
