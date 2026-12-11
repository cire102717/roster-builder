import { baseballDecimal, ordinal, whole } from '../format.ts'
import { projectedLine, seasonLine } from '../lines.ts'
import { firstProjectedSeason } from '../marcel.ts'
import { isRegular, percentilesOf, REGULAR_MIN_PA } from '../percentiles.ts'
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
  const ranks = percentilesOf(snapshot, hitter)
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
          <table>
            <caption>
              Percentiles among regulars ({REGULAR_MIN_PA}+ PA in {latestSeason})
            </caption>
            <tbody>
              <tr>
                <th scope="rowgroup" colSpan={3}>
                  Value
                </th>
              </tr>
              {ranks?.map(({ metric, value, percentile }) => (
                <tr key={metric.label}>
                  <th scope="row">{metric.label}</th>
                  <td>{value === null ? '—' : metric.format(value)}</td>
                  <td>
                    {percentile === null ? (
                      "Doesn't field"
                    ) : (
                      // The number is for the eye; assistive technology reads it as an ordinal.
                      <>
                        <span aria-hidden="true">{percentile}</span>
                        <span className="sr-only">{ordinal(percentile)} percentile</span>
                      </>
                    )}
                  </td>
                </tr>
              ))}
              {/* Not ranked, so the runs still visibly add up to Projected WAR (approx.). */}
              {(
                [
                  ['Position', projected.positional_runs],
                  ['Replacement', projected.replacement_runs],
                ] as const
              ).map(([label, runs]) => (
                <tr key={label}>
                  <th scope="row">{label}</th>
                  <td>{runs.toFixed(1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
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

// The counts the card sets side by side, from a season line or a projection.
const LINE = [
  ['PA', 'pa'],
  ['HR', 'hr'],
  ['SB', 'sb'],
  ['BB', 'bb'],
  ['SO', 'so'],
] as const satisfies ReadonlyArray<readonly [string, keyof ProjectedSeason & keyof HitterSeason]>
