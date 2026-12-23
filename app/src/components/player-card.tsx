import type { MouseEvent } from 'react'
import { baseballDecimal, seasonSpan, whole } from '../format.ts'
import { COUNTS_SHOWN, firstSeasonShown, lastSeasons, projectedLine } from '../lines.ts'
import { firstProjectedSeason } from '../marcel.ts'
import { isRegular, type MetricGroup, type MetricPercentile, percentilesOf, REGULAR_MIN_PA } from '../percentiles.ts'
import type { ClubProfile } from '../club.ts'
import type { Hitter, ProjectedSeason, Snapshot } from '../snapshot/snapshot.gen.ts'
import type { ValuationAssumptions } from '../valuation.ts'
import { ContractDetails } from './contract-details.tsx'
import { PlayerCardPercentileBar } from './percentile-bar.tsx'
import { PinButton } from './pin-button.tsx'
import { PlayerCardLead, playerCardLeadOf } from './player-card-lead.tsx'
import { Reliability } from './reliability.tsx'
import { SurplusBreakdown } from './surplus-breakdown.tsx'
import { TrendChart, trendScales } from './trend-chart.tsx'

/**
 * The player card: the selected hitter in detail, beside the board or under it on a narrow
 * screen. Opens with what the hitter is worth against their contract (surplus value or break-even
 * salary, and 2027 salary with its basis badge), then their pin, then their percentiles as large
 * bars, then their contract and citations, surplus breakdown, last five seasons, trend, and
 * projected WAR by season.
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
  /** The assumptions the lead and surplus breakdown value the hitter at. */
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
  const lead = playerCardLeadOf(hitter, assumptions)
  // The longest bar is the hitter's best season, or one win if none reaches it.
  const scale = Math.max(1, ...hitter.projection.seasons.map(({ war }) => war))
  return (
    // Printed, it has no box around it, which a page would cut through.
    <section
      aria-label="Player card"
      className="print-card rounded-lg border p-4 print:border-0 print:p-0 [&_td]:px-1 [&_th]:px-1 sm:[&_td]:px-2 sm:[&_th]:px-2"
    >
      <h2 className="mt-0">{hitter.name}</h2>
      <p className="type-small text-muted-foreground">
        {hitter.position} · age {projected?.age} in {projectedSeason} · reliability{' '}
        <Reliability value={hitter.projection.reliability} />
      </p>
      <PlayerCardLead lead={lead} />
      <PinButton hitterName={hitter.name} pinned={pinned} onClick={onPinClick} />
      {projected && (
        <div className="print:break-inside-avoid">
          <p className="mt-4 mb-1 type-title">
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
        </div>
      )}
      <ContractDetails hitter={hitter} label="Contract" />
      <SurplusBreakdown hitter={hitter} assumptions={assumptions} competitiveWindow={club.competitive_window} />
      {projected && (
        <>
          <table className="print:break-inside-avoid">
            <caption>
              Seasons {seasonSpan(firstSeasonShown(latestSeason), latestSeason)} and {projectedSeason} projection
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
      <table className="print:break-inside-avoid">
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
    <table className="w-full [&_td]:px-1 [&_td:last-child]:pr-0 [&_th]:px-1 [&_th:first-child]:pl-0">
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
            <PlayerCardPercentileBar percentile={ranked.percentile} />
          </td>
        </>
      )
  }
}
