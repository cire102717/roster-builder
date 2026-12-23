import { dollars, seasonSpan, years } from '../format.ts'
import { type PayrollFitReading, payrollFitReading, valuationOf } from '../hitter-valuation.ts'
import type { Hitter } from '../snapshot/snapshot.gen.ts'
import { FIRST_SEASON_VALUED, type Valuation, type ValuationAssumptions } from '../valuation.ts'
import { NO_CONTRACT } from './contract-details.tsx'
import { SalaryIn2027 } from './salary-in-2027.tsx'

type BreakEvenValue = Extract<Valuation, { measure: 'break-even salary' }>['breakEven']

/** What the player card's lead displays: surplus value over the valuation horizon or a free
 * agent's break-even salary alongside the 2027 salary as payroll fit counts it, or no contract on
 * file. Shared between the player card and the /design style guide. */
export type PlayerCardLeadDisplay =
  | { kind: 'surplus value'; horizon: string; surplusValue: number; salary2027: PayrollFitReading }
  | { kind: 'break-even salary'; contractLength: number; breakEven: BreakEvenValue; salary2027: PayrollFitReading }
  | { kind: 'no contract' }

/** Builds the player card's lead for `hitter` at `assumptions`. */
export function playerCardLeadOf(
  hitter: Pick<Hitter, 'contract' | 'projection'>,
  assumptions: ValuationAssumptions,
): PlayerCardLeadDisplay {
  const valued = valuationOf(hitter, assumptions)
  if (valued === undefined) return { kind: 'no contract' }
  const salary2027 = payrollFitReading(valued, assumptions)
  if (valued.measure === 'break-even salary') {
    return {
      kind: 'break-even salary',
      contractLength: valued.contractLength,
      breakEven: valued.breakEven,
      salary2027,
    }
  }
  const first = valued.seasons[0]!.season
  const last = valued.seasons[valued.seasons.length - 1]!.season
  return {
    kind: 'surplus value',
    horizon: seasonSpan(first, last),
    surplusValue: valued.surplusValue,
    salary2027,
  }
}

/**
 * The player card's lead: states what the hitter is worth against their contract first — surplus
 * value over the valuation horizon, or a free agent's break-even salary, or that there's no
 * contract on file — together with the 2027 salary as payroll fit counts it and its basis badge.
 * Holds no links: citations stay with the contract.
 */
export function PlayerCardLead({ lead }: { lead: PlayerCardLeadDisplay }) {
  if (lead.kind === 'no contract') {
    return (
      <div className="my-3 border-y py-3 print:break-inside-avoid">
        <p className="my-0 type-subsection">{NO_CONTRACT}</p>
      </div>
    )
  }
  const primaryTerm =
    lead.kind === 'surplus value'
      ? `Surplus value (${lead.horizon})`
      : `Break-even salary (${years(lead.contractLength)})`
  return (
    <div className="my-3 border-y py-3 print:break-inside-avoid">
      <dl className="grid grid-cols-1 gap-x-6 gap-y-2.5 sm:grid-cols-2 lg:grid-cols-1 print:grid-cols-2">
        <div>
          <dt className="type-label text-muted-foreground">{primaryTerm}</dt>
          <dd className="mt-1">
            {lead.kind === 'surplus value' ? (
              <span className="type-figure">{dollars(lead.surplusValue)}</span>
            ) : lead.breakEven === 'below the minimum salary' ? (
              <span className="type-subsection">Below the minimum salary</span>
            ) : (
              <>
                <span className="type-small text-muted-foreground">Up to </span>
                <span className="type-figure">{dollars(lead.breakEven.dollars)}</span>
                <span className="type-small text-muted-foreground"> a year</span>
              </>
            )}
          </dd>
        </div>
        <div>
          <dt className="type-label text-muted-foreground">{FIRST_SEASON_VALUED} salary</dt>
          <dd
            className={
              'cost' in lead.salary2027
                ? 'mt-1 flex flex-wrap items-center gap-1.5 type-subsection tabular-nums'
                : 'mt-1 type-small'
            }
          >
            <SalaryIn2027 reading={lead.salary2027} />
          </dd>
        </div>
      </dl>
    </div>
  )
}
