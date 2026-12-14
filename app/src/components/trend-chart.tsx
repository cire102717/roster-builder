import { line } from 'd3-shape'
import { baseballDecimal } from '../format.ts'
import { firstProjectedSeason, LOW_RELIABILITY } from '../marcel.ts'
import type { Hitter } from '../snapshot/snapshot.gen.ts'
import { CHART_SIZE, type TrendPoint, type TrendScales, trendOf, WOBA_TICKS } from '../trend.ts'
import { Reliability } from './reliability.tsx'

// The trend's marks are painted in the data palette's first color, which stands out 3:1 on the page. The projection's
// point is left open, filled with the page, so it reads as a different kind of value. Each is written out, so the
// design tokens' test can read it.
const LINE = { fill: 'none', stroke: 'var(--data-1)' }
const POINT = { fill: 'var(--data-1)', stroke: 'var(--data-1)' }
const PROJECTED_POINT = { fill: 'var(--background)', stroke: 'var(--data-1)' }

/**
 * A hitter's trend in wOBA: each of their last five seasons, then the projection with its reliability. It's drawn on
 * the scales it's given, so several hitters' charts can share them. A screen reader reads the chart as the list of
 * its values.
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
  const points = trendOf(hitter, latestSeason)
  const played = points.filter(({ projected }) => !projected)
  const projection = points.find(({ projected }) => projected)
  const latest = played.find(({ season }) => season === latestSeason)
  const { reliability } = hitter.projection
  const { width, height } = CHART_SIZE
  const x = ({ season }: TrendPoint) => scales.season(season)!
  const y = ({ woba }: TrendPoint) => scales.woba(woba)
  // One line through the seasons they played, broken where they missed one.
  const path = line<TrendPoint | undefined>()
    .defined((point) => point !== undefined)
    .x((point) => x(point!))
    .y((point) => y(point!))(scales.season.domain().map((season) => played.find((point) => point.season === season)))
  return (
    <figure>
      <figcaption className="type-small text-muted-foreground">
        wOBA by season, then the {firstProjectedSeason(latestSeason)} projection at reliability{' '}
        <Reliability value={reliability} />
      </figcaption>
      {/* The axes' labels are text beside and under the plot, not in it, so they're seen against the page and their
          contrast can be measured: axe can't tell what's behind text in an SVG. The image says every value, so a
          screen reader skips them. */}
      <div className="mt-2 grid max-w-88 grid-cols-[2.5rem_minmax(0,1fr)]">
        <div aria-hidden="true" className="relative type-label text-muted-foreground">
          {scales.woba.ticks(WOBA_TICKS).map((woba) => (
            <span key={woba} className="absolute right-2 -translate-y-1/2" style={{ top: share(scales.woba(woba), height) }}>
              {baseballDecimal(woba, 3)}
            </span>
          ))}
        </div>
        <svg
          role="img"
          aria-label={spoken(hitter.name, points, reliability)}
          viewBox={`0 0 ${width} ${height}`}
          className="block w-full"
        >
          {scales.woba.ticks(WOBA_TICKS).map((woba) => (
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
          {points.map((point) => (
            <circle
              key={point.season}
              cx={x(point)}
              cy={y(point)}
              r={3.5}
              strokeWidth={2}
              style={point.projected ? PROJECTED_POINT : POINT}
            >
              {/* React renders a title with anything but a single string as empty on the server. */}
              <title>{`${point.season}${point.projected ? ' projection' : ''}, ${baseballDecimal(point.woba, 3)}`}</title>
            </circle>
          ))}
        </svg>
        <div aria-hidden="true" className="relative col-start-2 h-6 type-label text-muted-foreground">
          {scales.season.domain().map((season) => (
            <span
              key={season}
              className="absolute top-1 -translate-x-1/2"
              style={{ left: share(scales.season(season)!, width) }}
            >
              {season}
            </span>
          ))}
        </div>
      </div>
    </figure>
  )
}

/** Where `at` falls along an axis `length` long, as a share of it, for placing a label beside the plot. */
function share(at: number, length: number): string {
  return `${(at / length) * 100}%`
}

/** The chart as a screen reader says it: each season and its wOBA, then the projection's, with its reliability. */
function spoken(name: string, points: TrendPoint[], reliability: number): string {
  const played = points.filter(({ projected }) => !projected)
  const projection = points.find(({ projected }) => projected)
  const seasons = played.map(({ season, woba }) => `${season}, ${baseballDecimal(woba, 3)}; `).join('')
  const low = reliability < LOW_RELIABILITY ? ', which is low' : ''
  return (
    `wOBA by season for ${name}: ${seasons}` +
    (projection
      ? `then the ${projection.season} projection, ${baseballDecimal(projection.woba, 3)}, ` +
        `at reliability ${reliability.toFixed(2)}${low}.`
      : '')
  )
}
