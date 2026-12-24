import { createFileRoute, Link, useLocation } from '@tanstack/react-router'
import { type KeyboardEvent, type MouseEvent, type ReactNode, useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import {
  type AssumptionsInUse,
  assumptionsInUse,
  AT_DEFAULTS,
  carriedAssumptions,
  shownInUse,
  shownValue,
  withoutDefaultAssumptions,
} from '../assumptions.ts'
import {
  type BoardLink,
  type BoardSearch,
  type ContractFilter,
  FILTERS,
  ORDER,
  readLink,
  STATUS_SEARCH,
  STATUSES,
  type Status,
  statusOf,
} from '../board-link.ts'
import {
  boardColumns,
  type Column,
  listHitters,
  type NumberColumn,
  type PercentileColumn,
  SORTS,
  type ValueColumn,
} from '../board-list.ts'
import type { ClubProfile } from '../club.ts'
import { type ComparisonLink, keptForTheBoard, readComparisonLink } from '../comparison-link.ts'
import { AssumptionsPanel } from '../components/assumptions-panel.tsx'
import { ButtonChoices } from '../components/button-choices.tsx'
import { ChangedAssumptions } from '../components/changed-assumptions.tsx'
import { Citations, sourcesLabel, sourceSummary } from '../components/citation.tsx'
import { NO_CONTRACT } from '../components/contract-details.tsx'
import { LinkNotice } from '../components/link-notice.tsx'
import { measureText } from '../components/measure-text.tsx'
import { GUIDE_POSITION_LINK, NeedsGuide } from '../components/needs-guide.tsx'
import { BoardPercentileCell } from '../components/percentile-bar.tsx'
import { PinButton } from '../components/pin-button.tsx'
import { PlayerCard } from '../components/player-card.tsx'
import { Reliability } from '../components/reliability.tsx'
import { Badge } from '../components/ui/badge.tsx'
import { Button } from '../components/ui/button.tsx'
import { UpsideBadge } from '../components/upside-flags.tsx'
import { baseballDecimal, seasonSpan, whole } from '../format.ts'
import { firstProjectedSeason } from '../marcel.ts'
import { buildNeedsGuide, type NeedsGuideRow } from '../needs-guide.ts'
import { type Position, POSITIONS } from '../positions.ts'
import { listOrNone, readSharedLink, wholeNumber } from '../shared-link.ts'
import type { Hitter } from '../snapshot/snapshot.gen.ts'
import { shownTeam } from '../teams.ts'

export const Route = createFileRoute('/')({
  // Only the board's own view. What this returns replaces what the link says, so the shortlist
  // isn't read here: an ID dropped here couldn't be named in the notice. The board reads the
  // shortlist from its link as it renders (below), with the snapshot its IDs are checked against.
  validateSearch: (search: Record<string, unknown>): BoardSearch => readLink(search, SORTS).search,
  component: Board,
})

// How many hitters Page Down and Page Up move.
const PAGE = 10

function Board() {
  const { snapshot, club, pool: clubPool } = Route.useRouteContext()
  // Read from the location rather than the route's match, which updates a moment after each
  // keystroke: the search box would lose what was just typed.
  const link = useLocation({ select: (location) => location.search })
  const boardReading = readLink(link, SORTS)
  const sharedReading = readSharedLink(link, snapshot, club)
  // The comparison's choice, which the board only keeps for the way back to it. An ID that names
  // no hitter is named in the notice, as any value the board can't use is. A hitter chosen who
  // isn't on the shortlist, or after the first four, is let go without a note: the board isn't
  // comparing them.
  const comparisonReading = readComparisonLink(link, snapshot, sharedReading.search.shortlist ?? [])
  const search: BoardLink = { ...boardReading.search, ...sharedReading.search, ...comparisonReading.search }
  const ignored = [...boardReading.ignored, ...sharedReading.ignored, ...comparisonReading.ignored]
  const { q = '', position, minAge, maxAge, minPa, need, flagged, fits, all, shortlistOnly, view = 'projection' } =
    search
  const { shortlist = [], compare = [] } = search
  const inUse = assumptionsInUse(club, search)
  const { hitters, counts, atNeed, anyPosition, statusCounts, sort: sortColumn, direction } = listHitters(
    snapshot,
    clubPool,
    search,
    inUse,
  )
  const guideRows = buildNeedsGuide(snapshot, clubPool, inUse)
  const navigate = Route.useNavigate()
  // Every change to the view replaces the link, so Back leaves the board rather than undoing
  // each keystroke. It leaves the page where it is: the router would scroll it to the top, away
  // from the hitter just pinned or the board just sorted.
  const update = (changes: BoardLink) =>
    navigate({ search: withoutDefaults({ ...search, ...changes }), replace: true, resetScroll: false })
  const projectedSeason = firstProjectedSeason(snapshot.season)
  const {
    name,
    position: positionColumn,
    team,
    war,
    beforePercentiles,
    percentileGroup,
    projectionAfterPercentiles,
    seasonAfterPercentiles,
    projectionView,
    seasonView,
    sortColumn: columnFor,
  } = boardColumns(snapshot.season, inUse.valuation, snapshot)
  const afterPercentiles = view === 'projection' ? projectionAfterPercentiles : seasonAfterPercentiles
  const columns = view === 'projection' ? projectionView : seasonView
  // A link says only what differs from the default view, even when the link it came from
  // spelled a default out.
  const withoutDefaults = ({ sort, order, view: shown, ...filters }: BoardLink): BoardLink => {
    const column = columnFor(sort)
    return {
      ...withoutDefaultAssumptions(filters, club),
      sort: column.id === war.id ? undefined : column.id,
      order: order === ORDER[column.first] ? undefined : order,
      view: shown === 'projection' ? undefined : shown,
    }
  }
  // The hitter on the player card: the one chosen, or the top-ranked until someone is.
  const [chosen, setChosen] = useState<number | null>(null)
  const printing = usePrinting()
  const current = hitters.find((hitter) => hitter.mlbam_id === chosen) ?? hitters[0]
  // The board's list, on its title bar: the club's targets, all hitters or the shortlist.
  const list: List = shortlistOnly ? 'shortlist' : all ? 'all' : 'targets'
  const targetIds = new Set(clubPool.targets)
  const listSizes: Record<List, number> = {
    targets: snapshot.hitters.filter((hitter) => targetIds.has(hitter.mlbam_id)).length,
    all: snapshot.hitters.length,
    shortlist: shortlist.length,
  }
  const listSize = listSizes[list]
  const listChoices = LISTS.map((key) => ({ key, label: LIST_LABELS[key], count: listSizes[key] }))
  // Position offers the positions with hitters in the list, and the one a link chose. At a need
  // is offered with All hitters and Targets, since a flagged target can be away from a need
  // (ADR-0009), or when a link chose it. Each
  // choice counts what choosing it would list, and the chosen one what the board lists: they
  // differ only for a link with both a position and a positional need.
  const chosenPosition: string = position ?? (need ? 'need' : 'all')
  const positionChoices = [
    { key: 'all', label: 'All', count: anyPosition },
    ...((list !== 'shortlist' && clubPool.positional_needs.length > 0) || need
      ? [{ key: 'need', label: 'At a need', count: atNeed }]
      : []),
    ...POSITIONS.filter((at) => counts[at] > 0 || at === position).map((at) => ({ key: at, label: at, count: counts[at] })),
  ].map((choice) => (choice.key === chosenPosition ? { ...choice, count: hitters.length } : choice))
  // Status offers the choices with hitters, Any, and the one a link chose.
  const status = statusOf(search)
  const statusChoices = STATUSES.filter((choice) => choice === 'any' || choice === status || statusCounts[choice] > 0)
  const filterPhrases = listedFilters(search, snapshot.season, shownInUse(inUse.assumptions.payrollRoom))
  const filtered = FILTERS.some((key) => search[key] !== undefined)
  // A new filter, like a new sort, puts the new top hitter on the player card.
  const changeFilters = (changes: BoardSearch) => {
    update(changes)
    setChosen(null)
  }
  const buttons = useRef(new Map<number, HTMLButtonElement>())
  const pins = useRef(new Map<number, HTMLButtonElement>())
  const searchBox = useRef<HTMLInputElement>(null)
  const listTab = useRef<HTMLInputElement>(null)
  const assumptionsSummary = useRef<HTMLElement>(null)
  // Every assumption goes back to its default; the filters, the sort and the shortlist stay. Both
  // resets go off with what they reset, which would drop focus to the page, so it goes to the
  // panel, where the assumptions are set.
  const resetAssumptions = () => {
    update(AT_DEFAULTS)
    assumptionsSummary.current?.focus()
  }
  const isPinned = (hitter: Hitter) => shortlist.includes(hitter.mlbam_id)
  // The comparison, choosing from the shortlist, as it was left, and under the same assumptions. It
  // keeps the sort and whose lines are shown for the way back.
  const toComparison: ComparisonLink = {
    shortlist: listOrNone(shortlist),
    compare: listOrNone(compare),
    ...carriedAssumptions(search, club),
    ...keptForTheBoard(withoutDefaults(search)),
  }
  // A needs-guide position link opens the pool at that position, sorted by surplus value highest
  // first, keeping the shortlist, the view and the assumptions in use.
  const toNeed = (at: Position): BoardLink => ({
    position: at,
    sort: 'surplus-value',
    view: view === 'projection' ? undefined : view,
    shortlist: listOrNone(shortlist),
    compare: listOrNone(compare),
    ...carriedAssumptions(search, club),
  })
  // Pinning a hitter adds them to the end of the shortlist; unpinning takes them off it, and out
  // of the comparison's choice. On the Shortlist tab, unpinning takes their row away too. If
  // they're on the player card, the next hitter takes their place there, or the one before if
  // they were last. Returns whether their row went, and who's on the player card now.
  const togglePin = (hitter: Hitter) => {
    const wasPinned = isPinned(hitter)
    const nextShortlist = wasPinned
      ? shortlist.filter((id) => id !== hitter.mlbam_id)
      : [...shortlist, hitter.mlbam_id]
    update({
      shortlist: listOrNone(nextShortlist),
      compare: listOrNone(compare.filter((id) => nextShortlist.includes(id))),
    })
    const rowGone = wasPinned && shortlistOnly === true
    if (!rowGone || hitter !== current) return { rowGone, onCard: current }
    const index = hitters.indexOf(hitter)
    const onCard = hitters[index + 1] ?? hitters[index - 1]
    setChosen(onCard?.mlbam_id ?? null)
    return { rowGone, onCard }
  }
  // When a pin's row goes, focus on it goes to the pin of whoever's on the player card, or to
  // the Shortlist tab when no one's left, rather than back to the start of the page. A pin on the
  // board doesn't choose its row's hitter for the player card.
  const pinOnBoard = (hitter: Hitter) => (event: MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation()
    const hadFocus = document.activeElement === event.currentTarget
    const { rowGone, onCard } = togglePin(hitter)
    if (!rowGone || !hadFocus) return
    if (onCard) pins.current.get(onCard.mlbam_id)?.focus()
    else listTab.current?.focus()
  }
  // The player card's pin stays where it is for whoever's on the card next, and keeps focus.
  // When no one's left, the card goes, and focus moves to the Shortlist tab.
  const pinOnCard = (hitter: Hitter) => (event: MouseEvent<HTMLButtonElement>) => {
    const hadFocus = document.activeElement === event.currentTarget
    const { onCard } = togglePin(hitter)
    if (!onCard && hadFocus) listTab.current?.focus()
  }
  // Focus goes to a hitter's name on the board.
  const focusHitter = (hitter: Hitter) => buttons.current.get(hitter.mlbam_id)?.focus()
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
    focusHitter(next)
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
    // Printed, the board goes across the page, and the player card on pages of its own (styles.css).
    <main className="print-board mx-4 my-3 sm:mx-8 print:m-0">
      <h1 className="mb-1.5">Acquisition board</h1>
      <LinkNotice page="board" ignored={ignored} />
      <ChangedAssumptions changed={inUse.changed} onReset={resetAssumptions} />
      <ClubSituation
        club={club}
        guideRows={guideRows}
        projectedSeason={projectedSeason}
        payrollRoom={inUse.assumptions.payrollRoom}
        positionLink={(at) => (
          <Link
            to="/"
            search={toNeed(at)}
            replace
            resetScroll={false}
            onClick={() => setChosen(null)}
            className={GUIDE_POSITION_LINK}
          >
            {at}
          </Link>
        )}
      >
        <AssumptionsPanel
          assumptions={inUse.assumptions}
          onChange={(param, value) => update({ [param]: value })}
          onReset={resetAssumptions}
          summaryRef={assumptionsSummary}
        />
      </ClubSituation>
      {/* The seven filters, in two groups that wrap as a whole: which hitters, by name, position,
          status and upside flags, and limits, by payroll fit, age and PA. The list they filter is on the board's
          title bar. */}
      <div
        role="group"
        aria-label="Filters"
        className="mb-1.5 flex flex-wrap items-center gap-x-8 gap-y-2.5 print:hidden [&_input[type='number']]:py-0.5 [&_input[type='search']]:py-0.5 [&_select]:py-0.5"
      >
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5 max-sm:w-full">
          <label className={`${FILTER_LABEL} max-sm:w-full`}>
            Name
            <input
              ref={searchBox}
              type="search"
              aria-label="Search by name"
              className="w-32 max-sm:w-auto max-sm:min-w-0 max-sm:flex-1"
              value={q}
              onChange={(event) => changeFilters({ q: event.target.value || undefined })}
            />
          </label>
          <ButtonChoices
            legend="Position"
            name="position"
            look="joined"
            stackOnPhone
            choices={positionChoices}
            chosen={chosenPosition}
            onChoose={(key) => changeFilters(positionSearch(key))}
          />
          <label className={`${FILTER_LABEL} max-sm:w-full`}>
            Status
            {/* As wide as the choice it shows, where the browser can size it so, rather than its
                longest, so a club with three needs has its filters on one line at 1440px. */}
            <select
              className="field-sizing-content max-sm:min-w-0 max-sm:flex-1"
              value={status}
              onChange={(event) =>
                changeFilters({ contract: undefined, market: undefined, ...STATUS_SEARCH[event.target.value as Status] })
              }
            >
              {statusChoices.map((choice) => (
                <option key={choice} value={choice}>
                  {STATUS_LABELS[choice]} ({statusCounts[choice]})
                </option>
              ))}
            </select>
          </label>
          <label className="type-small max-sm:w-full">
            <input
              type="checkbox"
              checked={flagged !== undefined}
              onChange={(event) => changeFilters({ flagged: event.target.checked ? 1 : undefined })}
            />{' '}
            Flagged
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5 max-sm:w-full">
          <label className="type-small max-sm:w-full">
            <input
              type="checkbox"
              checked={fits === true}
              onChange={(event) => changeFilters({ fits: event.target.checked || undefined })}
            />{' '}
            Fits payroll room ({shownInUse(inUse.assumptions.payrollRoom)})
          </label>
          <span className={`${FILTER_LABEL} max-sm:w-full`}>
            <NumberFilter
              label={`Minimum age in ${projectedSeason}`}
              shown={`Age in ${projectedSeason}`}
              value={minAge}
              width="w-14"
              onChange={(value) => changeFilters({ minAge: value })}
            />
            <span className="font-normal">to</span>
            <NumberFilter
              label={`Maximum age in ${projectedSeason}`}
              value={maxAge}
              width="w-14"
              onChange={(value) => changeFilters({ maxAge: value })}
            />
          </span>
          <NumberFilter
            label={`Minimum ${snapshot.season} PA`}
            shown={`Minimum ${snapshot.season} PA`}
            value={minPa}
            width="w-16"
            onChange={(value) => changeFilters({ minPa: value })}
          />
        </div>
      </div>
      <div className="my-1 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <p role="status" className="m-0 type-small text-muted-foreground">
          Showing {hitters.length} of {listSize} {listNoun(list, listSize)}
          {/* A printout says what the filters are set to in its own line, below. */}
          {filterPhrases.length > 0 && <span className="print:hidden">, filtered to: {filterPhrases.join('; ')}</span>},
          sorted by {sortColumn.name}, {sortColumn.reads[direction]}.
        </p>
        {filtered && (
          <Button
            type="button"
            variant="link"
            className="h-auto p-0 type-small print:hidden"
            onClick={() => {
              changeFilters(Object.fromEntries(FILTERS.map((key) => [key, undefined])))
              // Clearing takes this button away, which would drop focus to the page.
              searchBox.current?.focus()
            }}
          >
            Clear filters
          </Button>
        )}
      </div>
      {/* A printout leaves the filters out, so it says what they're set to instead. */}
      <p className="hidden type-small text-muted-foreground print:block">
        {listing(search, snapshot.season, shownInUse(inUse.assumptions.payrollRoom))}
      </p>
      {/* Side by side on a wide screen, where the player card's column, the second Compare the
          shortlist and the card, sets the height and the board scrolls within it, so the two end on
          one line. The full entries for payroll room and the competitive window follow below both.
          On a narrow screen, the column and full entries stack under the board. Printed, the layout
          is pure block (so Chromium keeps named-page sizing for the upright card) and places the
          full entries after the board before the card's upright pages. */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_24rem] print:block">
        <div key="board" className="flex flex-col lg:min-h-96 print:block print:min-h-0">
          {/* The board's title bar: the list it shows, the shortlist's comparison, whose lines
              it shows, and the skip link past the column headers. */}
          <div className="flex flex-wrap items-end justify-between gap-x-4 border-x border-t px-2.5 print:hidden">
            <ButtonChoices
              legend="List"
              legendShown={false}
              name="list"
              look="tabs"
              choices={listChoices}
              chosen={list}
              onChoose={(key) => changeFilters(LIST_SEARCH[key])}
              chosenRef={listTab}
            />
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 py-1.5 type-small">
              {/* A new entry in the history, so Back returns to the board. */}
              <Link to="/compare" search={toComparison} className="font-semibold">
                Compare the shortlist
              </Link>
              <ButtonChoices
                legend="Show"
                name="view"
                look="joined"
                choices={[
                  { key: 'projection', label: `${projectedSeason} projection` },
                  { key: 'season', label: `${snapshot.season} season` },
                ]}
                chosen={view}
                onChoose={(key) => update({ view: key === 'projection' ? undefined : key })}
              />
              {/* The column headers come before the hitters, each a Tab stop of its own, so this
                  takes the keyboard past them to the board's one: the hitter on the player card.
                  It shows only while it has focus. Its href is for before the app has loaded. */}
              {current && (
                <a
                  href={`#${CURRENT_HITTER}`}
                  className="sr-only type-small focus:not-sr-only"
                  onClick={(event) => {
                    // Focus moves without the link changing, so Back still leaves the board.
                    event.preventDefault()
                    focusHitter(current)
                  }}
                >
                  Skip to hitters
                </a>
              )}
            </div>
          </div>
          <div className="relative min-h-0 flex-1 print:static">
            {/* Whatever takes focus is kept clear of the header and the Hitter column, which stay
                on screen as the board scrolls (WCAG 2.2, 2.4.11). Positioned, it clips the
                screen-reader text inside its cells, which would otherwise widen a phone's page to
                the board's width. */}
            <div
              ref={keepFocusClearOfPinned}
              className="relative max-h-[70vh] overflow-auto border lg:absolute lg:inset-0 lg:max-h-none print:static print:max-h-none print:overflow-visible print:border-0"
            >
              {/* Printed, it fits across the page in smaller type, with its cells closer together and
                  free to wrap, though a hitter's name never does, and nothing stays on screen as it
                  scrolls. */}
              <table className="w-full print:type-print-table print:[&_[data-slot=badge]]:h-auto print:[&_[data-slot=badge]]:px-1 print:[&_[data-slot=badge]]:py-0 print:[&_[data-slot=badge]]:type-print-table print:[&_[data-slot=badge]]:whitespace-normal print:[&_td]:px-0.5 print:[&_td]:whitespace-normal print:[&_th]:static print:[&_th]:px-0.5">
                {/* The title bar's tabs and season switch say this on screen. A printout leaves them
                    out, so it shows the caption instead. */}
                <caption className="sr-only print:not-sr-only print:py-1">
                  Hitters, {view === 'projection' ? `${projectedSeason} projection` : `${snapshot.season} season`}
                </caption>
                <colgroup>
                  <col />
                  <col className="print:hidden" />
                  <col span={2 + beforePercentiles.length} />
                </colgroup>
                <colgroup span={percentileGroup.length} />
                <colgroup span={afterPercentiles.length} />
                <thead className="sticky top-0 z-20 print:static">
                  {/* Group header above the four percentile columns. Putting every sort button in
                      the second row keeps Tab order strictly left to right across the board. */}
                  <tr>
                    <td className="sticky left-0 z-20 border-b-0 bg-muted py-0.5 print:static" />
                    <td className="border-b-0 bg-muted py-0.5 print:hidden" />
                    <td colSpan={2 + beforePercentiles.length} className="border-b-0 bg-muted py-0.5" />
                    <th
                      scope="colgroup"
                      colSpan={percentileGroup.length}
                      className="border-b border-border bg-muted py-0.5 text-center type-label font-semibold whitespace-nowrap text-muted-foreground print:type-print-table print:whitespace-normal print:text-foreground"
                    >
                      Percentile among regulars, {projectedSeason} projection
                    </th>
                    <td colSpan={afterPercentiles.length} className="border-b-0 bg-muted py-0.5" />
                  </tr>
                  <tr className="[&_th]:border-b-2 [&_th]:border-b-foreground [&_th]:align-bottom">
                    {/* The header stays on screen while the board scrolls down, and the hitter's name
                        while it scrolls across. Its column leaves little room on its right, where
                        the pins come next. */}
                    {header(name, 'sticky left-0 z-20 bg-muted pr-1 text-left print:static')}
                    {/* Named for assistive technology. The pins under it are named for what they do,
                        so the column is no wider than they are, and wOBA still shows on a laptop. */}
                    <th scope="col" className="bg-muted px-0.5 print:hidden">
                      <span className="sr-only">Shortlist</span>
                    </th>
                    {/* Short text, so less padding: it makes room for the Upside badge beside a name. */}
                    {header(positionColumn, 'bg-muted px-2')}
                    {header(team, 'bg-muted px-2')}
                    {beforePercentiles.map((column) =>
                      // Wide enough that Projected WAR (approx.) and Break-even salary take two
                      // lines even in a pool with no free agents.
                      header(
                        column,
                        column === war
                          ? 'bg-muted min-w-36 print:min-w-0'
                          : column.id === 'break-even-salary'
                            ? 'bg-muted min-w-32 print:min-w-0'
                            : 'bg-muted',
                      ),
                    )}
                    {percentileGroup.map((column) =>
                      header(
                        column,
                        column.metric === 'war' ? 'bg-muted min-w-36 print:min-w-0' : 'bg-muted',
                      ),
                    )}
                    {afterPercentiles.map((column) => header(column, 'bg-muted'))}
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
                      // Printed, their row reads like the rest: on paper it has no fill.
                      className={
                        hitter === current
                          ? 'cursor-pointer bg-primary text-primary-foreground print:bg-background print:text-foreground'
                          : 'cursor-pointer bg-background'
                      }
                    >
                      <th scope="row" className="sticky left-0 z-10 bg-inherit pr-1 whitespace-nowrap print:static">
                        <button
                          type="button"
                          id={hitter === current ? CURRENT_HITTER : undefined}
                          aria-current={hitter === current ? 'true' : undefined}
                          // One Tab stop for the board: the hitter on the player card.
                          tabIndex={hitter === current ? 0 : -1}
                          onKeyDown={moveFrom(index)}
                          ref={keptIn(buttons.current, hitter)}
                        >
                          {hitter.name}
                        </button>
                        {/* Beside the name, so the row stays one line tall: under it, fewer hitters show
                            on the first screen. */}
                        {hitter.upside_flags.length > 0 && (
                          <>
                            {' '}
                            <UpsideBadge flags={hitter.upside_flags} />
                          </>
                        )}
                      </th>
                      <td className="px-0.5 print:hidden">
                        {/* Like the names, one pin is a Tab stop: the hitter on the player card's,
                            right after their name. */}
                        <PinButton
                          hitterName={hitter.name}
                          pinned={isPinned(hitter)}
                          onClick={pinOnBoard(hitter)}
                          tabIndex={hitter === current ? 0 : -1}
                          compact
                          ref={keptIn(pins.current, hitter)}
                        />
                      </td>
                      <td className="px-2">{hitter.position}</td>
                      <td className="px-2">
                        {shownTeam(hitter, club.abbreviation)}
                        {hitter.trade_report !== null && (
                          <>
                            {' '}
                            <span className="mt-0.5 block">
                              <Badge variant="neutral">In trade talks</Badge>
                            </span>
                          </>
                        )}
                      </td>
                      {columns.map((column) => bodyCell(column, hitter, hitter === current))}
                    </tr>
                  ))}
                </tbody>
              </table>
              {hitters.length === 0 && <p className="px-4">No hitters match these filters.</p>}
            </div>
          </div>
        </div>
        {printing && (
          <ClubSituationDetails
            key="details"
            club={club}
            payrollRoom={inUse.assumptions.payrollRoom}
            className="lg:col-span-2"
          />
        )}
        <div key="card" className="min-w-0">
          {/* The board's Compare the shortlist again, for the keyboard: a reader pins hitters on
              the board, and the first is back past every column header. This one is two Tabs from
              the hitter on the player card, past their pin. It belongs to the shortlist, not the
              hitter, so it's above the card rather than in it. */}
          <p className="m-0 type-small print:hidden">
            {/* Shown only while it has focus: the one on the board's title bar shows. */}
            <Link to="/compare" search={toComparison} className="sr-only focus:not-sr-only focus:mb-2 focus:inline-block">
              Compare the shortlist
            </Link>
          </p>
          {current && (
            <PlayerCard
              hitter={current}
              snapshot={snapshot}
              club={club}
              assumptions={inUse.valuation}
              payrollRoom={{ dollars: inUse.payrollRoomDollars, text: shownInUse(inUse.assumptions.payrollRoom) }}
              pinned={isPinned(current)}
              onPinClick={pinOnCard(current)}
            />
          )}
        </div>
        {!printing && (
          <ClubSituationDetails
            key="details"
            club={club}
            payrollRoom={inUse.assumptions.payrollRoom}
            className="lg:col-span-2"
          />
        )}
      </div>
    </main>
  )
}

