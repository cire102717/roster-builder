import type { ReactNode } from 'react'
import type { ClubProfile } from '../club.ts'
import { dollars, seasonSpan, years } from '../format.ts'
import { lastSeasonOwed, valuationOf } from '../hitter-valuation.ts'
import type { Hitter } from '../snapshot/snapshot.gen.ts'
import {
  leaves,
  type OptionDecision,
  type Valuation,
  type ValuationAssumptions,
  type ValuedSeason,
} from '../valuation.ts'
import { salaryRule, statusName, WHAT_A_TRADE_COSTS } from '../valuation-text.ts'
import { Citations } from './citation.tsx'
import { Badge } from './ui/badge.tsx'

/**
 * The surplus breakdown: how a hitter's surplus value adds up, season by season through the
 * valuation horizon, at the assumptions in use. Each season shows its market value with the
 * Projected WAR (approx.) behind it, its salary with the basis it rests on, and its surplus in
 * 2027's dollars, which add up to the total, then in its own.
 *
 * It's four columns, with figures that belong together sharing a cell, so it fits the player
 * card's width beside the board on a laptop. The seasons in the club's competitive window are
 * grouped under a heading that says so, as are those before and after it.
 *
 * Each option's decision follows, with why, and then the reports the sourced figures are taken
 * from. A contract row's reports cover the whole contract, so they're cited once, in full, rather
 * than in each season's cell.
 *
 * A free agent has no surplus value, so their break-even salary takes its place, after each
 * season's market value over the assumed contract length. A hitter with no contract has neither.
 */
export function SurplusBreakdown({
  hitter,
  assumptions,
  competitiveWindow,
}: {
  hitter: Hitter
  assumptions: ValuationAssumptions
  competitiveWindow: ClubProfile['competitive_window']
}) {
  const valuation = valuationOf(hitter, assumptions)
  if (valuation === undefined) return null
  if (valuation.measure === 'break-even salary') {
    return <BreakEvenBreakdown valuation={valuation} competitiveWindow={competitiveWindow} />
  }
  const { seasons, surplusValue, teamControl } = valuation
  const first = seasons[0]!.season
  const last = seasons[seasons.length - 1]!.season
  const terms = hitter.contract?.terms
  const decided = seasons.filter((season) => season.option !== undefined)
  const owed = teamControl ? 'team control' : 'the contract'
  // What's owed runs past the horizon when it stops at six seasons with the hitter still playing,
  // rather than at a season he leaves.
  const owedThrough = lastSeasonOwed(hitter) ?? last
  const cutShort = owedThrough > last && !leaves(seasons[seasons.length - 1]!.option)
  return (
    <section aria-label="Surplus breakdown" className="print:break-inside-avoid">
      <h3>Surplus breakdown</h3>
      <p className="type-small">
        Valued {seasonSpan(first, last)},{' '}
        {cutShort ? `the most the valuation covers; ${owed} runs through ${owedThrough}` : `through the end of ${owed}`}
        {teamControl?.estimated && (
          <>
            {' '}
            <Badge>Estimated</Badge>
          </>
        )}
      </p>
      <p className="type-small text-muted-foreground">{WHAT_A_TRADE_COSTS}</p>
      <table className="type-small">
        <caption>Surplus value by season</caption>
        <thead>
          <tr>
            <th scope="col">Season</th>
            <th scope="col">Market value</th>
            <th scope="col">Salary</th>
            <th scope="col">Surplus in {first}'s dollars</th>
          </tr>
        </thead>
        <WindowGroups
          seasons={seasons}
          competitiveWindow={competitiveWindow}
          columns={4}
          row={(season) => (
            <tr key={season.season}>
              <th scope="row">{season.season}</th>
              <td>
                {dollars(season.marketValue)}
                {/* He doesn't play it, so its market value only decides the option. */}
                {leaves(season.option) && ', not counted'}{' '}
                <span className="block text-muted-foreground">{season.war.toFixed(1)} Projected WAR (approx.)</span>
              </td>
              <td>
                <SalaryCell season={season} />
              </td>
              <td>
                {dollars(season.presentValue)}
                {/* In 2027, its own dollars are 2027's. */}
                {season.season !== first && (
                  <>
                    {' '}
                    <span className="block text-muted-foreground">
                      {dollars(season.surplus)} in {season.season}'s dollars
                    </span>
                  </>
                )}
              </td>
            </tr>
          )}
        />
        <tfoot>
          <tr>
            <th scope="row" colSpan={3}>
              Total
            </th>
            <td>{dollars(surplusValue)}</td>
          </tr>
        </tfoot>
      </table>
      {decided.length > 0 && (
        <ul aria-label="Options" className="type-small">
          {decided.map(({ season, option }) => (
            <li key={season}>
              {season}: {decisionText(option!, season)}
            </li>
          ))}
        </ul>
      )}
      {terms?.kind === 'guaranteed contract' && (
        <p className="type-small">
          Sourced figures are from <Citations sources={terms.sources} />.
        </p>
      )}
    </section>
  )
}

