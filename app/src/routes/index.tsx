import { createFileRoute } from '@tanstack/react-router'
import { type ReactNode, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { baseballDecimal } from '../format.ts'
import { LOW_RELIABILITY } from '../marcel.ts'
import type { Hitter, HitterSeason, ProjectedSeason } from '../snapshot/snapshot.gen.ts'

export const Route = createFileRoute('/')({ component: Board })

// The counts a projection and a season line both have. A season line also has G.
const STATS = [
  ['PA', 'pa'],
  ['AB', 'ab'],
  ['R', 'r'],
  ['H', 'h'],
  ['2B', 'doubles'],
  ['3B', 'triples'],
  ['HR', 'hr'],
  ['RBI', 'rbi'],
  ['SB', 'sb'],
  ['CS', 'cs'],
  ['BB', 'bb'],
  ['SO', 'so'],
] as const satisfies ReadonlyArray<readonly [string, keyof ProjectedSeason & keyof HitterSeason]>

/** One column of the board: its header, the number it sorts by, and what its cell shows. */
interface Column {
  label: string
  value: (hitter: Hitter) => number | undefined
  cell?: (hitter: Hitter) => ReactNode
}

type View = 'projection' | 'season'

interface Sort {
  label: string
  direction: 'descending' | 'ascending'
}

function Board() {
  const { snapshot } = Route.useRouteContext()
  // Marcel projects the season after the snapshot's latest one first.
  const projectedSeason = snapshot.season + 1
  // Both views show it, so they're both ranked by it.
  const war = warColumn(projectedSeason)
  const ranking: Sort = { label: war.label, direction: 'descending' }
  const [view, setView] = useState<View>('projection')
  const [sort, setSort] = useState<Sort>(ranking)
  const columns =
    view === 'projection' ? [war, ...projectionColumns(projectedSeason)] : [war, ...seasonColumns(snapshot.season)]
  // A sort on a column the other view also has carries over to it. Otherwise the view is ranked by
  // the first projected season's Projected WAR (approx.), highest first.
  const sortColumn = columns.find((column) => column.label === sort.label)
  const [active, column] = sortColumn ? [sort, sortColumn] : [ranking, war]
  const sign = active.direction === 'descending' ? -1 : 1
  const value = (hitter: Hitter) => column.value(hitter) ?? Number.NEGATIVE_INFINITY
  const hitters = [...snapshot.hitters].sort((a, b) => sign * (value(a) - value(b)))
  // A column's first click lists the most first; the next click, the fewest.
  const sortBy = (label: string) =>
    setSort({
      label,
      direction: active.label === label && active.direction === 'descending' ? 'ascending' : 'descending',
    })
  return (
    <main>
      <h1>Acquisition board</h1>
      <fieldset>
        <legend>Show</legend>
        <label>
          <input type="radio" name="view" checked={view === 'projection'} onChange={() => setView('projection')} />{' '}
          {projectedSeason} projection
        </label>
        <label>
          <input type="radio" name="view" checked={view === 'season'} onChange={() => setView('season')} />{' '}
          {snapshot.season} season
        </label>
      </fieldset>
      <table>
        <caption>
          Hitters, {view === 'projection' ? `${projectedSeason} projection` : `${snapshot.season} season`}
        </caption>
        <thead>
          <tr>
            <th scope="col">Hitter</th>
            <th scope="col">Position</th>
            {columns.map(({ label }) => (
              <th scope="col" key={label} aria-sort={active.label === label ? active.direction : undefined}>
                <button type="button" onClick={() => sortBy(label)}>
                  {label}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {hitters.map((hitter) => (
            <tr key={hitter.mlbam_id}>
              <th scope="row">{hitter.name}</th>
              <td>{hitter.position}</td>
              {columns.map((column) => (
                <td key={column.label}>{column.cell ? column.cell(hitter) : whole(column.value(hitter))}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  )
}

/** Each hitter's Projected WAR (approx.) for `season`. Always labeled approximate (ADR-0003): it's our
 * own, not FanGraphs' or Baseball-Reference's. */
function warColumn(season: number): Column {
  const war = (hitter: Hitter) => projectedLine(hitter, season)?.war
  // The snapshot stores it to one decimal, so this only pads: 2.0.
  return { label: `${season} Projected WAR (approx.)`, value: war, cell: (hitter) => war(hitter)?.toFixed(1) }
}

/** Each hitter's projection for `season`, with its age, reliability and wOBA. */
function projectionColumns(season: number): Column[] {
  const line = (hitter: Hitter) => projectedLine(hitter, season)
  return [
    { label: 'Age', value: (hitter) => line(hitter)?.age },
    { label: 'Reliability', value: (hitter) => hitter.projection.reliability, cell: reliability },
    ...STATS.map(([label, field]): Column => ({ label, value: (hitter) => line(hitter)?.[field] })),
    wobaColumn(line),
  ]
}

function projectedLine(hitter: Hitter, season: number): ProjectedSeason | undefined {
  return hitter.projection.seasons.find((s) => s.season === season)
}

/** Each hitter's line for `season`, as it happened, with its wOBA. */
function seasonColumns(season: number): Column[] {
  const line = (hitter: Hitter) => hitter.seasons.find((s) => s.season === season)
  return [
    ...[['G', 'g'] as const, ...STATS].map(([label, field]): Column => ({
      label,
      value: (hitter) => line(hitter)?.[field],
    })),
    wobaColumn(line),
  ]
}

/** The wOBA of each hitter's `line`, shown as baseball writes it: .345. */
function wobaColumn(line: (hitter: Hitter) => { woba: number } | undefined): Column {
  const woba = (hitter: Hitter) => line(hitter)?.woba
  return {
    label: 'wOBA',
    value: woba,
    // The snapshot stores wOBA to three decimals, so this only pads and drops the zero.
    cell: (hitter) => {
      const value = woba(hitter)
      return value === undefined ? undefined : baseballDecimal(value, 3)
    },
  }
}

function reliability(hitter: Hitter): ReactNode {
  const { reliability } = hitter.projection
  return (
    <>
      {reliability.toFixed(2)}
      {reliability < LOW_RELIABILITY && (
        <>
          {' '}
          <Badge variant="caution">Low</Badge>
        </>
      )}
    </>
  )
}

/** A whole number, rounded as Tango's published projections are: a half goes to the even number. */
function whole(value: number | undefined): number | undefined {
  if (value === undefined) {
    return undefined
  }
  const nearest = Math.round(value)
  return Math.abs(value % 1) === 0.5 && nearest % 2 !== 0 ? nearest - 1 : nearest
}