// Anchors for the two full entries after the board, targeted by the figures' links.
const PAYROLL_ROOM_ENTRY = 'payroll-room'
const COMPETITIVE_WINDOW_ENTRY = 'competitive-window'

/** Where the club stands: its needs guide beside its payroll room in use and competitive window
 * as prominent figures with their sources' publishers and dates, each linking to its full entry
 * after the board, with the assumptions panel (`children`) under the figures. On narrow screens,
 * the guide stacks above the figures. */
function ClubSituation({
  club,
  guideRows,
  projectedSeason,
  payrollRoom,
  positionLink,
  children,
}: {
  club: ClubProfile
  guideRows: NeedsGuideRow[]
  projectedSeason: number
  payrollRoom: AssumptionsInUse['assumptions']['payrollRoom']
  positionLink: (position: Position) => ReactNode
  children: ReactNode
}) {
  const competitiveWindow = club.competitive_window
  return (
    <section aria-labelledby="club-situation" className="mb-1.5">
      <h2 id="club-situation" className="mt-0 mb-0.5">
        Where the {club.name} stand
      </h2>
      {/* Side by side on a wide screen and on the page printed, with the guide taking the main
          width and the two figures stacked cleanly beside it, so the board's first hitters show
          on the first screen. */}
      <div className="grid items-start gap-x-5 gap-y-2.5 lg:grid-cols-[minmax(0,1fr)_16.5rem] print:grid-cols-[minmax(0,1fr)_12rem] print:gap-x-4">
        <NeedsGuide
          rows={guideRows}
          clubName={club.name}
          projectedSeason={projectedSeason}
          payrollRoomText={shownInUse(payrollRoom)}
          positionLink={positionLink}
        />
        {/* The panel goes under the two figures, beside the guide, so closed it doesn't push the
            board's hitters down. */}
        <div>
          <dl className="grid grid-cols-1 gap-x-6 gap-y-2.5 sm:grid-cols-2 lg:grid-cols-1 print:grid-cols-1">
            <div>
              <dt id="payroll-room-label" className="type-label text-muted-foreground">
                {payrollRoom.label}
              </dt>
              <dd className="mt-1">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                  <a
                    href={`#${PAYROLL_ROOM_ENTRY}`}
                    aria-describedby="payroll-room-label"
                    className="type-figure underline-offset-4 print:text-foreground print:no-underline"
                  >
                    {shownInUse(payrollRoom)}
                  </a>
                  {payrollRoom.changed && (
                    <>
                      {' '}
                      <span className="type-small">
                        <Badge>Changed</Badge>, changed from the default of {shownValue(payrollRoom)}
                      </span>
                    </>
                  )}
                </div>{' '}
                <p className="mt-1 mb-0 type-small text-muted-foreground">
                  {sourcesLabel(payrollRoom.basis.sources)}: {sourceSummary(payrollRoom.basis.sources)}.
                </p>
              </dd>
            </div>
            <div>
              <dt id="competitive-window-label" className="type-label text-muted-foreground">
                Competitive window, our reading
              </dt>
              <dd className="mt-1">
                <a
                  href={`#${COMPETITIVE_WINDOW_ENTRY}`}
                  aria-describedby="competitive-window-label"
                  className="type-figure underline-offset-4 print:text-foreground print:no-underline"
                >
                  {seasonSpan(competitiveWindow.first_season, competitiveWindow.last_season)}
                </a>{' '}
                <p className="mt-1 mb-0 type-small text-muted-foreground">
                  {sourcesLabel(competitiveWindow.sources)}: {sourceSummary(competitiveWindow.sources)}.
                </p>
              </dd>
            </div>
          </dl>
          <div className="mt-2.5">{children}</div>
        </div>
      </div>
    </section>
  )
}

