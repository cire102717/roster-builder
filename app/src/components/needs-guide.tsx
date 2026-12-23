import type { ReactNode } from 'react'
import { dollars, medianOfTenths } from '../format.ts'
import type { ContractFact, GuideFreeAgent, NeedsGuideRow } from '../needs-guide.ts'
import type { Position } from '../positions.ts'
import { WHAT_A_TRADE_COSTS } from '../valuation-text.ts'
import { sourceYearSummary } from './citation.tsx'
import { Badge } from './ui/badge.tsx'

/** A single row of the needs guide table, as rendered on the board and in the /design specimen. */
export interface NeedsGuideDisplayRow {
  position: Position
  clubBest: number
  regularsMedian: number
  shortBy: string
  targetCount: number
  fitCount: number
  freeAgents: Array<{
    id: number | string
    name: string
    breakEven: GuideFreeAgent['breakEven']
    fitsPayrollRoom: boolean
  }>
  tradeTalks: Array<{
    id: number | string
    name: string
    surplusValue: number
    contractFact: ContractFact
    sourceCue: string
  }>
  moreInTradeTalks: number
}

/** The needs guide opening the board: one row per positional need, widest gap first, followed by
 * the positional-need definition, what a trade costs relative to surplus value, and the scope of
 * the reported-market column. */
export function NeedsGuide({
  rows,
  clubName,
  projectedSeason,
  payrollRoomText,
  positionLink,
}: {
  rows: NeedsGuideRow[]
  clubName: string
  projectedSeason: number
  payrollRoomText: string
  /** Renders the position link in each row's header cell. */
  positionLink: (position: Position) => ReactNode
}) {
  if (rows.length === 0) return <p>The {clubName} have no positional needs.</p>
  const displayRows: NeedsGuideDisplayRow[] = rows.map((row) => ({
    position: row.need.position,
    clubBest: row.need.club_best,
    regularsMedian: row.need.regulars_median,
    shortBy: row.shortBy,
    targetCount: row.targetCount,
    fitCount: row.fitCount,
    freeAgents: row.freeAgents.map(({ hitter, breakEven, fitsPayrollRoom }) => ({
      id: hitter.mlbam_id,
      name: hitter.name,
      breakEven,
      fitsPayrollRoom,
    })),
    tradeTalks: row.tradeTalks.map(({ hitter, surplusValue, contractFact, tradeReport }) => ({
      id: hitter.mlbam_id,
      name: hitter.name,
      surplusValue,
      contractFact,
      sourceCue: sourceYearSummary(tradeReport.sources),
    })),
    moreInTradeTalks: row.moreInTradeTalks,
  }))
  return (
    <div className="min-w-0">
      <NeedsGuideTable
        caption={`Needs guide for the ${clubName}, by ${projectedSeason} Projected WAR (approx.)`}
        rows={displayRows}
        payrollRoomText={payrollRoomText}
        positionLink={positionLink}
      />
      <p className="mt-1 mb-0 type-small leading-snug text-muted-foreground">
        A positional need is a position where the club's best {projectedSeason} Projected WAR (approx.) is below the
        median of regulars there. Where the club has no hitter, its best is 0, replacement level. {WHAT_A_TRADE_COSTS}{' '}
        Free agents &amp; in trade talks lists only free agents and targets with cited current-offseason trade reports;
        an unlisted target isn't untouchable, just not cited here.
      </p>
    </div>
  )
}

/** The needs guide table itself, shared between the board and the /design style guide. On a phone,
 * the free agents and targets keep a column wide enough for their names, and the table scrolls
 * sideways within its own box with the position column held in place, its caption kept to the
 * box's width. */
