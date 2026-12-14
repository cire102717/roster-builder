import { createFileRoute, Link, useLocation } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import type { BoardLink } from '../board-link.ts'
import { type ComparisonLink, type ComparisonSearch, MOST_COMPARED, readComparisonLink } from '../comparison-link.ts'
import { Reliability } from '../components/reliability.tsx'
import { TrendChart, trendScales } from '../components/trend-chart.tsx'
import { baseballDecimal, LIST, whole } from '../format.ts'
import { projectedLine } from '../lines.ts'
import { firstProjectedSeason } from '../marcel.ts'
import { readSharedLink } from '../shared-link.ts'
import type { Hitter, ProjectedSeason } from '../snapshot/snapshot.gen.ts'

export const Route = createFileRoute('/compare')({
  // The comparison reads its link as it renders, with the snapshot its IDs are checked against.
  validateSearch: (): ComparisonSearch => ({}),
  component: Comparison,
})

function Comparison() {
  const { snapshot } = Route.useRouteContext()
  const link = useLocation({ select: (location) => location.search })
  const sharedReading = readSharedLink(link, snapshot)
  const { shortlist = [] } = sharedReading.search
  const comparisonReading = readComparisonLink(link, shortlist)
  const { compare = [] } = comparisonReading.search
  const ignored = [...sharedReading.ignored, ...comparisonReading.ignored]
  const { leftOut } = comparisonReading
  const navigate = Route.useNavigate()
  const hitterWith = (id: number) => snapshot.hitters.find((hitter) => hitter.mlbam_id === id)!
  const pinned = shortlist.map(hitterWith)
  const compared = compare.map(hitterWith)
  const projectedSeason = firstProjectedSeason(snapshot.season)
  // The board, listing only the shortlist.
  const backToShortlist: BoardLink = { shortlist, shortlistOnly: true }
  const choose = (hitter: Hitter, chosen: boolean) => {
    const next = chosen ? [...compare, hitter.mlbam_id] : compare.filter((id) => id !== hitter.mlbam_id)
    const search: ComparisonLink = { shortlist, compare: next.length > 0 ? next : undefined }
    navigate({ search, replace: true })
  }
  return (
    <main>
      <h1>Comparison</h1>
      {pinned.length > 0 && (
        <p>
          <Link to="/" search={backToShortlist}>
            Back to the shortlist
          </Link>
        </p>
      )}
      {(ignored.length > 0 || leftOut.length > 0) && (
        <div
          role="alert"
          className="rounded-md bg-caution px-4 py-2 text-caution-foreground [&_code]:bg-inherit [&_code]:px-0 [&_p]:my-0"
        >
          {ignored.length > 0 && (
            <p>
              This link had values the comparison can't use, so it's ignored them:{' '}
              {LIST.formatToParts(ignored).map((part, i) =>
                part.type === 'element' ? <code key={i}>{part.value}</code> : part.value,
              )}
              .
            </p>
          )}
          {leftOut.length > 0 && (
            <p>
              This link chose more than four hitters, and a comparison takes at most four, so it left out{' '}
              {LIST.format(leftOut.map((id) => hitterWith(id).name))}.
            </p>
          )}
        </div>
      )}
      {pinned.length > 0 && (
        <fieldset className="flex-wrap">
          <legend>Choose two to four hitters from the shortlist</legend>
          {pinned.map((hitter) => (
            <label key={hitter.mlbam_id}>
              <input
                type="checkbox"
                checked={compare.includes(hitter.mlbam_id)}
                disabled={compare.length >= MOST_COMPARED && !compare.includes(hitter.mlbam_id)}
                onChange={(event) => choose(hitter, event.target.checked)}
              />{' '}
              {hitter.name}
            </label>
          ))}
        </fieldset>
      )}
      <p role="status">
        {pinned.length === 0 ? (
          <>
            No hitters are pinned to the shortlist. Pin two to four on <Link to="/">the board</Link> to compare them.
          </>
        ) : (
          stillToChoose(compared.length)
        )}
      </p>
      {compared.length >= 2 && (
        <>
        <table>
          <caption>{projectedSeason} projection</caption>
          <thead>
            <tr>
              <td />
              {compared.map((hitter) => (
                <th scope="col" key={hitter.mlbam_id}>
                  {hitter.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows(projectedSeason).map(([label, value]) => (
              <tr key={label}>
                <th scope="row">{label}</th>
                {compared.map((hitter) => (
                  <td key={hitter.mlbam_id}>{value(hitter, projectedLine(hitter, projectedSeason))}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <Trends hitters={compared} latestSeason={snapshot.season} />
        </>
      )}
    </main>
  )
}

/** What the comparison needs before it can be drawn, with `chosen` hitters chosen: nothing, once it has two. */
function stillToChoose(chosen: number): string {
  if (chosen === 0) return 'Choose two hitters to compare.'
  if (chosen === 1) return 'Choose one more hitter to compare.'
  return ''
}

/** Each hitter's trend, side by side, all drawn on one set of scales so their differences are
 * honest. */
function Trends({ hitters, latestSeason }: { hitters: Hitter[]; latestSeason: number }) {
  const scales = trendScales(hitters, latestSeason)
  return (
    <section aria-labelledby="trends">
      <h2 id="trends">Trends</h2>
      {/* Side by side as the screen allows: two to a row on a tablet, all four on a wide screen. */}
      <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-4">
        {hitters.map((hitter) => (
          <div key={hitter.mlbam_id}>
            <h3>{hitter.name}</h3>
            <TrendChart hitter={hitter} latestSeason={latestSeason} scales={scales} />
          </div>
        ))}
      </div>
    </section>
  )
}

/** The comparison's rows: what each hitter's projection of `projectedSeason` says. */
function rows(
  projectedSeason: number,
): ReadonlyArray<readonly [string, (hitter: Hitter, line: ProjectedSeason | undefined) => ReactNode]> {
  return [
    ['Position', (hitter) => hitter.position],
    [`Age in ${projectedSeason}`, (_, line) => line?.age],
    ['Projected WAR (approx.)', (_, line) => line?.war.toFixed(1)],
    ['Reliability', (hitter) => <Reliability value={hitter.projection.reliability} />],
    ['PA', (_, line) => whole(line?.pa)],
    ['HR', (_, line) => whole(line?.hr)],
    ['SB', (_, line) => whole(line?.sb)],
    ['BB', (_, line) => whole(line?.bb)],
    ['SO', (_, line) => whole(line?.so)],
    ['wOBA', (_, line) => line && baseballDecimal(line.woba, 3)],
  ]
}