/** The full entries for payroll room and the competitive window, placed after the board so their
 * reasons and full article headlines don't push the board down, and linked from the figures above.
 * Printed, they follow the board across the page before the player card's upright pages. */
function ClubSituationDetails({
  club,
  payrollRoom,
  className,
}: {
  club: ClubProfile
  payrollRoom: AssumptionsInUse['assumptions']['payrollRoom']
  className?: string
}) {
  const competitiveWindow = club.competitive_window
  return (
    <section aria-labelledby="club-situation-details" className={className}>
      <h2 id="club-situation-details" className="mt-2">
        Where the {club.name} stand, in full
      </h2>
      <h3 id={PAYROLL_ROOM_ENTRY}>{payrollRoom.label}</h3>
      <p>
        {shownInUse(payrollRoom)}
        {payrollRoom.changed && (
          <>
            {' '}
            <Badge>Changed</Badge>, changed from the default of {shownValue(payrollRoom)}
          </>
        )}
        . {payrollRoom.reason}
      </p>
      <p>
        {sourcesLabel(payrollRoom.basis.sources)}: <Citations sources={payrollRoom.basis.sources} />.
      </p>
      <h3 id={COMPETITIVE_WINDOW_ENTRY}>Competitive window</h3>
      <p>
        {seasonSpan(competitiveWindow.first_season, competitiveWindow.last_season)}, our reading of the club's public
        statements. {competitiveWindow.reason}
      </p>
      <p>
        {sourcesLabel(competitiveWindow.sources)}: <Citations sources={competitiveWindow.sources} />.
      </p>
    </section>
  )
}

