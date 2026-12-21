import { DEFAULT_VALUATION } from '../assumptions.ts'
import type { ClubProfile } from '../club.ts'
import { dollars, seasonRange } from '../format.ts'
import { valuationOf } from '../hitter-valuation.ts'
import type { Hitter } from '../snapshot/snapshot.gen.ts'
import type { ValuedSeason } from '../valuation.ts'
import { Badge } from './ui/badge.tsx'

/**
 * The surplus breakdown: how a hitter's surplus value adds up, season by season through the
 * valuation horizon, at the default assumptions. Each season shows its market value with the
 * Projected WAR (approx.) behind it, its salary with the basis it rests on, and its surplus in
 * 2027's dollars, which add up to the total, then in its own.
 *
 * It's four columns, with figures that belong together sharing a cell, so it fits the player
 * card's width beside the board on a laptop. The seasons in the club's competitive window are
 * grouped under a heading that says so, as are those before and after it.
 */
export function SurplusBreakdown({
  hitter,
  competitiveWindow,
}: {
  hitter: Hitter
  competitiveWindow: ClubProfile['competitive_window']
}) {
  const valuation = valuationOf(hitter, DEFAULT_VALUATION)
  if (valuation?.measure !== 'surplus value') return null
  const { seasons, surplusValue, teamControl } = valuation
  const first = seasons[0]!.season
  const last = seasons[seasons.length - 1]!.season
  return (
    <section aria-label="Surplus breakdown">
      <h3>Surplus breakdown</h3>
      <p className="type-small">
        Valued {seasonRange(first, last)}, through the end of team control
        {teamControl?.estimated && (
          <>
            {' '}
            <Badge>Estimated</Badge>
          </>
        )}
      </p>
      <table className="type-small">
        <caption>Surplus value by season</caption>
        <thead>
          <tr>
            <th scope="col">Season</th>
            <th scope="col">Market value</th>
            <th scope="col">Salary</th>
            <th scope="col">Surplus in 2027's dollars</th>
          </tr>
        </thead>
        {windowGroups(seasons, competitiveWindow).map(({ heading, seasons: grouped }) => (
          <tbody key={heading}>
            <tr>
              <th scope="rowgroup" colSpan={4}>
                {heading}
              </th>
            </tr>
            {grouped.map((season) => (
              <tr key={season.season}>
                <th scope="row">{season.season}</th>
                <td>
                  {dollars(season.marketValue)}{' '}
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
            ))}
          </tbody>
        ))}
        <tfoot>
          <tr>
            <th scope="row" colSpan={3}>
              Total
            </th>
            <td>{dollars(surplusValue)}</td>
          </tr>
        </tfoot>
      </table>
    </section>
  )
}

/** A season's salary, badged with its basis: an estimated one states its contract status and the
 * rule it's set by. */
function SalaryCell({ season: { salary, status } }: { season: ValuedSeason }) {
  if (salary.basis !== 'estimated') return dollars(salary.dollars)
  const rule =
    salary.rule === 'minimum salary' ? 'the minimum salary' : `${salary.rule.percentOfMarketValue}% of market value`
  return (
    <>
      {dollars(salary.dollars)} <Badge>Estimated</Badge>{' '}
      <span className="block">
        {status.charAt(0).toUpperCase() + status.slice(1)}: {rule}
      </span>
    </>
  )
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
      heading: `In the competitive window, ${seasonRange(start, end)}`,
      seasons: seasons.filter(({ season }) => season >= start && season <= end),
    },
    { heading: 'After the competitive window', seasons: seasons.filter(({ season }) => season > end) },
  ]
  return groups.filter((group) => group.seasons.length > 0)
}
