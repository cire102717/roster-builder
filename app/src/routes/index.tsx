import { createFileRoute, useLocation } from '@tanstack/react-router'
import { type KeyboardEvent, type ReactNode, useRef, useState } from 'react'
import {
  type BoardSearch,
  DIRECTIONS,
  type Direction,
  FILTERS,
  ORDER,
  readLink,
  type View,
  wholeNumber,
} from '../board-link.ts'
import { PlayerCard } from '../components/player-card.tsx'
import { Reliability } from '../components/reliability.tsx'
import { Button } from '../components/ui/button.tsx'
import { baseballDecimal, whole } from '../format.ts'
import { paIn, projectedLine, seasonLine } from '../lines.ts'
import { firstProjectedSeason } from '../marcel.ts'
import { matchesName } from '../name-search.ts'
import { POSITIONS, type Position, SCOREBOOK } from '../positions.ts'
import type { HitterSeason } from '../snapshot/rows.ts'
import type { Hitter, ProjectedSeason } from '../snapshot/snapshot.gen.ts'

export const Route = createFileRoute('/')({
  validateSearch: (search: Record<string, unknown>): BoardSearch => readLink(search, SORTS).search,
  component: Board,
})

/** Whether `value` is from `min` to `max`. Either can be left open; when neither is, so is
 * a missing value. */
function inRange(value: number | undefined, min: number | undefined, max: number | undefined) {
  if (min === undefined && max === undefined) return true
  return value !== undefined && value >= (min ?? value) && value <= (max ?? value)
}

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

// "a, b, and c".
const LIST = new Intl.ListFormat('en', { type: 'conjunction' })

// How many hitters Page Down and Page Up move.
const PAGE = 10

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

/** The board's columns for a snapshot of `latestSeason`: Projected WAR (approx.) for the
 * season after, which both views show and the board is ranked by until another column is
 * chosen, each view's columns, and every column it can be sorted by. */
function boardColumns(latestSeason: number) {
  const projectedSeason = firstProjectedSeason(latestSeason)
  const war = warColumn(projectedSeason)
  const projectionView = [war, ...projectionColumns(projectedSeason)]
  const seasonView = [war, ...seasonColumns(latestSeason)]
  return { war, projectionView, seasonView, sortable: [NAME, POSITION, ...projectionView, ...seasonView] }
}

/** The ids of the columns the board can be sorted by, which don't depend on the season. */
const SORTS = new Set(boardColumns(0).sortable.map(({ id }) => id))

