import { baseballDecimal, ordinal, whole } from '../format.ts'
import { projectedLine, seasonLine } from '../lines.ts'
import { firstProjectedSeason } from '../marcel.ts'
import { isRegular, type MetricGroup, type MetricPercentile, percentilesOf, REGULAR_MIN_PA } from '../percentiles.ts'
import type { HitterSeason } from '../snapshot/rows.ts'
import type { Hitter, ProjectedSeason, Snapshot } from '../snapshot/snapshot.gen.ts'
import { Reliability } from './reliability.tsx'

/**
 * The player card: the selected hitter in detail, beside the board or under it on a narrow
 * screen. In v1 it holds what the projection says about them; v2 adds their last five seasons,
 * the contract and the surplus breakdown.
 */
export function PlayerCard({ hitter, snapshot }: { hitter: Hitter; snapshot: Snapshot }) {
  const latestSeason = snapshot.season
  const projectedSeason = firstProjectedSeason(latestSeason)
  const projected = projectedLine(hitter, projectedSeason)
  const percentiles = percentilesOf(snapshot, hitter)
  const last = seasonLine(hitter, latestSeason)
  // The longest bar is the hitter's best season, or one win if none reaches it.
  const scale = Math.max(1, ...hitter.projection.seasons.map(({ war }) => war))
  return (
    <section aria-label="Player card" className="rounded-lg border p-4 [&_td]:px-2 [&_th]:px-2">
      <h2 className="mt-0">{hitter.name}</h2>
      <p className="type-small text-muted-foreground">
        {hitter.position} · age {projected?.age} in {projectedSeason} · reliability{' '}
        <Reliability value={hitter.projection.reliability} />
      </p>
      {projected && (
        <>
          <p className="type-title">
            {projected.war.toFixed(1)}{' '}
            <span className="type-small font-normal">{projectedSeason} Projected WAR (approx.)</span>
          </p>
          {percentiles && (
            <PercentileTable percentiles={percentiles} line={projected} latestSeason={latestSeason} />
          )}
          {!isRegular(hitter, latestSeason) && (
            <p className="type-small text-muted-foreground">
              Not a regular: fewer than {REGULAR_MIN_PA} PA in {latestSeason}. This projection is placed among the
              regulars' projections.
            </p>
          )}
          <table>
            <caption>
              {latestSeason} line and {projectedSeason} projection
            </caption>
            <thead>
              <tr>
                <th scope="col">Season</th>
                {LINE.map(([label]) => (
                  <th scope="col" key={label}>
                    {label}
                  </th>
                ))}
                <th scope="col">wOBA</th>
              </tr>
            </thead>
            <tbody>
              {(
                [
                  [latestSeason, last],
                  [projectedSeason, projected],
                ] as const
              ).map(([year, line]) => (
                <tr key={year}>
                  <th scope="row">{year}</th>
                  {/* A hitter can be projected without having played in the latest season. */}
                  {LINE.map(([label, field]) => (
                    <td key={label}>{line ? whole(line[field]) : '–'}</td>
                  ))}
                  <td>{line ? baseballDecimal(line.woba, 3) : '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      <table>
        <caption>Projected WAR (approx.) by season</caption>
        <thead>
          <tr>
            <th scope="col">Season</th>
            <th scope="col">Projected WAR (approx.)</th>
          </tr>
        </thead>
        <tbody>
          {hitter.projection.seasons.map(({ season: year, war }) => (
            <tr key={year}>
              <th scope="row">{year}</th>
              <td>
                {/* The number is what's read; the bar only draws it, as a chart mark on the page
                    (data-1 on background, 3:1). A season below zero has none. */}
                <svg
                  aria-hidden="true"
                  viewBox="0 0 1 1"
                  preserveAspectRatio="none"
                  className="mr-2 inline-block h-2 align-middle"
                  style={{ width: `${(Math.max(0, war) / scale) * 6}rem` }}
                >
                  <rect width="1" height="1" className="fill-data-1" />
                </svg>
                {war.toFixed(1)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

/** The rows the percentile table shows in each group without ranking them. Position and
 * Replacement aren't ranked, so the runs still visibly add up to Projected WAR (approx.). */
const UNRANKED: Partial<Record<MetricGroup, ReadonlyArray<readonly [string, (line: ProjectedSeason) => number]>>> = {
  Value: [
    ['Position', (line) => line.positional_runs],
    ['Replacement', (line) => line.replacement_runs],
  ],
}

/** The hitter's projection ranked among the regulars', a group of rows at a time, each group in
 * the order its first metric comes. */
function PercentileTable({
  percentiles,
  line,
  latestSeason,
}: {
  percentiles: MetricPercentile[]
  line: ProjectedSeason
  latestSeason: number
}) {
  const groups = [...new Set(percentiles.map(({ metric }) => metric.group))]
  return (
    <table>
      <caption>
        Percentiles among regulars ({REGULAR_MIN_PA}+ PA in {latestSeason})
      </caption>
      {groups.map((group) => (
        <tbody key={group}>
          <tr>
            <th scope="rowgroup" colSpan={3}>
              {group}
            </th>
          </tr>
          {percentiles
            .filter(({ metric }) => metric.group === group)
            .map((ranked) => (
              <tr key={ranked.metric.label}>
                <th scope="row">{ranked.metric.label}</th>
                <PercentileCells ranked={ranked} />
              </tr>
            ))}
          {UNRANKED[group]?.map(([label, valueIn]) => (
            <tr key={label}>
              <th scope="row">{label}</th>
              <td>{valueIn(line).toFixed(1)}</td>
            </tr>
          ))}
        </tbody>
      ))}
    </table>
  )
}

/** A ranked row's value and percentile cells. */
function PercentileCells({ ranked }: { ranked: MetricPercentile }) {
  switch (ranked.kind) {
    case 'doesntField':
      return (
        <>
          <td>—</td>
          <td>Doesn't field</td>
        </>
      )
    case 'unranked':
      return (
        <>
          <td>{ranked.metric.format(ranked.value)}</td>
          <td>Not ranked</td>
        </>
      )
    case 'ranked':
      return (
        <>
          <td>{ranked.metric.format(ranked.value)}</td>
          <td>
            {/* The number is for the eye; assistive technology reads it as an ordinal. */}
            <span aria-hidden="true">{ranked.percentile}</span>
            <span className="sr-only">{ordinal(ranked.percentile)} percentile</span>
          </td>
        </>
      )
  }
}

// The counts the card sets side by side, from a season line or a projection.
const LINE = [
  ['PA', 'pa'],
  ['HR', 'hr'],
  ['SB', 'sb'],
  ['BB', 'bb'],
  ['SO', 'so'],
] as const satisfies ReadonlyArray<readonly [string, keyof ProjectedSeason & keyof HitterSeason]>
