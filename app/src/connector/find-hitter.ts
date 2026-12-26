/** Finding the one hitter a request names, by name or MLBAM ID. */

import { z } from 'zod'
import { hittersNamed } from '../name-search.ts'
import type { Hitter } from '../snapshot/snapshot.gen.ts'
import { shownTeam } from '../teams.ts'
import { MOST_HITTERS } from './limits.ts'
import { type AnswerContext, CannotAnswer } from './tool.ts'

/** The input that names a hitter. */
export const HITTER_INPUT = z
  .string()
  .max(100)
  .describe("The hitter's name, or their MLBAM ID in digits. Capitals and accents don't matter.")

/** The hitter `named` names: their MLBAM ID, their full name, or part of it that no other hitter's
 * name matches. Names match as the board's name search matches them. */
export function findHitter({ snapshot: { hitters }, club }: AnswerContext, named: string): Hitter {
  const found = hittersNamed(hitters, named.trim())
  const [hitter] = found
  if (hitter === undefined) {
    throw new CannotAnswer(
      `The ${club.name} acquisition board has no hitter for "${named}". It covers hitters only, so it has no pitchers. ` +
        `Check the spelling, or give the hitter's MLBAM ID.`,
    )
  }
  if (found.length > 1) {
    const listed = found
      .slice(0, MOST_HITTERS)
      .map((each) => `${each.name} (${each.position}, ${shownTeam(each, club.abbreviation)}, MLBAM ID ${each.mlbam_id})`)
    const heading = found.length > MOST_HITTERS ? `The first ${MOST_HITTERS}` : 'They are'
    throw new CannotAnswer(
      `"${named}" matches ${found.length} hitters on the ${club.name} acquisition board. ` +
        `Ask which one is meant, then use their full name or MLBAM ID. ${heading}: ${listed.join('; ')}.`,
    )
  }
  return hitter
}
