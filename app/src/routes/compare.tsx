import { createFileRoute, Link, useLocation } from '@tanstack/react-router'
import { type ReactNode, useRef } from 'react'
import type { BoardLink } from '../board-link.ts'
import { AT_DEFAULTS, type AssumptionsInUse, assumptionsInUse, carriedAssumptions, shownInUse } from '../assumptions.ts'
import { type ValueColumn, valueColumns } from '../board-list.ts'
import {
  type ComparisonLink,
  type ComparisonSearch,
  FEWEST_COMPARED,
  keptForTheBoard,
  MOST_COMPARED,
  readComparisonLink,
} from '../comparison-link.ts'
import { ChangedAssumptions } from '../components/changed-assumptions.tsx'
import { ContractDetails, NO_CONTRACT } from '../components/contract-details.tsx'
import { LinkNotice } from '../components/link-notice.tsx'
import { measureText } from '../components/measure-text.tsx'
import { Reliability } from '../components/reliability.tsx'
import { TrendChart, trendScales } from '../components/trend-chart.tsx'
import { Badge } from '../components/ui/badge.tsx'
import { baseballDecimal, dollars, LIST, roundedAsWritten, whole } from '../format.ts'
import { type CostIn2027, type PayrollFitReading, payrollFitReading, valuationOf } from '../hitter-valuation.ts'
import { COUNTS_SHOWN, projectedLine } from '../lines.ts'
import { firstProjectedSeason } from '../marcel.ts'
import { listOrNone, readSharedLink } from '../shared-link.ts'
import type { Hitter, ProjectedSeason } from '../snapshot/snapshot.gen.ts'
import { FIRST_SEASON_VALUED, type OptionDecision, type ValuationAssumptions } from '../valuation.ts'
import { WHAT_A_TRADE_COSTS } from '../valuation-text.ts'

export const Route = createFileRoute('/compare')({
  head: () => ({ meta: [{ title: 'Comparison · roster-builder' }] }),
  // The comparison reads its link as it renders, with the snapshot its IDs are checked against.
  validateSearch: (): ComparisonSearch => ({}),
  component: Comparison,
})

/**
 * The comparison: two to four hitters from the shortlist side by side, their projections in one table, their
 * contracts, and their trends drawn on one set of scales. The AGM chooses them from the shortlist, and the link keeps
 * the choice.
 */
