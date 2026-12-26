/** How the board words a hitter's contract, for the pages and the connector to say it the same way. */

import { dollars } from './format.ts'
import type { ContractOption, GuaranteedSeason, TeamControlEstimate } from './snapshot/snapshot.gen.ts'

/** What shows for a hitter with no contract, wherever their contract, surplus value or break-even salary would. */
export const NO_CONTRACT = 'No contract on file'

/** How each kind of option is named. A vesting option counts as a club option, but it's named
 * as what it is. */
const OPTION_NAMES: Record<ContractOption['kind'], string> = {
  club: 'Club option',
  player: 'Player option',
  mutual: 'Mutual option',
  vesting: 'Vesting option',
}

/** An option's kind, price and buyout: "Club option: $22.0M, or a $2.0M buyout". */
export function optionText({ kind, price, buyout }: ContractOption): string {
  return `${OPTION_NAMES[kind]}: ${dollars(price)}, or a ${dollars(buyout)} buyout`
}

/** The rule estimated team control is worked out by, which is ADR-0002's: the debut year plus six. */
export function estimatedControlRule({ debut }: TeamControlEstimate): string {
  return `their MLB debut year, ${debut}, plus six, because no report states when it ends`
}

/** A run of consecutive guaranteed seasons at the same salary, from its first season to its last. */
export type SalaryRun = { first: number; last: number; dollars: number }

/** The guaranteed seasons as runs of consecutive seasons at the same salary. A contract row's
 * guaranteed seasons follow one another, so a run ends only where the salary changes. */
export function salaryRuns(salaries: GuaranteedSeason[]): SalaryRun[] {
  return salaries.reduce<SalaryRun[]>((found, { season, dollars: salary }) => {
    const run = found[found.length - 1]
    if (run?.dollars === salary) {
      run.last = season
    } else {
      found.push({ first: season, last: season, dollars: salary })
    }
    return found
  }, [])
}
