import { createFileRoute } from '@tanstack/react-router'
import { type KeyboardEvent, type ReactNode, useRef, useState } from 'react'
import { PlayerCard } from '../components/player-card.tsx'
import { Reliability } from '../components/reliability.tsx'
import { baseballDecimal, whole } from '../format.ts'
import { projectedLine, seasonLine } from '../lines.ts'
import { firstProjectedSeason } from '../marcel.ts'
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

type Direction = 'descending' | 'ascending'

/** One column of the board: its header, how it orders hitters, and what its cell shows. */
interface Column {
  /** Unique across both seasons' columns: PA is a column in each. */
  id: string
  label: string
  /** What it is, wherever it's read: "PA in the 2027 projection". */
  name: string
  /** Orders two hitters lowest, or earliest, first. */
  compare: (a: Hitter, b: Hitter) => number
  /** Which way a first click sorts it: numbers most first, names A to Z. */
  first: Direction
  /** How each way reads: "highest first". */
  reads: Record<Direction, string>
  cell: (hitter: Hitter) => ReactNode
}

type View = 'projection' | 'season'

// How many hitters Page Down and Page Up move.
const PAGE = 10

interface Sort {
  id: string
  direction: Direction
}

/** Hitters by name, as it's written: first name first. */
const NAME: Column = {
  id: 'name',
  label: 'Hitter',
  name: 'name',
  compare: (a, b) => a.name.localeCompare(b.name, 'en'),
  first: 'ascending',
  reads: { ascending: 'A to Z', descending: 'Z to A' },
  cell: (hitter) => hitter.name,
}

// Each position's number in the scorebook, catcher (2) to right field (9). The DH has none, so
// it comes last.
const SCOREBOOK: Record<Hitter['position'], number> = {
  C: 2,
  '1B': 3,
  '2B': 4,
  '3B': 5,
  SS: 6,
  LF: 7,
  CF: 8,
  RF: 9,
  DH: 10,
}

/** Hitters by position, in scorebook order. */
const POSITION: Column = {
  id: 'position',
  label: 'Position',
  name: 'position',
  compare: (a, b) => SCOREBOOK[a.position] - SCOREBOOK[b.position],
  first: 'ascending',
  reads: { ascending: 'C to DH', descending: 'DH to C' },
  cell: (hitter) => hitter.position,
}