function Comparison() {
  const { snapshot, club } = Route.useRouteContext()
  // Read from the location, as the board reads its own.
  const link = useLocation({ select: (location) => location.search })
  const sharedReading = readSharedLink(link, snapshot, club)
  const { shortlist = [] } = sharedReading.search
  const inUse = assumptionsInUse(club, sharedReading.search)
  const comparisonReading = readComparisonLink(link, snapshot, shortlist)
  const { compare = [] } = comparisonReading.search
  const { notPinned, leftOut } = comparisonReading
  const navigate = Route.useNavigate()
  const heading = useRef<HTMLHeadingElement>(null)
  const hitterWith = (id: number) => snapshot.hitters.find((hitter) => hitter.mlbam_id === id)!
  const namesOf = (ids: number[]) => LIST.format(ids.map((id) => hitterWith(id).name))
  const pinned = shortlist.map(hitterWith)
  const compared = compare.map(hitterWith)
  const projectedSeason = firstProjectedSeason(snapshot.season)
  const projectionRows = projectionRowsFor(projectedSeason)
  // The salary row and the total both read these.
  const readings = payrollFitReadings(compared, inUse.valuation)
  // What every link from here carries: the shortlist, the choice from it and the assumptions, so the
  // board and the comparison show the same scenario, and coming back finds the same hitters chosen; and
  // the board's sort and whose lines it showed, so going back finds the board as it was left.
  const carried: ComparisonLink = {
    shortlist: listOrNone(shortlist),
    compare: listOrNone(compare),
    ...carriedAssumptions(sharedReading.search, club),
    ...keptForTheBoard(link),
  }
  // The board, listing only the shortlist.
  const backToShortlist: BoardLink = { shortlist, shortlistOnly: true, ...carried }
  // Each choice replaces the link, so Back leaves the comparison rather than undoing each one. It
  // leaves the page where it is: the router would scroll it to the top, away from the checkbox just
  // used, which the changed assumptions above it can push down the page.
  const choose = (hitter: Hitter, chosen: boolean) => {
    const next = chosen ? [...compare, hitter.mlbam_id] : compare.filter((id) => id !== hitter.mlbam_id)
    navigate({ search: { ...carried, compare: listOrNone(next) }, replace: true, resetScroll: false })
  }
  return (
    <main>
      {/* Focus comes here when what had it goes, as the reset does. */}
      <h1 ref={heading} tabIndex={-1}>
        Comparison
      </h1>
      {pinned.length > 0 && (
        <p className="print:hidden">
          <Link to="/" search={backToShortlist}>
            Back to the shortlist
          </Link>
        </p>
      )}
      <LinkNotice
        page="comparison"
        ignored={[...sharedReading.ignored, ...comparisonReading.ignored]}
        notes={[
          ...(notPinned.length > 0
            ? [
                `This link chose hitters who aren't on the shortlist, so the comparison leaves them out: ${namesOf(notPinned)}.`,
              ]
            : []),
          ...(leftOut.length > 0
            ? [
                'This link chose more than four hitters, and a comparison takes at most four, so it leaves out ' +
                  `${namesOf(leftOut)}.`,
              ]
            : []),
        ]}
      />
      <ChangedAssumptions
        changed={inUse.changed}
        onReset={() => {
          // Only the assumptions: the shortlist and the choice from it stay. Like every change a page
          // makes to its own link, it doesn't have the router scroll the page: focus going to the
          // heading brings that into view.
          navigate({ search: { ...carried, ...AT_DEFAULTS }, replace: true, resetScroll: false })
          heading.current?.focus()
        }}
      />
      {pinned.length > 0 && (
        <fieldset className="flex-wrap print:hidden">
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
      {/* What's left to do, which has no place on paper. */}
      <p role="status" className="print:hidden">
        <NextStep pinned={shortlist} chosen={compared.length} board={carried} />
      </p>
      {compared.length >= FEWEST_COMPARED && (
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
              {projectionRows.beforeValue.map((row) => projectionRow(row, compared, projectedSeason))}
              {/* Each hitter's value comes right after Projected WAR (approx.), as on the board. */}
              <ValueRows hitters={compared} assumptions={inUse.valuation} readings={readings} />
              {projectionRows.afterValue.map((row) => projectionRow(row, compared, projectedSeason))}
            </tbody>
          </table>
          <PayrollTotal hitters={compared} readings={readings} inUse={inUse} />
          {/* Once, for the whole table, where the player card says it in each breakdown of surplus value,
              under the seasons it covers. */}
          {compared.some((hitter) => valuationOf(hitter, inUse.valuation)?.measure === 'surplus value') && (
            <p className="type-small text-muted-foreground">{WHAT_A_TRADE_COSTS}</p>
          )}
          <Contracts hitters={compared} />
          <Trends hitters={compared} latestSeason={snapshot.season} />
        </>
      )}
    </main>
  )
}

/**
 * What the AGM needs to do before the comparison can be drawn, with `pinned` on the shortlist and `chosen` hitters
 * chosen from it: pin some on `board`, the whole board's link, or choose some here. Nothing, once two are chosen.
 */
function NextStep({ pinned, chosen, board }: { pinned: number[]; chosen: number; board: BoardLink }) {
  if (pinned.length === 0) {
    return (
      <>
        No hitters are pinned to the shortlist. Pin them on{' '}
        <Link to="/" search={board}>
          the board
        </Link>
        , then choose two to four here.
      </>
    )
  }
  if (pinned.length < FEWEST_COMPARED) {
    return (
      <>
        Only one hitter is pinned to the shortlist. Pin at least one more on{' '}
        <Link to="/" search={board}>
          the board
        </Link>{' '}
        to compare.
      </>
    )
  }
  if (chosen === 0) return 'Choose two hitters to compare.'
  if (chosen < FEWEST_COMPARED) return 'Choose one more hitter to compare.'
  return null
}

/** What payroll fit reads for each of `hitters` with a contract, at `assumptions`, by their ID. A hitter with no
 * contract has nothing for it to read. */
function payrollFitReadings(hitters: Hitter[], assumptions: ValuationAssumptions): Map<number, PayrollFitReading> {
  return new Map(
    hitters.flatMap((hitter) => {
      const valued = valuationOf(hitter, assumptions)
      return valued ? [[hitter.mlbam_id, payrollFitReading(valued, assumptions)] as const] : []
    }),
  )
}

/** What `hitters`' 2027 salaries would come to if the club acquired them all, as payroll fit counts each from its
 * `readings`, against the payroll room in use: split by what they rest on, leaving out and naming those without one. */
function PayrollTotal({
  hitters,
  readings,
  inUse,
}: {
  hitters: Hitter[]
  readings: Map<number, PayrollFitReading>
  inUse: AssumptionsInUse
}) {
  const costs: CostIn2027[] = []
  const leftOut: string[] = []
  for (const hitter of hitters) {
    const reading = readings.get(hitter.mlbam_id)
    if (reading !== undefined && 'cost' in reading) costs.push(reading.cost)
    else leftOut.push(hitter.name)
  }
  if (costs.length === 0) return null
  const total = sumOf(costs)
  const parts = Object.entries(BASES).flatMap(([basis, { inTotal }]) => {
    const resting = costs.filter((cost) => cost.basis === basis)
    return resting.length > 0 ? [{ dollars: sumOf(resting), inTotal }] : []
  })
  const split =
    parts.length === 1
      ? `all ${parts[0]!.inTotal}`
      : parts.map((part) => `${dollars(part.dollars)} ${part.inTotal}`).join(', ')
  const payrollRoom = `its payroll room of ${shownInUse(inUse.assumptions.payrollRoom)}`
  // Less than nothing when the total is over payroll room.
  const underBy = inUse.payrollRoomDollars - total
  const againstPayrollRoom =
    underBy === 0
      ? `exactly ${payrollRoom}`
      : `${dollars(Math.abs(underBy))} ${underBy < 0 ? 'over' : 'under'} ${payrollRoom}`
  return (
    <p>
      If the club acquired {EVERY_ONE[hitters.length]}, their {FIRST_SEASON_VALUED} salaries would come to{' '}
      {dollars(total)} ({split}), {againstPayrollRoom}.
      {leftOut.length > 0 &&
        ` The total leaves out ${LIST.format(leftOut)}, who ${leftOut.length === 1 ? 'has' : 'have'} no ` +
          `${FIRST_SEASON_VALUED} salary.`}
    </p>
  )
}

/** How a sentence names every one of two to four hitters, by how many there are. */
const EVERY_ONE: Record<number, string> = { 2: 'both', 3: 'all three', 4: 'all four' }

/** What `costs` come to, in dollars, each as the page writes it, so the total is the sum of the figures it shows. */
function sumOf(costs: CostIn2027[]): number {
  return costs.reduce((total, cost) => total + roundedAsWritten(cost.dollars), 0)
}

/** Each hitter's contract, side by side, as the player card shows it, under their name. */
function Contracts({ hitters }: { hitters: Hitter[] }) {
  return (
    <section aria-labelledby="contracts">
      <h2 id="contracts">Contracts</h2>
      {/* Side by side as the screen allows, as the trends are. Printed, one under another, across the page,
          where its sources take fewer lines, so each fits on a page. */}
      <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-4 print:grid-cols-1">
        {hitters.map((hitter) => (
          <ContractDetails key={hitter.mlbam_id} hitter={hitter} label={hitter.name} />
        ))}
      </div>
    </section>
  )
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
          // Printed, a page never parts a hitter's name from their chart.
          <div key={hitter.mlbam_id} className="print:break-inside-avoid">
            <h3>{hitter.name}</h3>
            <TrendChart hitter={hitter} latestSeason={latestSeason} scales={scales} />
          </div>
        ))}
      </div>
    </section>
  )
}

