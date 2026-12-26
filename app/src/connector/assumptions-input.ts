/** The assumptions as a tool takes them: each by the name a link gives it, within the board's own limits. */

import { z } from 'zod'
import {
  acceptedRange,
  acceptedValue,
  type Assumption,
  type AssumptionsInUse,
  type AssumptionsSearch,
  assumptionsInUse,
  defaultAssumptions,
} from '../assumptions.ts'
import type { ClubProfile } from '../club.ts'
import { CannotAnswer } from './tool.ts'

/** The input that changes `club`'s assumptions. Strict, so a misnamed one is refused rather than answered at its
 * default. A value outside the limits is left to `readAssumptions`, whose error says what they are. */
export function assumptionsInput(club: ClubProfile) {
  const each = Object.values<Assumption>(defaultAssumptions(club)).map(
    (assumption) =>
      [
        assumption.param,
        z.number().optional().describe(
          `${assumption.label}, in ${assumption.unit}: ${acceptedRange(assumption)}. The default is ${assumption.value}.`,
        ),
      ] as const,
  )
  return z
    .strictObject(Object.fromEntries(each))
    .optional()
    .describe('Assumptions to change from the defaults, for a what-if. Give only the ones the person asked to change.')
}

/** The assumptions in use for `club` when a request sets `given`. Throws for any value outside the board's limits. */
export function readAssumptions(club: ClubProfile, given: Record<string, number | undefined> = {}): AssumptionsInUse {
  const search: AssumptionsSearch = {}
  const refused: string[] = []
  for (const assumption of Object.values<Assumption>(defaultAssumptions(club))) {
    const value = given[assumption.param]
    if (value === undefined) continue
    const accepted = acceptedValue(assumption, value)
    if (accepted !== undefined) search[assumption.param] = accepted
    else refused.push(`${assumption.label} (${assumption.param}), in ${assumption.unit}, takes ${acceptedRange(assumption)}.`)
  }
  if (refused.length > 0) {
    throw new CannotAnswer(`The board doesn't accept that value, so there is no answer at it. ${refused.join(' ')}`)
  }
  return assumptionsInUse(club, search)
}
