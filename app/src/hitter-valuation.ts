/** A snapshot hitter's valuation: their contract, as the snapshot carries it from their contract
 * row, and their projection, valued under the assumptions (ADR-0006, ADR-0008). The valuation
 * itself knows nothing of the snapshot, so this reads the snapshot for it. */

import type { Hitter } from './snapshot/snapshot.gen.ts'
import {
  type ContractOrFreeAgent,
  leaves,
  type OptionDecision,
  owedThrough,
  type Salary,
  type Valuation,
  type ValuationAssumptions,
  valuation,
} from './valuation.ts'

/** `hitter`'s valuation, or none when they have no contract: they aren't any club's target. */
export function valuationOf(
  hitter: Pick<Hitter, 'contract' | 'projection'>,
  assumptions: ValuationAssumptions,
): Valuation | undefined {
  if (hitter.contract === null) return undefined
  return valuation(hitter.projection.seasons, owed(hitter.contract.terms), assumptions)
}

/** What a hitter would cost the club in 2027, as payroll fit counts it, and what that rests on: a
 * salary sourced from their contract or estimated by its rule, or a free agent's break-even
 * salary. */
export interface CostIn2027 {
  dollars: number
  basis: Exclude<Salary['basis'], 'nothing owed'> | 'break-even'
}

/** What payroll fit reads for a hitter with a contract: what they'd cost the club in 2027, or the
 * option rule's decision by which they don't play 2027 under it, a declined option or an opt-out
 * taken. */
export type PayrollFitReading = { cost: CostIn2027 } | { leaves: OptionDecision }

/** What payroll fit reads for a hitter valued as `valued`, at `assumptions`: their 2027 salary, or
 * a free agent's break-even salary, which is never less than the minimum salary, the least they
 * could be paid; or the decision by which they don't play 2027, when there's no 2027 salary to pay
 * them. */
export function payrollFitReading(valued: Valuation, assumptions: ValuationAssumptions): PayrollFitReading {
  if (valued.measure === 'break-even salary') {
    const dollars =
      valued.breakEven === 'below the minimum salary' ? assumptions.minimumSalary : valued.breakEven.dollars
    return { cost: { dollars, basis: 'break-even' } }
  }
  // The valuation horizon starts in 2027.
  const { option, salary } = valued.seasons[0]!
  if (option !== undefined && leaves(option)) return { leaves: option }
  // Nothing is owed only for a season the hitter leaves before.
  if (salary.basis === 'nothing owed') throw new Error('A season the hitter plays is owed a salary')
  return { cost: { dollars: salary.dollars, basis: salary.basis } }
}

/** What a hitter valued as `valued` would cost the club in 2027, at `assumptions`, as payroll fit
 * reads it. Nothing for a hitter with no contract, or one who doesn't play 2027 under it. */
export function costIn2027(valued: Valuation | undefined, assumptions: ValuationAssumptions): CostIn2027 | undefined {
  if (valued === undefined) return undefined
  const reading = payrollFitReading(valued, assumptions)
  return 'cost' in reading ? reading.cost : undefined
}

/** Whether a hitter valued as `valued`, at `assumptions`, fits within `payrollRoom` (in dollars):
 * their 2027 salary, or a free agent's break-even salary (at least the minimum salary), is at most
 * `payrollRoom`. A hitter with no 2027 cost never fits. */
export function fitsPayrollRoom(
  valued: Valuation | undefined,
  assumptions: ValuationAssumptions,
  payrollRoom: number,
): boolean {
  const cost = costIn2027(valued, assumptions)
  return cost !== undefined && cost.dollars <= payrollRoom
}

/** The last season `hitter`'s contract owes them anything, options included, as the valuation reads
 * it. None for a free agent, or a hitter with no contract. */
export function lastSeasonOwed(hitter: Pick<Hitter, 'contract'>): number | undefined {
  return hitter.contract === null ? undefined : owedThrough(owed(hitter.contract.terms))
}

/** What a contract's terms say the hitter is owed, as the valuation reads it. */
function owed(terms: NonNullable<Hitter['contract']>['terms']): ContractOrFreeAgent {
  switch (terms.kind) {
    case 'free agent':
      return { kind: 'free agent' }
    case 'team control':
      return { kind: 'team control', lastSeason: terms.last_season, estimated: false }
    case 'estimated team control':
      return { kind: 'team control', lastSeason: terms.last_season, estimated: true }
    case 'guaranteed contract':
      return {
        kind: 'guaranteed contract',
        salaries: terms.salaries,
        options: terms.options,
        optOutsAfter: terms.opt_outs_after,
      }
  }
}
