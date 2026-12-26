import { Fragment, type ReactNode, useId } from 'react'
import type { ClubProfile } from '../club.ts'
import { dollars, seasonSpan } from '../format.ts'
import { lastSeasonOwed, valuationOf } from '../hitter-valuation.ts'
import type { Hitter, ProjectedSeason } from '../snapshot/snapshot.gen.ts'
import {
  leaves,
  type MarketSeason,
  type OptionDecision,
  type ValuationAssumptions,
  type ValuedSeason,
} from '../valuation.ts'
import { salaryRule, statusName } from '../valuation-text.ts'
import { ScrollTable } from './scroll-table.tsx'
import { Badge } from './ui/badge.tsx'

/**
 * Value by season: merges each projected season's Projected WAR (approx.) and bar with its
 * market value, salary and surplus in 2027's dollars (or market value alone for a free agent, or
 * Projected WAR (approx.) alone when there's no contract on file). Every projected season appears
 * in the table, grouped by the club's competitive window; seasons outside the valuation horizon
 * show a dash in each money column, read as "Not valued" by assistive technology. Each valued
 * season's salary detail sits on a second line under its row across the money columns so the table
 * stays one line a season.
 */
export function ValueBySeason({
  hitter,
  assumptions,
  competitiveWindow,
}: {
  hitter: Hitter
  assumptions: ValuationAssumptions
  competitiveWindow: ClubProfile['competitive_window']
}) {
  const headingId = useId()
  const projectedSeasons = hitter.projection.seasons
  if (projectedSeasons.length === 0) return null

  const valued = valuationOf(hitter, assumptions)
  // The longest bar is the hitter's best season, or one win if none reaches it.
  const scale = Math.max(1, ...projectedSeasons.map(({ war }) => war))

  if (valued === undefined) {
    return (
      <section aria-labelledby={headingId} className="print:break-inside-avoid">
        <h3 id={headingId}>Value by season</h3>
        <ScrollTable caption="Projected WAR (approx.) by season" captionClassName="sr-only" className="w-full type-small">
          <thead>
            <tr>
              <th scope="col">Season</th>
              <th scope="col">Projected WAR (approx.)</th>
            </tr>
          </thead>
          <WindowGroups
            seasons={projectedSeasons}
            competitiveWindow={competitiveWindow}
            columns={2}
            row={(season) => (
              <tr key={season.season}>
                <th scope="row" className="whitespace-nowrap">
                  {season.season}
                </th>
                <td className="whitespace-nowrap">
                  <WarBar war={season.war} scale={scale} maxRem={4} />
                  {season.war.toFixed(1)}
                </td>
              </tr>
            )}
          />
        </ScrollTable>
      </section>
    )
  }

  if (valued.measure === 'break-even salary') {
    const bySeason = new Map<number, MarketSeason>(valued.seasons.map((season) => [season.season, season]))
    return (
      <section aria-labelledby={headingId} className="print:break-inside-avoid">
        <h3 id={headingId}>Value by season</h3>
        <ScrollTable caption="Market value by season" captionClassName="sr-only" className="w-full type-small">
          <thead>
            <tr>
              <th scope="col">Season</th>
              <th scope="col">Projected WAR (approx.)</th>
              <th scope="col">Market value</th>
            </tr>
          </thead>
          <WindowGroups
            seasons={projectedSeasons}
            competitiveWindow={competitiveWindow}
            columns={3}
            row={(season) => {
              const market = bySeason.get(season.season)
              return (
                <tr key={season.season}>
                  <th scope="row" className="whitespace-nowrap">
                    {season.season}
                  </th>
                  <td className="whitespace-nowrap">
                    <WarBar war={season.war} scale={scale} maxRem={3.5} />
                    {season.war.toFixed(1)}
                  </td>
                  {market ? <td className="whitespace-nowrap">{dollars(market.marketValue)}</td> : <NotValuedCell />}
                </tr>
              )
            }}
          />
        </ScrollTable>
      </section>
    )
  }

  const { seasons, surplusValue, teamControl } = valued
  const first = seasons[0]!.season
  const last = seasons[seasons.length - 1]!.season
  const owed = teamControl ? 'team control' : 'the contract'
  const owedThrough = lastSeasonOwed(hitter) ?? last
  const cutShort = owedThrough > last && !leaves(seasons[seasons.length - 1]!.option)
  // A contract's salaries are all sourced and team control's all estimated, so sourced is said once.
  const sourced = seasons.some(({ salary }) => salary.basis === 'sourced')
  const bySeason = new Map<number, ValuedSeason>(seasons.map((season) => [season.season, season]))

  return (
    <section aria-labelledby={headingId} className="print:break-inside-avoid">
      <h3 id={headingId}>Value by season</h3>
      {/* The lead gives the seasons valued, so this shows only when the valuation stops short. */}
      {cutShort && (
        <p className="type-small">
          Valued {seasonSpan(first, last)}, the most the valuation covers; {owed} runs through {owedThrough}
        </p>
      )}
      <ScrollTable
        caption="Surplus value by season"
        captionClassName="sr-only"
        className="w-full type-small [&_td]:px-0.5! [&_th]:px-0.5! [&_td:last-child]:pr-0! [&_th:first-child]:pl-0! [&_th:last-child]:pr-0!"
      >
        <thead>
          <tr className="[&_th]:type-label [&_th]:align-bottom [&_th]:leading-tight [&_th]:font-semibold">
            <th scope="col">Season</th>
            <th scope="col">Projected WAR (approx.)</th>
            <th scope="col">Market value</th>
            <th scope="col">
              Salary
              {sourced && (
                <>
                  {' '}
                  <Badge variant="neutral" className="h-4 px-1.5 py-0">
                    Sourced
                  </Badge>
                </>
              )}
            </th>
            <th scope="col">Surplus in {first}'s dollars</th>
          </tr>
        </thead>
        <WindowGroups
          seasons={projectedSeasons}
          competitiveWindow={competitiveWindow}
          columns={5}
          row={(season: ProjectedSeason) => {
            const detail = bySeason.get(season.season)
            if (!detail) {
              return (
                <tr key={season.season}>
                  <th scope="row" className="whitespace-nowrap">
                    {season.season}
                  </th>
                  <td className="whitespace-nowrap">
                    <WarBar war={season.war} scale={scale} maxRem={1.5} />
                    {season.war.toFixed(1)}
                  </td>
                  <NotValuedCell />
                  <NotValuedCell />
                  <NotValuedCell />
                </tr>
              )
            }
            const details = seasonDetails(detail, first)
            return (
              <Fragment key={season.season}>
                <tr className={details.length > 0 ? '[&>*]:border-b-0' : undefined}>
                  <th scope="row" className="whitespace-nowrap">
                    {season.season}
                  </th>
                  <td className="whitespace-nowrap">
                    <WarBar war={season.war} scale={scale} maxRem={1.5} />
                    {season.war.toFixed(1)}
                  </td>
                  <td className="whitespace-nowrap">{dollars(detail.marketValue)}</td>
                  <td className="whitespace-nowrap">{dollars(detail.salary.dollars)}</td>
                  <td className="whitespace-nowrap">{dollars(detail.presentValue)}</td>
                </tr>
                {details.length > 0 && (
                  <tr>
                    <td aria-hidden="true" className="sticky left-0 z-[1] bg-background pt-0 pb-1.5 print:static" />
                    <td aria-hidden="true" className="pt-0 pb-1.5" />
                    <td colSpan={3} className="pt-0 pb-1.5 text-left type-label leading-snug text-muted-foreground">
                      {details.map((part, index) => (
                        <Fragment key={index}>
                          {index > 0 && ' · '}
                          {part}
                        </Fragment>
                      ))}
                    </td>
                  </tr>
                )}
              </Fragment>
            )
          }}
        />
        <tfoot>
          <tr>
            <th scope="row" colSpan={4}>
              Total
            </th>
            <td className="font-semibold whitespace-nowrap">{dollars(surplusValue)}</td>
          </tr>
        </tfoot>
      </ScrollTable>
      {surplusValue > 0 && (
        <p className="type-small text-muted-foreground">
          Expect their team to want about this much back in a trade.
        </p>
      )}
    </section>
  )
}