function Board() {
  const { snapshot } = Route.useRouteContext()
  const projectedSeason = firstProjectedSeason(snapshot.season)
  // Both views show it, and the board is ranked by it until another column is chosen.
  const war = warColumn(projectedSeason)
  const projectionView = [war, ...projectionColumns(projectedSeason)]
  const seasonView = [war, ...seasonColumns(snapshot.season)]
  const [view, setView] = useState<View>('projection')
  const [sort, setSort] = useState<Sort>({ id: war.id, direction: 'descending' })
  const columns = view === 'projection' ? projectionView : seasonView
  // Switching seasons keeps the order, so the sort can be by a column the other season shows.
  const column = [NAME, POSITION, ...projectionView, ...seasonView].find(({ id }) => id === sort.id) ?? war
  const sign = sort.direction === 'ascending' ? 1 : -1
  // Ties go to the higher Projected WAR (approx.), so a position lists its best first.
  const hitters = [...snapshot.hitters].sort((a, b) => sign * column.compare(a, b) || war.compare(b, a))
  // The hitter on the player card: the one chosen, or the top-ranked until someone is.
  const [chosen, setChosen] = useState<number | null>(null)
  const current = hitters.find((hitter) => hitter.mlbam_id === chosen) ?? hitters[0]
  const buttons = useRef(new Map<number, HTMLButtonElement>())
  // The arrow keys move through the hitters, taking focus and the player card with them.
  const moveFrom = (index: number) => (event: KeyboardEvent) => {
    const rowFor: Record<string, number> = {
      ArrowDown: index + 1,
      ArrowUp: index - 1,
      PageDown: index + PAGE,
      PageUp: index - PAGE,
      Home: 0,
      End: hitters.length - 1,
    }
    const row = rowFor[event.key]
    if (row === undefined) return
    event.preventDefault()
    const next = hitters[Math.max(0, Math.min(hitters.length - 1, row))]!
    setChosen(next.mlbam_id)
    buttons.current.get(next.mlbam_id)?.focus()
  }
  // A column's first click sorts it its own way (most first, or A to Z); the next click
  // reverses it. Either way, the player card moves to the new top hitter.
  const sortBy = (next: Column) => {
    const reversed = sort.direction === 'descending' ? 'ascending' : 'descending'
    setSort({ id: next.id, direction: sort.id === next.id ? reversed : next.first })
    setChosen(null)
  }
  const header = (column: Column, className: string) => (
    <th
      scope="col"
      key={column.id}
      aria-sort={sort.id === column.id ? sort.direction : undefined}
      className={className}
    >
      <button type="button" onClick={() => sortBy(column)}>
        {column.label}
      </button>
    </th>
  )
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
      <p role="status" className="type-small text-muted-foreground">
        Sorted by {column.name}, {column.reads[sort.direction]}.
      </p>
      {/* Side by side on a wide screen, where the player card sets the height and the board
          scrolls within it, so the two end on one line. On a narrow one, the card goes under. */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="relative lg:min-h-96">
          {/* Scrolling to a focused hitter leaves room for the header, so it never hides them
              (WCAG 2.2, 2.4.11). */}
          <div
            ref={keepClearOfHeader}
            className="max-h-[70vh] overflow-auto border lg:absolute lg:inset-0 lg:max-h-none"
          >
            <table className="w-full">
              <caption>
                Hitters, {view === 'projection' ? `${projectedSeason} projection` : `${snapshot.season} season`}
              </caption>
              <thead>
                <tr>
                  {/* The header stays on screen while the board scrolls down, and the hitter's name
                      while it scrolls across. */}
                  {header(NAME, 'sticky top-0 left-0 z-20 text-left')}
                  {header(POSITION, 'sticky top-0 z-10')}
                  {columns.map((column) =>
                    // Wide enough that the long Projected WAR (approx.) header takes two lines.
                    header(column, column === war ? 'sticky top-0 z-10 min-w-36' : 'sticky top-0 z-10'),
                  )}
                </tr>
              </thead>
              <tbody>
                {hitters.map((hitter, index) => (
                  // The hitter on the player card has their row in the club color. A click anywhere
                  // in a row chooses its hitter. Their name's button is how the keyboard and screen
                  // readers reach them, and its clicks land here too.
                  <tr
                    key={hitter.mlbam_id}
                    onClick={() => setChosen(hitter.mlbam_id)}
                    className={
                      hitter === current
                        ? 'cursor-pointer bg-primary text-primary-foreground'
                        : 'cursor-pointer bg-background'
                    }
                  >
                    <th scope="row" className="sticky left-0 bg-inherit whitespace-nowrap">
                      <button
                        type="button"
                        aria-current={hitter === current ? 'true' : undefined}
                        // One Tab stop for the board: the hitter on the player card.
                        tabIndex={hitter === current ? 0 : -1}
                        onKeyDown={moveFrom(index)}
                        ref={(button) => {
                          if (button) buttons.current.set(hitter.mlbam_id, button)
                          else buttons.current.delete(hitter.mlbam_id)
                        }}
                      >
                        {hitter.name}
                      </button>
                    </th>
                    <td>{POSITION.cell(hitter)}</td>
                    {columns.map((column) => (
                      <td key={column.id}>{column.cell(hitter)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        {current && <PlayerCard hitter={current} latestSeason={snapshot.season} />}
      </div>
    </main>
  )
}

/** Keeps the board's top scroll padding as tall as its header, which stays on screen as it
 * scrolls. The header's height depends on the font, which differs by platform, and on any
 * spacing the reader adds to text, so it's measured rather than set. */
function keepClearOfHeader(board: HTMLDivElement | null) {
  const header = board?.querySelector('thead')
  if (!board || !header) return
  const observer = new ResizeObserver(() => {
    board.style.scrollPaddingTop = `${header.getBoundingClientRect().height}px`
  })
  observer.observe(header)
  return () => observer.disconnect()
}

/** A column of numbers, the most first on the first click. A hitter without one sorts as
 * the lowest. Unless it says otherwise, a cell shows its number whole. */
function numberColumn(
  column: Pick<Column, 'id' | 'label' | 'name'> & {
    value: (hitter: Hitter) => number | undefined
    cell?: (hitter: Hitter) => ReactNode
  },
): Column {
  const { value, cell = (hitter) => whole(value(hitter)), ...rest } = column
  const key = (hitter: Hitter) => value(hitter) ?? Number.NEGATIVE_INFINITY
  return {
    ...rest,
    compare: (a, b) => key(a) - key(b),
    first: 'descending',
    reads: { descending: 'highest first', ascending: 'lowest first' },
    cell,
  }
}

/** Each hitter's Projected WAR (approx.) for `season`. Always labeled approximate (ADR-0003): it's our
 * own, not FanGraphs' or Baseball-Reference's. */
function warColumn(season: number): Column {
  const war = (hitter: Hitter) => projectedLine(hitter, season)?.war
  const label = `${season} Projected WAR (approx.)`
  // The snapshot stores it to one decimal, so this only pads: 2.0.
  return numberColumn({ id: 'war', label, name: label, value: war, cell: (hitter) => war(hitter)?.toFixed(1) })
}

/** Makes one view's columns, each named for its season: "PA in the 2027 projection". */
function viewColumn(view: View, season: number) {
  return (label: string, value: (hitter: Hitter) => number | undefined, cell?: (hitter: Hitter) => ReactNode) =>
    numberColumn({ id: `${view}:${label}`, label, name: `${label} in the ${season} ${view}`, value, cell })
}

/** Each hitter's projection for `season`, with its age, reliability and wOBA. */
function projectionColumns(season: number): Column[] {
  const line = (hitter: Hitter) => projectedLine(hitter, season)
  const column = viewColumn('projection', season)
  return [
    column('Age', (hitter) => line(hitter)?.age),
    column('Reliability', (hitter) => hitter.projection.reliability, (hitter) => (
      <Reliability value={hitter.projection.reliability} />
    )),
    ...STATS.map(([label, field]) => column(label, (hitter) => line(hitter)?.[field])),
    column('wOBA', (hitter) => line(hitter)?.woba, (hitter) => woba(line(hitter)?.woba)),
  ]
}

/** Each hitter's line for `season`, as it happened, with its wOBA. */
function seasonColumns(season: number): Column[] {
  const line = (hitter: Hitter) => seasonLine(hitter, season)
  const column = viewColumn('season', season)
  return [
    ...[['G', 'g'] as const, ...STATS].map(([label, field]) => column(label, (hitter) => line(hitter)?.[field])),
    column('wOBA', (hitter) => line(hitter)?.woba, (hitter) => woba(line(hitter)?.woba)),
  ]
}

/** A wOBA as baseball writes it: .345. The snapshot stores it to three decimals, so this only
 * pads and drops the zero. */
function woba(value: number | undefined): string | undefined {
  return value === undefined ? undefined : baseballDecimal(value, 3)
}