/** Whether the browser is laying out the page to print, updated synchronously on print media
 * changes and before/after printing so the board's full entries move before the player card while
 * keeping pure block layout for Chromium's named-page sizing. */
function usePrinting(): boolean {
  const [printing, setPrinting] = useState(false)
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const media = window.matchMedia('print')
    const sync = (matches: boolean) => flushSync(() => setPrinting(matches))
    if (media.matches) setPrinting(true)
    const onMediaChange = (event: MediaQueryListEvent) => sync(event.matches)
    const onBeforePrint = () => sync(true)
    const onAfterPrint = () => sync(false)
    media.addEventListener('change', onMediaChange)
    window.addEventListener('beforeprint', onBeforePrint)
    window.addEventListener('afterprint', onAfterPrint)
    return () => {
      media.removeEventListener('change', onMediaChange)
      window.removeEventListener('beforeprint', onBeforePrint)
      window.removeEventListener('afterprint', onAfterPrint)
    }
  }, [])
  return printing
}

/** A ref that keeps `hitter`'s entry in `elements` as the element it's on, while that's on the
 * page, so focus can be moved to it. */
function keptIn(elements: Map<number, HTMLButtonElement>, hitter: Hitter) {
  return (element: HTMLButtonElement | null) => {
    if (element) elements.set(hitter.mlbam_id, element)
    else elements.delete(hitter.mlbam_id)
  }
}