/** The bar beside a season's Projected WAR (approx.), drawn in data-1 on the page. A season below
 * zero gets no bar. */
function WarBar({ war, scale, maxRem }: { war: number; scale: number; maxRem: number }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 1 1"
      preserveAspectRatio="none"
      className="mr-1 inline-block h-2 align-middle"
      style={{ width: `${(Math.max(0, war) / scale) * maxRem}rem` }}
    >
      <rect width="1" height="1" className="fill-data-1" />
    </svg>
  )
}

/** A money cell for a season outside the valuation horizon: shows a dash and reads "Not valued". */
function NotValuedCell() {
  return (
    <td className="text-muted-foreground">
      <span aria-hidden="true">—</span>
      <span className="sr-only">Not valued</span>
    </td>
  )
}

/** What the second line under a valued season's row says: an estimated salary's badge and rule, an
 * option's price or buyout and the decision on it, nothing owed, and, after 2027, its surplus in that
 * season's dollars. A sourced salary in 2027 has nothing to add. */
function seasonDetails(season: ValuedSeason, first: number): ReactNode[] {
  const { salary, status, option } = season
  const parts: ReactNode[] = []

  if (salary.basis === 'sourced') {
    if (status === 'option year') parts.push(<span key="basis">{leaves(option) ? 'Buyout' : 'Option price'}</span>)
  } else if (salary.basis === 'estimated') {
    parts.push(
      <span key="basis">
        <Badge className="align-middle">Estimated</Badge> {statusName(status)}: {salaryRule(salary)}
      </span>,
    )
  } else {
    parts.push(<span key="basis">Nothing owed</span>)
  }

  if (leaves(option)) {
    parts.push(<span key="not-counted">Market value not counted</span>)
  }
  if (option !== undefined) {
    parts.push(<span key="option">{decisionText(option, season.season)}</span>)
  }
  if (season.season !== first) {
    parts.push(
      <span key="nominal">
        {dollars(season.surplus)} in {season.season}'s dollars
      </span>,
    )
  }

  return parts
}

