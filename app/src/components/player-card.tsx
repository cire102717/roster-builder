import type { MouseEvent } from 'react'
import { percentileStep } from '../design/tokens.ts'
import { baseballDecimal, ordinal, seasonRange, whole } from '../format.ts'
import { COUNTS_SHOWN, firstSeasonShown, lastSeasons, projectedLine } from '../lines.ts'
import { firstProjectedSeason } from '../marcel.ts'
import { isRegular, type MetricGroup, type MetricPercentile, percentilesOf, REGULAR_MIN_PA } from '../percentiles.ts'
import type { ClubProfile } from '../club.ts'
import type { Hitter, ProjectedSeason, Snapshot } from '../snapshot/snapshot.gen.ts'
import type { ValuationAssumptions } from '../valuation.ts'
import { ContractDetails } from './contract-details.tsx'
import { PinButton } from './pin-button.tsx'
import { Reliability } from './reliability.tsx'
import { SurplusBreakdown } from './surplus-breakdown.tsx'
import { TrendChart, trendScales } from './trend-chart.tsx'

/**
 * The player card: the selected hitter in detail, beside the board or under it on a narrow
 * screen: their contract and its surplus breakdown, or a free agent's break-even salary, what the
 * projection says about them, and their last five seasons with the trend that leads to it. Their
 * pin, under their name, pins them to the shortlist.
 */
export function PlayerCard({
  hitter,
  snapshot,
  club,
  assumptions,
  pinned,
  onPinClick,
}: {
  hitter: Hitter
  snapshot: Snapshot
  /** The club the board is prepared for, whose competitive window the surplus breakdown marks. */
  club: ClubProfile
  /** The assumptions the surplus breakdown values the hitter at. */
  assumptions: ValuationAssumptions
  /** Whether the hitter is pinned to the shortlist. */
  pinned: boolean
  /** Pins the hitter, or unpins them. */
  onPinClick: (event: MouseEvent<HTMLButtonElement>) => void
}) {
  const latestSeason = snapshot.season
  const projectedSeason = firstProjectedSeason(latestSeason)
  const projected = projectedLine(hitter, projectedSeason)
  const percentiles = percentilesOf(snapshot, hitter)
  // The longest bar is the hitter's best season, or one win if none reaches it.
  const scale = Math.max(1, ...hitter.projection.seasons.map(({ war }) => war))
  return (
    // Printed, it has no box around it, which a page would cut through.
    <section
      aria-label="Player card"
      className="print-card rounded-lg border p-4 print:border-0 print:p-0 [&_td]:px-2 [&_th]:px-2"
    >
      <h2 className="mt-0">{hitter.name}</h2>
      <p className="type-small text-muted-foreground">
        {hitter.position} · age {projected?.age} in {projectedSeason} · reliability{' '}
        <Reliability value={hitter.projection.reliability} />
      </p>
      <PinButton hitterName={hitter.name} pinned={pinned} onClick={onPinClick} />
      <ContractDetails hitter={hitter} label="Contract" />
      <SurplusBreakdown hitter={hitter} assumptions={assumptions} competitiveWindow={club.competitive_window} />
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
              Seasons {seasonRange(firstSeasonShown(latestSeason), latestSeason)} and {projectedSeason} projection
            </caption>
            <thead>
              <tr>
                <th scope="col">Season</th>
                {COUNTS_SHOWN.map(([label]) => (
                  <th scope="col" key={label}>
                    {label}
                  </th>
                ))}
                <th scope="col">wOBA</th>
              </tr>
            </thead>
            <tbody>
              {/* Only the seasons the hitter played: a hitter can be projected without having
                  played in the latest season. */}
              {[...lastSeasons(hitter, latestSeason), projected].map((line) => (
                <tr key={line.season}>
                  <th scope="row">{line.season}</th>
                  {COUNTS_SHOWN.map(([label, field]) => (
                    <td key={label}>{whole(line[field])}</td>
                  ))}
                  <td>{baseballDecimal(line.woba, 3)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <TrendChart hitter={hitter} latestSeason={latestSeason} scales={trendScales([hitter], latestSeason)} />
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
            {/* The bar is for the eye; assistive technology reads the percentile as an ordinal. */}
            <PercentileBar percentile={ranked.percentile} />
            <span className="sr-only">{ordinal(ranked.percentile)} percentile</span>
          </td>
        </>
      )
  }
}

/** A percentile drawn as a bar: a track filled to it, ending in a marker that holds the
 * number. It's hidden from assistive technology, which reads the row's percentile as text.
 *
 * The fill and the marker's ring take the percentile's step of the scale, each 3:1 or more on
 * the page. The marker is a white dot with the number in the text color, so the number reads
 * at 4.5:1 whatever the step, as Savant's white number on the step's color wouldn't. */
function PercentileBar({ percentile }: { percentile: number }) {
  // A step is chosen by the percentile, so it's painted by its variable rather than a utility
  // whose name Tailwind would have to find written out.
  const stepColor = `var(--${percentileStep(percentile).name})`
  return (
    // The bar is as tall as the marker, so the row makes room for it and markers in neighboring
    // rows never overlap. The margins leave room for the marker, which is centered on the fill's
    // end, at 0 or 100. It's data, so it prints with its colors, which a printout leaves off
    // other backgrounds.
    <span aria-hidden="true" className="mx-4 inline-flex h-8 w-32 items-center align-middle print:[print-color-adjust:exact]">
      <span className="h-2 w-full rounded-full bg-muted">
        <span
          className="relative block h-full rounded-full"
          style={{ width: `${percentile}%`, backgroundColor: stepColor }}
        >
          <span
            className="absolute top-1/2 right-0 flex size-8 translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 bg-background type-label text-foreground"
            style={{ borderColor: stepColor }}
          >
            {percentile}
          </span>
        </span>
      </span>
    </span>
  )
}