// The id of the board's one Tab stop, the hitter on the player card, which Skip to hitters leads to.
const CURRENT_HITTER = 'current-hitter'

// A filter's label sits inline beside its box so the filter bar takes fewer rows.
const FILTER_LABEL = 'flex items-center gap-1.5 type-small font-medium'

/** The board's lists, its title bar's tabs: the club's targets, all hitters and the shortlist. */
const LISTS = ['targets', 'all', 'shortlist'] as const

type List = (typeof LISTS)[number]

/** How each list's tab reads. */
const LIST_LABELS: Record<List, string> = { targets: 'Targets', all: 'All hitters', shortlist: 'Shortlist' }

/** The link each list's tab writes: `all` or `shortlistOnly`, as links have always carried them. */
const LIST_SEARCH: Record<List, BoardSearch> = {
  targets: { all: undefined, shortlistOnly: undefined },
  all: { all: true, shortlistOnly: undefined },
  shortlist: { shortlistOnly: true, all: undefined },
}

/** What the status line calls `count` of a list's hitters. */
function listNoun(list: List, count: number): string {
  const noun = { targets: 'target', all: 'hitter', shortlist: 'pinned hitter' }[list]
  return count === 1 ? noun : `${noun}s`
}

/** The link a Position choice writes: All, At a need, or one position. A positional need is one of
 * Position's choices, so choosing a position turns it off. */