/** The option rule's decision on a season, and why, as a sentence: whether an option is
 * exercised, or an opt-out after the season before is taken, and any buyout that counts. */
function decisionText(decision: OptionDecision, season: number): string {
  if (decision.kind === 'opt-out') {
    return decision.optedOut
      ? `Opt-out after ${season - 1} taken: market value is above the ${season} salary. Nothing is owed.`
      : `Opt-out after ${season - 1} not taken: the ${season} salary is above market value.`
  }
  const buyout = !decision.exercised && decision.buyout > 0 ? ` The ${dollars(decision.buyout)} buyout counts.` : ''
  return `${OPTION_DECISIONS[decision.kind](decision)}${buyout}`
}

/** Each kind of option's decision, and why, without the buyout. */
const OPTION_DECISIONS: Record<Exclude<OptionDecision['kind'], 'opt-out'>, (option: OptionYearDecision) => string> = {
  club: (option) => `Club option ${clubDecision(option)}`,
  vesting: (option) => `Vesting option, counted as a club option, ${clubDecision(option)}`,
  player: ({ exercised }) =>
    exercised
      ? 'Player option exercised: the price is above market value.'
      : 'Player option declined: market value is above the price.',
  mutual: () => 'Mutual option declined: a mutual option is always declined, since both sides would have to want it.',
}

type OptionYearDecision = Exclude<OptionDecision, { kind: 'opt-out' }>

function clubDecision({ exercised, buyout }: OptionYearDecision): string {
  const cost = buyout > 0 ? 'the price minus the buyout' : 'the price'
  return exercised ? `exercised: market value is above ${cost}.` : `declined: market value is below ${cost}.`
}

/** A table's body for `seasons`, a `row` each, grouped under headings across its `columns`: the
 * seasons before the club's competitive window, those in it, and those after it. */
function WindowGroups<Season extends { season: number }>({
  seasons,
  competitiveWindow,
  columns,
  row,
}: {
  seasons: Season[]
  competitiveWindow: ClubProfile['competitive_window']
  columns: number
  row: (season: Season) => ReactNode
}) {
  return windowGroups(seasons, competitiveWindow).map(({ heading, seasons: grouped }) => (
    <tbody key={heading}>
      <tr>
        <th scope="rowgroup" colSpan={columns}>
          {heading}
        </th>
      </tr>
      {grouped.map(row)}
    </tbody>
  ))
}

/** `seasons` in groups, in order, each with its heading: those before the club's competitive
 * window, those in it, and those after it. A group with no seasons is left out. */
function windowGroups<Season extends { season: number }>(
  seasons: Season[],
  { first_season: start, last_season: end }: ClubProfile['competitive_window'],
) {
  const groups = [
    { heading: 'Before the competitive window', seasons: seasons.filter(({ season }) => season < start) },
    {
      heading: `In the competitive window, ${seasonSpan(start, end)}`,
      seasons: seasons.filter(({ season }) => season >= start && season <= end),
    },
    { heading: 'After the competitive window', seasons: seasons.filter(({ season }) => season > end) },
  ]
  return groups.filter((group) => group.seasons.length > 0)
}