export function NeedsGuideTable({
  caption,
  rows,
  payrollRoomText,
  positionLink,
}: {
  caption: string
  rows: NeedsGuideDisplayRow[]
  payrollRoomText: string
  positionLink: (position: Position) => ReactNode
}) {
  return (
    <div className="@container overflow-x-auto print:overflow-visible">
      <table className="w-full [&_td]:px-1.5 [&_td]:py-1 [&_th]:px-1.5 [&_th]:py-1 print:type-print-table print:[&_td]:px-1 print:[&_th]:static print:[&_th]:px-1">
        <caption className="max-w-[100cqw] py-0.5">{caption}</caption>
        <thead>
          <tr className="[&_th]:border-b-2 [&_th]:border-b-foreground [&_th]:align-bottom [&_th]:leading-tight">
            <th scope="col" className="sticky left-0 z-10 w-px bg-muted pl-2 text-left print:static">
              Position
            </th>
            <th scope="col" className="w-14 text-right">
              Club's best
            </th>
            <th scope="col" className="w-16 text-right">
              Regulars' median
            </th>
            <th scope="col" className="w-14 text-right">
              Short by
            </th>
            <th scope="col" className="w-20 text-left">
              Fit payroll room
            </th>
            {/* Without a width of its own, a phone squeezes it beside the figures to a word a line. */}
            <th scope="col" className="min-w-60 text-left print:min-w-0">
              Free agents &amp; in trade talks
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.position}>
              <th scope="row" className="sticky left-0 bg-background pl-2 align-top whitespace-nowrap print:static">
                {positionLink(row.position)}
              </th>
              <td className="align-top whitespace-nowrap">{row.clubBest.toFixed(1)}</td>
              <td className="align-top whitespace-nowrap">{medianOfTenths(row.regularsMedian)}</td>
              <td className="align-top font-semibold whitespace-nowrap">{row.shortBy}</td>
              <td className="text-left align-top leading-snug">{fitText(row, payrollRoomText)}</td>
              <td className="text-left align-top">
                {row.freeAgents.map((freeAgent, i) => (
                  <p
                    key={freeAgent.id}
                    className={`${i > 0 ? 'mt-0.5' : 'mt-0'} mb-0 leading-tight text-foreground`}
                  >
                    {i > 0 && ' '}
                    <span className="font-semibold">Free agent:</span> {freeAgentDetail(freeAgent, payrollRoomText)}
                  </p>
                ))}
                {row.tradeTalks.length > 0 && (
                  <>
                    {row.freeAgents.length > 0 && ' '}
                    <ol
                      className={`grid list-none grid-cols-1 gap-x-2.5 gap-y-0.5 pl-0 ${tradeTalksGridColumns(row.tradeTalks.length)} [&>li]:mt-0 ${
                        row.freeAgents.length > 0 ? 'mt-0.5' : 'mt-0'
                      }`}
                    >
                      {row.tradeTalks.map(({ id, name, surplusValue, contractFact, sourceCue }) => (
                        <li key={id} className="min-w-0 leading-tight">
                          <span className="font-semibold">{name}</span>{' '}
                          <span className="whitespace-nowrap">{dollars(surplusValue)}</span>{' '}
                          <span className="type-label font-normal leading-tight text-muted-foreground print:type-print-table">
                            <ContractFactText fact={contractFact} />
                          </span>{' '}
                          <span className="block type-label font-normal leading-tight text-muted-foreground print:type-print-table">
                            In trade talks · {sourceCue}
                          </span>
                        </li>
                      ))}
                    </ol>
                  </>
                )}
                {row.moreInTradeTalks > 0 && (
                  <>
                    {' '}
                    <p className="mt-0.5 mb-0 type-label leading-tight text-muted-foreground print:type-print-table">
                      +{row.moreInTradeTalks} more in trade talks
                    </p>
                  </>
                )}
                {row.freeAgents.length === 0 && row.tradeTalks.length === 0 && (
                  <span className="text-muted-foreground">None reported</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** Grid columns for the trade-talks list, sized to its item count so 1- or 2-target rows use the
 * cell width cleanly instead of squeezing into empty third columns. */
function tradeTalksGridColumns(count: number): string {
  if (count <= 1) return ''
  if (count === 2) return 'sm:grid-cols-2 print:grid-cols-2'
  return 'sm:grid-cols-3 print:grid-cols-3'
}

/** Shared styling for a position link in the needs guide's row header. */
export const GUIDE_POSITION_LINK =
  'type-subsection leading-tight print:type-print-table print:font-semibold print:text-foreground print:no-underline'

/** How many targets at a need fit payroll room, or a plain statement when none of them do. */
function fitText(row: Pick<NeedsGuideDisplayRow, 'targetCount' | 'fitCount'>, payrollRoomText: string): string {
  if (row.targetCount === 0) return '0 of 0'
  if (row.fitCount === 0) return `None of the ${row.targetCount} fit ${payrollRoomText}`
  return `${row.fitCount} of ${row.targetCount}`
}

/** The free-agent text after "Free agent: ": their name, their break-even salary, and a note when
 * it exceeds the payroll room in use. */
function freeAgentDetail(
  freeAgent: NeedsGuideDisplayRow['freeAgents'][number],
  payrollRoomText: string,
): string {
  const value =
    freeAgent.breakEven === 'below the minimum salary'
      ? 'below the minimum salary'
      : `worth up to ${dollars(freeAgent.breakEven.dollars)} a year`
  const over = freeAgent.fitsPayrollRoom ? '' : ` (over ${payrollRoomText} payroll room)`
  return `${freeAgent.name}, ${value}${over}`
}

/** A target's contract fact without citations, badging estimated team control. */
function ContractFactText({ fact }: { fact: ContractFact }) {
  if (fact.kind === 'guaranteed contract') {
    return fact.lastGuaranteedSeason === undefined
      ? 'Guaranteed contract'
      : `Guaranteed contract through ${fact.lastGuaranteedSeason}`
  }
  return (
    <>
      Team control through {fact.lastSeason}
      {fact.estimated && (
        <>
          {' '}
          <Badge className="h-4 px-1.5 py-0">Estimated</Badge>
        </>
      )}
    </>
  )
}
