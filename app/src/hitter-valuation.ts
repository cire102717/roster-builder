/** A snapshot hitter's valuation: their contract, as the snapshot carries it from their contract
 * row, and their projection, valued under the assumptions (ADR-0006, ADR-0008). The valuation
 * itself knows nothing of the snapshot, so this reads the snapshot for it. */

import type { Hitter } from './snapshot/snapshot.gen.ts'
import {
  type ContractOrFreeAgent,
  leaves,
  owedThrough,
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

/** What a hitter valued as `valued` would cost the club in 2027, at `assumptions`: their 2027
 * salary, or a free agent's break-even salary, which is never less than the minimum salary, the
 * least they could be paid. Nothing for a hitter with no contract, or one who doesn't play 2027
 * under it, after a declined option or an opt-out: there's no 2027 salary to pay them. */
export function costIn2027(valued: Valuation | undefined, assumptions: ValuationAssumptions): number | undefined {
  if (valued === undefined) return undefined
  if (valued.measure === 'surplus value') {
    // The valuation horizon starts in 2027.
    const [season] = valued.seasons
    return leaves(season!.option) ? undefined : season!.salary.dollars
  }
  return valued.breakEven === 'below the minimum salary' ? assumptions.minimumSalary : valued.breakEven.dollars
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
