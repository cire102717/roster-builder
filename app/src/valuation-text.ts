/** How the pages name a valuation's terms, so the player card and the methodology page say them
 * the same way. */

import type { ContractStatus, Salary } from './valuation.ts'

/** The rule an estimated salary is set by: "the minimum salary", or "40% of market value". */
export function salaryRule({ rule }: Extract<Salary, { basis: 'estimated' }>): string {
  return rule === 'minimum salary' ? 'the minimum salary' : `${rule.percentOfMarketValue}% of market value`
}

/** A contract status as a cell starts it: "Arbitration year 1". */
export function statusName(status: ContractStatus): string {
  return status.charAt(0).toUpperCase() + status.slice(1)
}
