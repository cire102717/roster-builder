/** The needs guide: the summary that opens the board, built from the club's pool and valued at
 * the same assumptions and payroll room in use as the board itself, so the two never disagree. */

import { type BoardAssumptions, boardColumns } from './board-list.ts'
import type { Pool, PositionalNeed } from './club.ts'
import { fitsPayrollRoom } from './hitter-valuation.ts'
import { projectedLine } from './lines.ts'
import { firstProjectedSeason } from './marcel.ts'
import { SCOREBOOK } from './positions.ts'
import type { Hitter, Snapshot, TradeReport } from './snapshot/snapshot.gen.ts'

/** The contract fact shown beside a target in the needs guide: the player card's Status wording
 * without its citations. */
export type ContractFact =
  | { kind: 'guaranteed contract'; lastGuaranteedSeason: number | undefined }
  | { kind: 'team control'; lastSeason: number; estimated: boolean }

/** One of the up to three targets with a cited trade report at a positional need, ranked by
 * surplus value. */
export interface GuideTarget {
  hitter: Hitter
  surplusValue: number
  contractFact: ContractFact
  tradeReport: TradeReport
}

/** A free-agent target at a positional need, and whether they fit the payroll room in use. */
export interface GuideFreeAgent {
  hitter: Hitter
  breakEven: { dollars: number } | 'below the minimum salary'
  fitsPayrollRoom: boolean
}

/** One row of the needs guide, ordered widest gap first with ties in scorebook position order. */
export interface NeedsGuideRow {
  need: PositionalNeed
  /** The regulars' median minus the club's best, in hundredths of a win, so equal gaps tie
   * cleanly without floating-point drift. */
  gapHundredths: number
  /** How far short the club is, in Projected WAR (approx.), written to one decimal. */
  shortBy: string
  /** How many of the club's targets play this position. */
  targetCount: number
  /** How many of those targets fit the payroll room in use. */
  fitCount: number
  /** The targets at this position who are upgrades, highest Projected WAR (approx.) first. The others are targets only
   * for an upside flag. */
  upgrades: Hitter[]
  /** Every free-agent target at this position, highest break-even salary first, ties broken by
   * Projected WAR (approx.). */
  freeAgents: GuideFreeAgent[]
  /** Up to three targets at this position with a cited trade report, ranked as the board ranks
   * surplus value, whether or not they fit payroll room. */
  tradeTalks: GuideTarget[]
  /** How many additional targets at this position have a cited trade report beyond those shown. */
  moreInTradeTalks: number
}

// How many targets with a cited trade report each row of the guide names before showing an overflow count.
const TOP_TRADE_TALKS_COUNT = 3

/** Builds the needs guide rows for `clubPool` from `snapshot`, valued and checked for payroll fit
 * at `assumptions`: widest gap first, ties broken in scorebook position order. */
export function buildNeedsGuide(
  snapshot: Snapshot,
  clubPool: Pool,
  assumptions: BoardAssumptions,
): NeedsGuideRow[] {
  const targetIds = new Set(clubPool.targets)
  const projectedSeason = firstProjectedSeason(snapshot.season)
  const { war, sortColumn, valuation } = boardColumns(snapshot.season, assumptions.valuation)
  const surplusColumn = sortColumn('surplus-value')
  const breakEvenColumn = sortColumn('break-even-salary')

  return clubPool.positional_needs
    .map((need): NeedsGuideRow => {
      const gapHundredths = Math.round(need.regulars_median * 100) - Math.round(need.club_best * 100)
      const shortBy = (Math.round(gapHundredths / 10) / 10).toFixed(1)
      const targets = snapshot.hitters.filter(
        (hitter) => targetIds.has(hitter.mlbam_id) && hitter.position === need.position,
      )
      const fitCount = targets.filter((hitter) =>
        fitsPayrollRoom(valuation(hitter), assumptions.valuation, assumptions.payrollRoomDollars),
      ).length

      // Compared in tenths, as the snapshot stores them, so adding the margin can't leave the bar a hair off.
      const bar = Math.round((need.club_best + snapshot.upgrade_margin) * 10)
      const upgrades = targets
        .filter((hitter) => Math.round((projectedLine(hitter, projectedSeason)?.war ?? -Infinity) * 10) >= bar)
        .sort((a, b) => war.compare(b, a))

      const freeAgents = targets
        .filter((hitter) => valuation(hitter)?.measure === 'break-even salary')
        .sort((a, b) => -breakEvenColumn.compare(a, b) || war.compare(b, a))
        .map((hitter) => guideFreeAgentOf(hitter, valuation(hitter)!, assumptions))

      const allTradeTalks = targets
        .filter((hitter) => hitter.trade_report !== null && valuation(hitter)?.measure === 'surplus value')
        .sort((a, b) => -surplusColumn.compare(a, b) || war.compare(b, a))

      const tradeTalks = allTradeTalks.slice(0, TOP_TRADE_TALKS_COUNT).map((hitter): GuideTarget => {
        const valued = valuation(hitter)!
        if (valued.measure !== 'surplus value') {
          throw new Error('Expected surplus value for a target under contract')
        }
        return {
          hitter,
          surplusValue: valued.surplusValue,
          contractFact: contractFactOf(hitter.contract!.terms)!,
          tradeReport: hitter.trade_report!,
        }
      })

      const moreInTradeTalks = Math.max(0, allTradeTalks.length - TOP_TRADE_TALKS_COUNT)

      return {
        need,
        gapHundredths,
        shortBy,
        targetCount: targets.length,
        fitCount,
        upgrades,
        freeAgents,
        tradeTalks,
        moreInTradeTalks,
      }
    })
    .sort((a, b) => b.gapHundredths - a.gapHundredths || SCOREBOOK[a.need.position] - SCOREBOOK[b.need.position])
}

/** The free-agent summary for `hitter`, whose valuation is a break-even salary. */
function guideFreeAgentOf(
  hitter: Hitter,
  valued: NonNullable<ReturnType<ReturnType<typeof boardColumns>['valuation']>>,
  assumptions: BoardAssumptions,
): GuideFreeAgent {
  if (valued.measure !== 'break-even salary') {
    throw new Error('Expected break-even salary for a free agent')
  }
  return {
    hitter,
    breakEven: valued.breakEven,
    fitsPayrollRoom: fitsPayrollRoom(valued, assumptions.valuation, assumptions.payrollRoomDollars),
  }
}

/** A target's contract fact without its citations: guaranteed contract through its last guaranteed
 * season, or team control through its last season (with whether it's estimated). Returns undefined
 * for a free agent or a hitter with no contract. */
export function contractFactOf(
  terms: NonNullable<Hitter['contract']>['terms'] | null | undefined,
): ContractFact | undefined {
  if (!terms) return undefined
  switch (terms.kind) {
    case 'guaranteed contract': {
      const seasons = terms.salaries.map(({ season }) => season)
      return {
        kind: 'guaranteed contract',
        lastGuaranteedSeason: seasons.length > 0 ? Math.max(...seasons) : undefined,
      }
    }
    case 'team control':
      return { kind: 'team control', lastSeason: terms.last_season, estimated: false }
    case 'estimated team control':
      return { kind: 'team control', lastSeason: terms.last_season, estimated: true }
    case 'free agent':
      return undefined
  }
}