/** A row of the comparison's table: its label, and what it shows for a hitter, given their projection. */
type ProjectionRow = readonly [string, (hitter: Hitter, line: ProjectedSeason | undefined) => ReactNode]

/** The comparison's rows: what each hitter's projection of `projectedSeason` says, with the counts the player card
 * shows, in two parts: those before each hitter's value, and those after it. */
function projectionRowsFor(projectedSeason: number): { beforeValue: ProjectionRow[]; afterValue: ProjectionRow[] } {
  return {
    beforeValue: [
      ['Position', (hitter) => hitter.position],
      [`Age in ${projectedSeason}`, (_, line) => line?.age],
      ['Projected WAR (approx.)', (_, line) => line?.war.toFixed(1)],
    ],
    afterValue: [
      ['Reliability', (hitter) => <Reliability value={hitter.projection.reliability} />],
      ...COUNTS_SHOWN.map(([label, field]): ProjectionRow => [label, (_, line) => whole(line?.[field])]),
      ['wOBA', (_, line) => line && baseballDecimal(line.woba, 3)],
    ],
  }
}

/** The comparison's `row` for each of `hitters`, from their projection of `projectedSeason`. */
function projectionRow([label, value]: ProjectionRow, hitters: Hitter[], projectedSeason: number) {
  return (
    <tr key={label}>
      <th scope="row">{label}</th>
      {hitters.map((hitter) => (
        <td key={hitter.mlbam_id}>{value(hitter, projectedLine(hitter, projectedSeason))}</td>
      ))}
    </tr>
  )
}