function Board() {
  const { snapshot } = Route.useRouteContext()
  // Read from the location rather than the route's match, which updates a moment after each
  // keystroke: the search box would lose what was just typed.
  const { search, ignored } = readLink(useLocation({ select: (location) => location.search }), SORTS)
  const { q = '', position, minAge, maxAge, minPa, view = 'projection' } = search
  const navigate = Route.useNavigate()
  // Every change to the view replaces the link, so Back leaves the board rather than undoing
  // each keystroke.
  const update = (changes: BoardSearch) =>
    navigate({ search: withoutDefaults({ ...search, ...changes }), replace: true })
  const projectedSeason = firstProjectedSeason(snapshot.season)
  const { war, projectionView, seasonView, sortable } = boardColumns(snapshot.season)
  const columns = view === 'projection' ? projectionView : seasonView
  // Switching seasons keeps the order, so the sort can be by a column the other season shows.
  const columnFor = (id: string | undefined) => sortable.find((column) => column.id === id) ?? war
  const sortColumn = columnFor(search.sort)
  const direction = DIRECTIONS.find((way) => ORDER[way] === search.order) ?? sortColumn.first
  // A link says only what differs from the default view, even when the link it came from
  // spelled a default out.
  const withoutDefaults = ({ sort, order, view: shown, ...filters }: BoardSearch): BoardSearch => {
    const column = columnFor(sort)
    return {
      ...filters,
      sort: column.id === war.id ? undefined : column.id,
      order: order === ORDER[column.first] ? undefined : order,
      view: shown === 'projection' ? undefined : shown,
    }
  }
  const sign = direction === 'ascending' ? 1 : -1
  // Each position's count is of the hitters the other filters leave.
  const matching = snapshot.hitters.filter(
    (hitter) =>
      matchesName(hitter.name, q) &&
      inRange(projectedLine(hitter, projectedSeason)?.age, minAge, maxAge) &&
      inRange(paIn(hitter, snapshot.season), minPa, undefined),
  )
  // Ties go to the higher Projected WAR (approx.), so a position lists its best first.
  const hitters = matching
    .filter((hitter) => position === undefined || hitter.position === position)
    .sort((a, b) => sign * sortColumn.compare(a, b) || war.compare(b, a))
  // The hitter on the player card: the one chosen, or the top-ranked until someone is.
  const [chosen, setChosen] = useState<number | null>(null)
  const current = hitters.find((hitter) => hitter.mlbam_id === chosen) ?? hitters[0]
  const countAt = (at: Position) => matching.filter((hitter) => hitter.position === at).length
  // A new filter, like a new sort, puts the new top hitter on the player card.
  const changeFilters = (changes: BoardSearch) => {
    update(changes)
    setChosen(null)
  }
  const buttons = useRef(new Map<number, HTMLButtonElement>())
  const searchBox = useRef<HTMLInputElement>(null)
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
    const reversed = direction === 'descending' ? 'ascending' : 'descending'
    const way = next.id === sortColumn.id ? reversed : next.first
    update({ sort: next.id, order: ORDER[way] })
    setChosen(null)
  }
  const header = (column: Column, className: string) => (
    <th
      scope="col"
      key={column.id}
      aria-sort={sortColumn.id === column.id ? direction : undefined}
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
      {ignored.length > 0 && (
        <p
          role="alert"
          className="rounded-md bg-caution px-4 py-2 text-caution-foreground [&_code]:bg-inherit [&_code]:px-0"
        >
          This link had values the board can't use, so it's showing the defaults for them instead:{' '}
          {LIST.formatToParts(ignored).map((part, i) =>
            part.type === 'element' ? <code key={i}>{part.value}</code> : part.value,
          )}
          .
        </p>
      )}
      <div className="mb-4 flex flex-wrap items-end gap-x-6 gap-y-3">
        <label className={FILTER_LABEL}>
          Search by name
          <input
            ref={searchBox}
            type="search"
            className="w-56"
            value={q}
            onChange={(event) => changeFilters({ q: event.target.value || undefined })}
          />
        </label>
        <NumberFilter
          label={`Minimum age in ${projectedSeason}`}
          value={minAge}
          onChange={(value) => changeFilters({ minAge: value })}
        />
        <NumberFilter
          label={`Maximum age in ${projectedSeason}`}
          value={maxAge}
          onChange={(value) => changeFilters({ maxAge: value })}
        />
        <NumberFilter
          label={`Minimum ${snapshot.season} PA`}
          value={minPa}
          onChange={(value) => changeFilters({ minPa: value })}
        />
      </div>
      <div className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-3">
        <fieldset className="mb-0 flex-wrap">
          <legend>Position</legend>
          {[undefined, ...POSITIONS].map((option) => (
            <label key={option ?? 'All'}>
              <input
                type="radio"
                name="position"
                checked={position === option}
                onChange={() => changeFilters({ position: option })}
              />{' '}
              {option ?? 'All'} ({option === undefined ? matching.length : countAt(option)})
            </label>
          ))}
        </fieldset>
        <Button
          type="button"
          variant="outline"
          disabled={FILTERS.every((key) => search[key] === undefined)}
          onClick={() => {
            changeFilters(Object.fromEntries(FILTERS.map((key) => [key, undefined])))
            // Clearing turns this button off, which would drop focus to the page.
            searchBox.current?.focus()
          }}
        >
          Clear filters
        </Button>
      </div>
      <fieldset>
        <legend>Show</legend>
        <label>
          <input
            type="radio"
            name="view"
            checked={view === 'projection'}
            onChange={() => update({ view: undefined })}
          />{' '}
          {projectedSeason} projection
        </label>
        <label>
          <input
            type="radio"
            name="view"
            checked={view === 'season'}
            onChange={() => update({ view: 'season' })}
          />{' '}
          {snapshot.season} season
        </label>
      </fieldset>
      <p role="status" className="type-small text-muted-foreground">
        Showing {hitters.length} of {snapshot.hitters.length} {snapshot.hitters.length === 1 ? 'hitter' : 'hitters'},
        sorted by {sortColumn.name}, {sortColumn.reads[direction]}.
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
            {hitters.length === 0 && <p className="px-4">No hitters match these filters.</p>}
          </div>
        </div>
        {current && <PlayerCard hitter={current} snapshot={snapshot} />}
      </div>
    </main>
  )
}