function positionSearch(key: string): BoardSearch {
  if (key === 'all') return { position: undefined, need: undefined }
  if (key === 'need') return { position: undefined, need: true }
  return { position: key as Position, need: undefined }
}

/** How the Status control names each of its choices. */
const STATUS_LABELS: Record<Status, string> = {
  any: 'Any',
  market: 'Free agents & in trade talks',
  'free-agent': 'Free agents',
  'in-trade-talks': 'In trade talks',
  'under-contract': 'Under contract',
}

/** Which hitters the board lists, for a printout, which leaves out the filters that choose them:
 * the pool, all hitters or the shortlist, then each filter set, or that none is. */
function listing(link: BoardLink, latestSeason: number, payrollRoom: string): string {
  const filters = listedFilters(link, latestSeason, payrollRoom)
  const listed = link.shortlistOnly ? 'the shortlist' : link.all ? 'all hitters' : 'the pool'
  return filters.length === 0
    ? `Listing ${listed}, with no filters.`
    : `Listing ${listed}, filtered to: ${filters.join('; ')}.`
}

/** Each filter set in `link`, as the printout and the status line both name it. */
function listedFilters(link: BoardLink, latestSeason: number, payrollRoom: string): string[] {
  const facts = { latestSeason, projectedSeason: firstProjectedSeason(latestSeason), payrollRoom }
  return Object.values(LISTED_FILTERS)
    .map((phrase) => phrase(link, facts))
    .filter((filter) => filter !== undefined)
}

