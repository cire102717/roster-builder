/** The site's own words about a Brief, and how its facts are numbered, for its page and the connector to say it the
 * same way. The claims are the model's, and are given as they're committed. */

import type { Fact, PublishedBrief } from './briefs.gen.ts'
import type { Briefs, ClubProfile } from './club.ts'
import { day } from './format.ts'

/** What a Brief's page is headed, for `name` if it's about someone. */
export function briefTitle(name?: string): string {
  return name === undefined ? 'Acquisition & Development Brief' : `${name}: Acquisition & Development Brief`
}

/** What a Brief's header says of the file it's from. */
export type BriefRun = Pick<Briefs, 'generated_at' | 'snapshot_built_at'>

/** Who a Brief was written for, when, and at what assumptions, and whether the data has been rebuilt since:
 * `snapshotBuiltAt` is when the data the site serves now was built. */
export function writtenText(run: BriefRun, club: ClubProfile, snapshotBuiltAt: string): string {
  const written =
    `Written for the ${club.name} on ${day(run.generated_at)}, from data built ${day(run.snapshot_built_at)}. Every ` +
    "dollar figure is at the default assumptions, with the club's default payroll room: changes made on the board " +
    "don't change it."
  if (run.snapshot_built_at === snapshotBuiltAt) return written
  return `${written} The board's data has been rebuilt since, on ${day(snapshotBuiltAt)}, so its figures may differ.`
}

/** What a Brief hasn't seen, and who wrote it. */
export const WHAT_A_BRIEF_CANT_TELL_YOU =
  "It knows only the facts it cites. It hasn't seen medical records, scouting reports or video, and doesn't know what " +
  'the player wants or what their team would ask in a trade. The projections are estimates. A language model wrote the ' +
  'claims: a check matched each number to a cited fact, but the reasoning is for you to judge.'

export const BRIEFS_UNAVAILABLE = 'Briefs are unavailable on this site.'

/** Why there's no Brief for `name`. */
export function noBriefText(name: string): string {
  return `There's no Brief for ${name}. Briefs are written ahead of time, and only for the club's targets.`
}

/** What became of a Blocked Brief. */
export const BRIEF_BLOCKED = 'It failed the citation check twice, so its text was thrown away.'

/** The facts `brief` cites, in the order it first cites them, which is how they're numbered. The citation check has
 * made sure each cited ID is among the Brief's facts. */
export function numberedFacts(brief: PublishedBrief): Fact[] {
  const cited = [brief.summary, ...brief.case_for, ...brief.case_against, ...brief.development_focus_areas]
  const ids = new Set(cited.flatMap((claim) => claim.fact_ids))
  return [...ids].map((id) => brief.facts.find((fact) => fact.id === id)!)
}