// A filter's label sits above its box.
const FILTER_LABEL = 'flex flex-col gap-1 type-small font-medium'

/** A box for a filter that takes a whole number, empty while the filter is off. */
function NumberFilter({
  label,
  value,
  onChange,
}: {
  label: string
  value: number | undefined
  onChange: (value: number | undefined) => void
}) {
  return (
    <label className={FILTER_LABEL}>
      {label}
      <input
        type="number"
        inputMode="numeric"
        min={0}
        step={1}
        className="w-24"
        value={value ?? ''}
        onChange={(event) => onChange(typedNumber(event.target.value, value))}
      />
    </label>
  )
}

/** A number box's new value: none when it's emptied, and what it had when what's typed isn't a
 * whole number. */
function typedNumber(text: string, was: number | undefined) {
  return text === '' ? undefined : (wholeNumber(text) ?? was)
}

/** Keeps the board's top scroll padding as tall as its header, which stays on screen as it
 * scrolls. The header's height depends on the font, which differs by platform, and on any
 * spacing the reader adds to text, so it's measured rather than set. */
function keepClearOfHeader(board: HTMLDivElement | null) {
  const header = board?.querySelector('thead')
  if (!board || !header) return
  const pinned = header.querySelector('th')
  let frame = 0
  const revealSortButton = (button: EventTarget | null) => {
    if (!(button instanceof HTMLButtonElement) || !header.contains(button) ||
        !pinned || pinned.contains(button)) return
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => {
      if (document.activeElement !== button) return
      // After the browser's own focus scroll, account for the pinned column covering
      // the board. Only adjust the horizontal position and leave focus where it is.
      const visibleLeft = pinned.getBoundingClientRect().right
      const visibleRight = board.getBoundingClientRect().left + board.clientLeft + board.clientWidth
      const bounds = button.getBoundingClientRect()
      const inset = 2
      if (bounds.width > visibleRight - visibleLeft - 2 * inset) {
        board.scrollLeft += (bounds.left + bounds.right - visibleLeft - visibleRight) / 2
      } else if (bounds.left < visibleLeft + inset) {
        board.scrollLeft += bounds.left - visibleLeft - inset
      } else if (bounds.right > visibleRight - inset) {
        board.scrollLeft += bounds.right - visibleRight + inset
      }
    })
  }
  // A focused header can also become hidden when the board narrows or text grows.
  const observer = new ResizeObserver(() => {
    board.style.scrollPaddingTop = `${header.getBoundingClientRect().height}px`
    revealSortButton(document.activeElement)
  })
  observer.observe(header)
  observer.observe(board)
  if (pinned) observer.observe(pinned)
  const onFocusIn = (event: FocusEvent) => revealSortButton(event.target)
  header.addEventListener('focusin', onFocusIn)
  return () => {
    observer.disconnect()
    header.removeEventListener('focusin', onFocusIn)
    cancelAnimationFrame(frame)
  }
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
    numberColumn({
      // As a link writes it: "projection-hr".
      id: `${view}-${label.toLowerCase()}`,
      label,
      name: `${label} in the ${season} ${view}`,
      value,
      cell,
    })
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