/**
 * How a printout names each filter while it's set, in the order a reader would weigh them, and
 * nothing while it's off. Each filter has one, or the typecheck fails, so none drops out of a
 * printout. The list isn't among them: it says which hitters the rest filter. The two ages read as
 * one range when both are set, and the contract and market filters as the one Status choice in
 * trade talks.
 */
const LISTED_FILTERS: Record<
  (typeof FILTERS)[number],
  (link: BoardLink, facts: { latestSeason: number; projectedSeason: number; payrollRoom: string }) => string | undefined
> = {
  position: ({ position }) => position,
  need: ({ need }) => (need ? 'at a positional need' : undefined),
  flagged: ({ flagged }) => (flagged ? 'upside flag' : undefined),
  minAge: ({ minAge, maxAge }, { projectedSeason }) => {
    if (minAge === undefined) return undefined
    return maxAge === undefined ? `age ${minAge} or older in ${projectedSeason}` : `ages ${minAge} to ${maxAge} in ${projectedSeason}`
  },
  maxAge: ({ minAge, maxAge }, { projectedSeason }) =>
    maxAge === undefined || minAge !== undefined ? undefined : `age ${maxAge} or younger in ${projectedSeason}`,
  minPa: ({ minPa }, { latestSeason }) => (minPa === undefined ? undefined : `at least ${minPa} PA in ${latestSeason}`),
  contract: (link) => {
    if (statusOf(link) === 'in-trade-talks') return 'in trade talks'
    return link.contract ? LISTED_CONTRACTS[link.contract] : undefined
  },
  market: (link) => (link.market && statusOf(link) !== 'in-trade-talks' ? 'free agents & in trade talks' : undefined),
  fits: ({ fits }, { payrollRoom }) => (fits ? `fits payroll room (${payrollRoom})` : undefined),
  q: ({ q }) => (q ? `names matching "${q}"` : undefined),
}