/** A free agent's market value for each season of the assumed contract length, in the club's
 * competitive window or not, then their break-even salary over it: said plainly when it's below
 * the minimum salary, so it's never read as an offer. */
function BreakEvenBreakdown({
  valuation: { contractLength, seasons, breakEven },
  competitiveWindow,
}: {
  valuation: Extract<Valuation, { measure: 'break-even salary' }>
  competitiveWindow: ClubProfile['competitive_window']
}) {
  return (
    <section aria-label="Break-even salary" className="print:break-inside-avoid">
      <h3>Break-even salary</h3>
      <table className="type-small">
        <caption>Market value by season</caption>
        <thead>
          <tr>
            <th scope="col">Season</th>
            <th scope="col">Projected WAR (approx.)</th>
            <th scope="col">Market value</th>
          </tr>
        </thead>
        <WindowGroups
          seasons={seasons}
          competitiveWindow={competitiveWindow}
          columns={3}
          row={({ season, war, marketValue }) => (
            <tr key={season}>
              <th scope="row">{season}</th>
              <td>{war.toFixed(1)}</td>
              <td>{dollars(marketValue)}</td>
            </tr>
          )}
        />
      </table>
      <p className="type-small">
        Break-even salary over {years(contractLength)}:{' '}
        {breakEven === 'below the minimum salary'
          ? 'below the minimum salary'
          : `up to ${dollars(breakEven.dollars)} a year`}
        .
      </p>
    </section>
  )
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

/** Each kind of option's decision, and why, without the buyout. A club exercises its option when
 * market value is above the price less the buyout, which it owes either way. */
const OPTION_DECISIONS: Record<Exclude<OptionDecision['kind'], 'opt-out'>, (option: OptionYearDecision) => string> = {
  club: (option) => `Club option ${clubDecision(option)}`,
  vesting: (option) => `Vesting option, counted as a club option, ${clubDecision(option)}`,
  player: ({ exercised }) =>
    exercised
      ? 'Player option exercised: the price is above market value.'
      : 'Player option declined: market value is above the price.',
  mutual: () => 'Mutual option declined: a mutual option is always declined, since both sides would have to want it.',
}

/** The decision on an option year, rather than on an opt-out. */
type OptionYearDecision = Exclude<OptionDecision, { kind: 'opt-out' }>

/** A club option's decision, and why: the price less the buyout, or the price when there's none. */
function clubDecision({ exercised, buyout }: OptionYearDecision): string {
  const cost = buyout > 0 ? 'the price minus the buyout' : 'the price'
  return exercised ? `exercised: market value is above ${cost}.` : `declined: market value is below ${cost}.`
}

/** A season's salary, badged with its basis: an estimated one states its contract status and the
 * rule it's set by. */
function SalaryCell({ season }: { season: ValuedSeason }) {
  const { salary, status } = season
  if (salary.basis === 'sourced') {
    return (
      <>
        {dollars(salary.dollars)} <Badge variant="neutral">Sourced</Badge>
        {/* An option year is paid the option's price, or only its buyout when it's declined. */}
        {status === 'option year' && (
          <>
            {' '}
            <span className="block">{leaves(season.option) ? 'Buyout' : 'Option price'}</span>
          </>
        )}
      </>
    )
  }
  if (salary.basis === 'nothing owed') return 'Nothing owed'
  return (
    <>
      {dollars(salary.dollars)} <Badge>Estimated</Badge>{' '}
      <span className="block">
        {statusName(status)}: {salaryRule(salary)}
      </span>
    </>
  )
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
