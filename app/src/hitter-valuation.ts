/** A snapshot hitter's valuation: their contract, as the snapshot carries it from their contract
 * row, and their projection, valued under the assumptions (ADR-0006, ADR-0008). The valuation
 * itself knows nothing of the snapshot, so this reads the snapshot for it. */

import type { Hitter } from './snapshot/snapshot.gen.ts'
import { type ContractOrFreeAgent, type Valuation, type ValuationAssumptions, valuation } from './valuation.ts'

/** `hitter`'s valuation, or none when they have no contract: they aren't any club's target. */
export function valuationOf(
  hitter: Pick<Hitter, 'contract' | 'projection'>,
  assumptions: ValuationAssumptions,
): Valuation | undefined {
  if (hitter.contract === null) return undefined
  return valuation(hitter.projection.seasons, owed(hitter.contract.terms), assumptions)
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