/** How a printout names the hitters each of the contract filter's choices lists. */
const LISTED_CONTRACTS: Record<ContractFilter, string> = {
  'free-agent': 'free agents',
  'under-contract': 'hitters under contract',
}

/** A box for a filter that takes a whole number, empty while the filter is off. `label` names it;
 * `shown` is the label beside it, if it has one, which can be shorter. */
function NumberFilter({
  label,
  shown,
  value,
  width = 'w-24',
  onChange,
}: {
  label: string
  shown?: string
  value: number | undefined
  width?: string
  onChange: (value: number | undefined) => void
}) {
  const box = (
    <input
      type="number"
      inputMode="numeric"
      min={0}
      step={1}
      aria-label={shown === undefined || shown !== label ? label : undefined}
      className={width}
      value={value ?? ''}
      onChange={(event) => onChange(typedNumber(event.target.value, value))}
    />
  )
  return shown === undefined ? (
    box
  ) : (
    <label className={FILTER_LABEL}>
      {shown}
      {box}
    </label>
  )
}

/** A number box's new value: none when it's emptied, and what it had when what's typed isn't a
 * whole number. */
function typedNumber(text: string, was: number | undefined) {
  return text === '' ? undefined : (wholeNumber(text) ?? was)
}

/** Keeps focus on the board clear of its header and its Hitter column, which both stay on
 * screen as it scrolls (WCAG 2.2, 2.4.11).
 * - **The header.** The board's top scroll padding is kept as tall as the header, so a hitter
 *   scrolled into view by focus lands below it. The header's height depends on the font, which
 *   differs by platform, and on any spacing the reader adds to text, so it's measured rather
 *   than set.
 * - **The Hitter column.** A column header that takes keyboard focus is scrolled sideways just
 *   clear of the Hitter column's header. The browser scrolls a focused element into view only
 *   when too little of it shows, and a header under the Hitter column counts as showing, so
 *   scroll padding can't do it. Focus from a click is left alone, so the header never moves
 *   out from under the pointer before the click lands. */
function keepFocusClearOfPinned(board: HTMLDivElement | null) {
  const header = board?.querySelector('thead')
  const hitterHeader = header?.querySelector('tr:last-child th')
  if (!board || !header || !hitterHeader) return
  const observer = new ResizeObserver(() => {
    board.style.scrollPaddingTop = `${header.getBoundingClientRect().height}px`
  })
  observer.observe(header)
  const scrollClearOfHitterColumn = ({ target }: FocusEvent) => {
    if (!(target instanceof Element) || !target.matches(':focus-visible')) return
    const columnHeader = target.closest('th')
    if (!columnHeader || !header.contains(columnHeader) || columnHeader === hitterHeader) return
    const under = hitterHeader.getBoundingClientRect().right - columnHeader.getBoundingClientRect().left
    if (under > 0) board.scrollLeft -= under
  }
  board.addEventListener('focusin', scrollClearOfHitterColumn)
  return () => {
    observer.disconnect()
    board.removeEventListener('focusin', scrollClearOfHitterColumn)
  }
}

/** `hitter`'s cell in a view's `column`, if it has one of its own: a hitter with no contract has
 * one cell across both value columns. */
function bodyCell(column: NumberColumn | ValueColumn | PercentileColumn, hitter: Hitter, highlighted: boolean): ReactNode {
  if (column.kind === 'percentile') {
    return (
      <td key={column.id} className="whitespace-nowrap print:whitespace-normal">
        <BoardPercentileCell result={column.percentile(hitter)} highlighted={highlighted} />
      </td>
    )
  }
  if (!('valuation' in column)) return <td key={column.id}>{cell(column, hitter)}</td>
  const valuation = column.valuation(hitter)
  if (valuation === undefined) {
    // Rather than a blank or a zero in each. The surplus value column comes first, so its cell
    // spans the break-even salary's.
    return column.kind === 'surplus value' ? (
      <td key={column.id} colSpan={2} className="whitespace-nowrap">
        {NO_CONTRACT}
      </td>
    ) : null
  }
  return (
    <td key={column.id} className="whitespace-nowrap">
      {measureText(column.kind, valuation)}
    </td>
  )
}

/** What `hitter`'s cell in a view's `column` shows: Projected WAR (approx.) to one decimal,
 * the reliability badged when it's low, wOBA as baseball writes it, and every other number
 * whole. */
function cell(column: NumberColumn, hitter: Hitter): ReactNode {
  const value = column.value(hitter)
  switch (column.kind) {
    // The snapshot stores Projected WAR (approx.) to one decimal, so this only pads: 2.0.
    case 'war':
      return value?.toFixed(1)
    case 'reliability':
      return <Reliability value={hitter.projection.reliability} />
    case 'woba':
      return woba(value)
    case 'whole':
      return whole(value)
  }
}

/** A wOBA as baseball writes it: .345. The snapshot stores it to three decimals, so this only
 * pads and drops the zero. */
function woba(value: number | undefined): string | undefined {
  return value === undefined ? undefined : baseballDecimal(value, 3)
}