/** Each hitter's value at `assumptions`, in the board's two value columns, read as the board reads them: surplus
 * value, or a free agent's break-even salary. Then what payroll fit counts as their salary in the first season the
 * valuation covers, from their `readings`. A hitter with no contract has one cell across the three rows, rather than
 * a blank or a zero in each. */
function ValueRows({
  hitters,
  assumptions,
  readings,
}: {
  hitters: Hitter[]
  assumptions: ValuationAssumptions
  readings: Map<number, PayrollFitReading>
}) {
  return (
    <>
      {valueColumns(assumptions).map((column) => (
        <tr key={column.id}>
          <th scope="row">{column.label}</th>
          {hitters.map((hitter) => valueCell(column, hitter))}
        </tr>
      ))}
      <tr>
        <th scope="row">{FIRST_SEASON_VALUED} salary</th>
        {hitters.map((hitter) => salaryCell(hitter, readings.get(hitter.mlbam_id)))}
      </tr>
    </>
  )
}

// The value rows: surplus value, break-even salary and the first season's salary.
const VALUE_ROWS = 3

/** `hitter`'s cell in the value row for `column`, if it has one of its own: a hitter with no contract has one cell
 * across the three value rows, in the first. */
function valueCell(column: ValueColumn, hitter: Hitter): ReactNode {
  const valuation = column.valuation(hitter)
  if (valuation === undefined) {
    // At the top of its cell, level with the first row's label. Centered, it would sit where the
    // later rows overlap the cell, and axe couldn't prove its contrast.
    return column.kind === 'surplus value' ? (
      <td key={hitter.mlbam_id} rowSpan={VALUE_ROWS} className="align-top">
        {NO_CONTRACT}
      </td>
    ) : null
  }
  return <td key={hitter.mlbam_id}>{measureText(column.kind, valuation)}</td>
}

/** `hitter`'s cell in the salary row, if they have a contract, from what payroll fit reads for them, `reading`: their
 * 2027 salary as it counts it, badged with what it rests on, or why they don't play 2027 under their contract. */
function salaryCell(hitter: Hitter, reading: PayrollFitReading | undefined): ReactNode {
  // A hitter with no contract has one cell across the value rows, in the first.
  if (reading === undefined) return null
  if (!('cost' in reading)) return <td key={hitter.mlbam_id}>{leavingText(reading.leaves)}</td>
  const { badge, variant } = BASES[reading.cost.basis]
  return (
    <td key={hitter.mlbam_id}>
      {dollars(reading.cost.dollars)} <Badge variant={variant}>{badge}</Badge>
    </td>
  )
}

/** Why a hitter doesn't play 2027 under their contract, from the option rule's `decision`: it declines their option
 * on 2027, or has them take the opt-out after 2026. */
function leavingText(decision: OptionDecision): string {
  const why =
    decision.kind === 'opt-out' ? `opt-out after ${FIRST_SEASON_VALUED - 1} taken` : `${decision.kind} option declined`
  return `Doesn't play ${FIRST_SEASON_VALUED}: ${why}`
}

/** Each basis of a 2027 cost, in the order the total lists them: how its cell badges it, a sourced salary as a plain
 * fact, and an estimated one or a free agent's break-even salary, which no report gives, with care; and how the total
 * names it. */
const BASES: Record<CostIn2027['basis'], { badge: string; variant: 'neutral' | 'caution'; inTotal: string }> = {
  sourced: { badge: 'Sourced', variant: 'neutral', inTotal: 'sourced' },
  estimated: { badge: 'Estimated', variant: 'caution', inTotal: 'estimated' },
  'break-even': { badge: 'Break-even', variant: 'caution', inTotal: 'at break-even' },
}
