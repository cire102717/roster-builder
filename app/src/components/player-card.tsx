import { type MouseEvent, useId } from 'react'
import type { ClubProfile } from '../club.ts'
import { baseballDecimal, seasonSpan, whole } from '../format.ts'
import { COUNTS_SHOWN, firstSeasonShown, lastSeasons, projectedLine } from '../lines.ts'
import { firstProjectedSeason } from '../marcel.ts'
import { isRegular, type MetricGroup, type MetricPercentile, percentilesOf, REGULAR_MIN_PA } from '../percentiles.ts'
import type { Hitter, ProjectedSeason, Snapshot } from '../snapshot/snapshot.gen.ts'
import { shownTeam } from '../teams.ts'
import type { ValuationAssumptions } from '../valuation.ts'
import { ContactAndSwing } from './contact-and-swing.tsx'
import { ContractDetails } from './contract-details.tsx'
import { OpenBrief } from './open-brief.tsx'
import { PlayerCardPercentileBar } from './percentile-bar.tsx'
import { PinButton } from './pin-button.tsx'
import { PlayerCardLead, playerCardLeadOf } from './player-card-lead.tsx'
import { TrendChart, trendScales } from './trend-chart.tsx'
import { UpsideFlagList } from './upside-flags.tsx'
import { ValueBySeason } from './value-by-season.tsx'

/**
 * The player card: the selected hitter in detail, beside the board or under it on a narrow
 * screen. Opens with the hitter's name, team, age, Pin, a flagged hitter's Upside flags, contract
 * line, surplus-value ledger (or free-agent break-even salary, or "No contract on file") and 2027
 * block, then Profile (percentiles), a regular's Contact & swing (Statcast), Value by season
 * (merged surplus breakdown and Projected WAR by season), Contract
 * and its citations, and History (wOBA trend chart, then seasons table).
 */
export function PlayerCard({
  hitter,
  snapshot,
  club,
  assumptions,
  payrollRoom,
  pinned,
  onPinClick,
}: {
  hitter: Hitter
  snapshot: Snapshot
  /** The club the board is prepared for, whose team marker and competitive window shape the card. */
  club: ClubProfile
  /** The assumptions the lead and value table value the hitter at. */
  assumptions: ValuationAssumptions
  /** The payroll room in use, as dollars for checking payroll fit and formatted as the board shows it. */
  payrollRoom: { dollars: number; text: string }
  /** Whether the hitter is pinned to the shortlist. */
  pinned: boolean
  /** Pins the hitter, or unpins them. */
  onPinClick: (event: MouseEvent<HTMLButtonElement>) => void
}) {
  const flagsHeadingId = useId()
  const profileHeadingId = useId()
  const historyHeadingId = useId()
  const latestSeason = snapshot.season
  const projectedSeason = firstProjectedSeason(latestSeason)
  const projected = projectedLine(hitter, projectedSeason)
  const percentiles = percentilesOf(snapshot, hitter)
  const warPercentile = percentiles?.find(({ metric }) => metric.label === 'Projected WAR (approx.)')
  const profilePercentiles = percentiles?.filter(({ metric }) => metric.label !== 'Projected WAR (approx.)')
  const lead = playerCardLeadOf(hitter, assumptions, payrollRoom, projected, warPercentile)

  return (
    // Printed, it has no box around it, which a page would cut through.
    <section
      aria-label="Player card"
      className="print-card rounded-lg border p-4 print:border-0 print:p-0 [&_td]:px-1 [&_th]:px-1"
    >
      {/* The lead — name, contract line, ledger and 2027 block — never splits across printed pages. */}
      <div className="print:break-inside-avoid">
        {/* CSS Grid places Pin at the right of the name's row while keeping DOM and screen-reader
            order as name, line under it, Pin. */}
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-2">
          <h2 className="my-0">{hitter.name}</h2>
          <p className="col-start-1 mt-0.5 mb-0 type-small text-muted-foreground">
            {hitter.position} · {shownTeam(hitter, club.abbreviation)}
            {projected ? ` · age ${projected.age} in ${projectedSeason}` : ''}
          </p>
          <div className="col-start-2 row-start-1 justify-self-end">
            <PinButton hitterName={hitter.name} pinned={pinned} onClick={onPinClick} />
          </div>
        </div>
        {hitter.upside_flags.length > 0 && (
          <section aria-labelledby={flagsHeadingId}>
            <h3 id={flagsHeadingId} className="mt-1.5 mb-0 type-label text-muted-foreground">
              Upside flags
            </h3>
            <UpsideFlagList flags={hitter.upside_flags} season={latestSeason} />
          </section>
        )}
        <PlayerCardLead lead={lead} />
        <OpenBrief hitter={hitter} className="mt-0 mb-3 type-small font-semibold" />
      </div>

      {projected && profilePercentiles && (
        <section aria-labelledby={profileHeadingId} className="print:break-inside-avoid">
          <h3 id={profileHeadingId}>Profile</h3>
          <PercentileTable percentiles={profilePercentiles} line={projected} latestSeason={latestSeason} />
          {!isRegular(hitter, latestSeason) && (
            <p className="type-small text-muted-foreground">
              Not a regular: fewer than {REGULAR_MIN_PA} PA in {latestSeason}. This projection is placed among the
              regulars' projections.
            </p>
          )}
        </section>
      )}

      {hitter.statcast && isRegular(hitter, latestSeason) && <ContactAndSwing statcast={hitter.statcast} />}

      <ValueBySeason hitter={hitter} assumptions={assumptions} competitiveWindow={club.competitive_window} />

      <ContractDetails hitter={hitter} label="Contract" />

      {projected && (
        <section aria-labelledby={historyHeadingId} className="print:break-inside-avoid">
          <h3 id={historyHeadingId}>History</h3>
          <TrendChart hitter={hitter} latestSeason={latestSeason} scales={trendScales([hitter], latestSeason)} />
          <table className="mt-4 w-full">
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
        </section>
      )}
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
 * the order its first metric comes. Projected WAR (approx.) is shown in the lead instead. */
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
