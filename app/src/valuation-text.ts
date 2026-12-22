/** How the pages name a valuation's terms, so the player card, the comparison and the methodology
 * page say them the same way. */

import type { ContractStatus, Salary } from './valuation.ts'

/** The rule an estimated salary is set by: "the minimum salary", or "40% of market value". */
export function salaryRule({ rule }: Extract<Salary, { basis: 'estimated' }>): string {
  return rule === 'minimum salary' ? 'the minimum salary' : `${rule.percentOfMarketValue}% of market value`
}

/** What a trade for a hitter would cost, which surplus value leaves out, said where it's broken down
 * and among the methodology page's limits: about as much as their surplus value. */
export const WHAT_A_TRADE_COSTS =
  'Surplus value is what a hitter is worth over their salary to any team, their own included, so their team would ' +
  'want about as much back in a trade.'

/** A contract status as a cell starts it: "Arbitration year 1". */
export function statusName(status: ContractStatus): string {
  return status.charAt(0).toUpperCase() + status.slice(1)
}
