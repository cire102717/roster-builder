import { createFileRoute } from '@tanstack/react-router'
import { baseballDecimal } from '../format.ts'
import { LOW_RELIABILITY } from '../marcel.ts'
import type { Backtest } from '../snapshot/snapshot.gen.ts'

export const Route = createFileRoute('/methodology')({
  head: () => ({ meta: [{ title: 'Methodology · roster-builder' }] }),
  component: Methodology,
})

function Methodology() {
  const { snapshot } = Route.useRouteContext()
  // Marcel projects the season after the snapshot's latest one first.
  const projected = snapshot.season + 1
  const { backtest } = snapshot
  return (
    <main>
      <h1>Methodology</h1>
      <p>How the board projects each hitter, how well that has worked, and what the projections can't tell you.</p>

      <section aria-labelledby="marcel">
        <h2 id="marcel">How Marcel projects a hitter</h2>
        <p>
          Every projection on the board is Marcel, the method Tom Tango published in{' '}
          <a href="https://tangotiger.net/archives/stud0346.shtml">The 2004 Marcels</a>. It's used as he
          published it, with the two departures set out under Limits below. It's deliberately simple, so every
          step can be explained in a sentence and checked by hand:
        </p>
        <ol>
          <li>
            <strong>The last three seasons, the latest counting most.</strong> They're weighted 5, 4 and 3, most
            recent first.
          </li>
          <li>
            <strong>Pulled toward the league average.</strong> Marcel adds 1,200 PA of league-average hitting to
            those seasons. A hitter with little history is pulled most of the way to average, and one with three
            full seasons much less.
          </li>
          <li>
            <strong>Restated in the latest season's league.</strong> Each rate is adjusted to the run environment of
            the latest season.
          </li>
          <li>
            <strong>Aged.</strong> Hitters improve until 29 and decline after it. Each rate rises 0.6% for every
            year under 29 and falls 0.3% for every year over.
          </li>
          <li>
            <strong>Playing time.</strong> Projected PA are half of last season's, plus a tenth of the season
            before's, plus 200.
          </li>
        </ol>
        <p>
          <strong>Reliability</strong> is how much of a projection rests on the hitter's own history rather than the
          league average, from 0 to 1. The board badges a reliability below {LOW_RELIABILITY.toFixed(2)}, about one
          full season of PA, as low.
        </p>
        <p>
          Marcel projects one season, {projected}. For {seasonRange(projected + 1, projected + 5)}, the board
          repeats Marcel's age adjustment each year, with PA held at {projected}'s.
        </p>
      </section>

      <section aria-labelledby="backtest">
        <h2 id="backtest">How well Marcel projects: the backtest</h2>
        {backtest ? (
          <BacktestResults backtest={backtest} />
        ) : (
          <p>The backtest scored no hitters, so Marcel hasn't been tested.</p>
        )}
      </section>

      <section aria-labelledby="limits">
        <h2 id="limits">Limits</h2>
        <ul>
          <li>
            Marcel sees only the stat line. It knows nothing of quality of contact, injuries, changes of role, parks
            or scouting reports.
          </li>
          <li>
            Every hitter ages on the same curve. A hitter with a short history, such as a rookie, is projected close
            to league average, whatever their minor-league record.
          </li>
          <li>Playing time is a formula, not a depth chart. It can't know who'll start.</li>
          {backtest && <BacktestLimits backtest={backtest} />}
          <li>
            Marcel as published leaves each season's pitchers out of its league average. Lahman hasn't published{' '}
            {snapshot.season} yet, so there's no telling who pitched, and {snapshot.season}'s league is everyone in
            Savant's batting file instead.
            {backtest && (
              <>
                {' '}
                The backtest treats {backtest.season - 1} the same way. With {backtest.season - 1}'s league from
                Lahman, as published, Marcel's error would be {wobaError(backtest.marcel_as_published)} rather than{' '}
                {wobaError(backtest.marcel)}.
              </>
            )}
          </li>
          <li>
            {seasonRange(projected + 1, projected + 5)} aren't Marcel, which projects one season, so they can't be
            backtested.
          </li>
        </ul>
      </section>
    </main>
  )
}

/** What the backtest found: its sample, and Marcel's error beside each baseline's. */
function BacktestResults({ backtest }: { backtest: Backtest }) {
  const { season, left_out: leftOut } = backtest
  const history = seasonRange(season - 3, season - 1)
  const lastRepeated = `${season - 1} repeated`
  const average = `${history} average`
  // CI's backtest gate fails any snapshot in which Marcel's error isn't the lowest.
  const lowerBy = (baseline: number) => `${Math.round((1 - backtest.marcel / baseline) * 100)}%`
  return (
    <>
      <p>
        To test Marcel, the pipeline projects {season} from {history}, as if {season} hadn't happened, and
        compares each hitter's projected wOBA with what they actually did. Two baselines, deliberately simple
        projections, are scored the same way: each hitter's {season - 1} repeated, and their {history} lines added
        together. Marcel must beat both, or CI rejects the data.
      </p>
      <p>
        The error is the root-mean-square difference between projected and actual wOBA: roughly, how far off a
        typical projection was. Lower is better.
      </p>
      <p>
        It scores the {backtest.hitters_scored} hitters with at least {backtest.min_pa} PA in {season} whom every method
        can project, each weighted by their {season} PA. Left out, though they had at least {backtest.min_pa} PA:{' '}
        {leftOut.no_seasons_before} with no season in {history}, and {leftOut.no_last_season} with none in{' '}
        {season - 1}.
      </p>
      <p>
        Marcel's error is {lowerBy(backtest.last_season_repeated)} lower than {lastRepeated}'s, and{' '}
        {lowerBy(backtest.three_season_average)} lower than the {average}'s.
      </p>
      <table>
        <caption>
          Backtest: {season} projected from {history}
        </caption>
        <thead>
          <tr>
            <th scope="col">Projection</th>
            <th scope="col">Error</th>
          </tr>
        </thead>
        <tbody>
          {(
            [
              ['Marcel', backtest.marcel],
              [lastRepeated, backtest.last_season_repeated],
              [average, backtest.three_season_average],
            ] as const
          ).map(([projection, error]) => (
            <tr key={projection}>
              <th scope="row">{projection}</th>
              <td>{wobaError(error)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  )
}

/** What the backtest can't show. */
function BacktestLimits({ backtest }: { backtest: Backtest }) {
  const last = backtest.season - 1
  return (
    <>
      <li>
        The backtest covers one season, {backtest.season}. One season's luck can move every method's error.
      </li>
      <li>
        {last} repeated counts every {last} season however few its PA, and short seasons are where repeating one
        does worst.
      </li>
    </>
  )
}

/** Two seasons as baseball writes a span of them: 2023–25. */
function seasonRange(first: number, last: number): string {
  return `${first}–${String(last % 100).padStart(2, '0')}`
}

/** An error in wOBA, to four decimals and written as wOBA is: .0296. */
function wobaError(error: number): string {
  return baseballDecimal(error, 4)
}
