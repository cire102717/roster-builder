/** A hitter's team as the board shows it, with the club's own hitters marked. */

import type { Hitter } from './snapshot/snapshot.gen.ts'

/** What the board shows for a hitter with no contract whom Savant lists under no team. */
export const UNKNOWN_TEAM = 'Unknown'

/** What the board shows for a free agent, who has no team. */
export const FREE_AGENT = 'Free agent'

/** How the board marks a hitter on the club, after their team. */
export const OURS = '(ours)'

/** A hitter's team as the board reads it. A hitter with a contract, any club's target, is on the
 * team their contract row gives as of the lockout, or is a free agent. Anyone else is on the
 * team Savant lists them under at the end of the latest season, if it lists them under one. */
export type BoardTeam = { kind: 'team'; abbreviation: string } | { kind: 'free agent' } | { kind: 'unknown' }

export function boardTeam(hitter: Pick<Hitter, 'team' | 'contract'>): BoardTeam {
  const abbreviation = hitter.contract ? hitter.contract.team?.abbreviation : hitter.team
  if (abbreviation) return { kind: 'team', abbreviation }
  return hitter.contract ? { kind: 'free agent' } : { kind: 'unknown' }
}

/** A hitter's team as the board shows it, marked when it's the club's, whose abbreviation is
 * `clubAbbreviation`. */
export function shownTeam(hitter: Pick<Hitter, 'team' | 'contract'>, clubAbbreviation: string): string {
  const team = boardTeam(hitter)
  if (team.kind === 'free agent') return FREE_AGENT
  if (team.kind === 'unknown') return UNKNOWN_TEAM
  return team.abbreviation === clubAbbreviation ? `${team.abbreviation} ${OURS}` : team.abbreviation
}
