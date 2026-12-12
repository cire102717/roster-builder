/** A hitter's team as the board shows it, with the club's own hitters marked. */

/** What the board shows for a hitter Savant lists under no team. */
export const UNKNOWN_TEAM = 'Unknown'

/** How the board marks a hitter on the club, after their team. */
export const OURS = '(ours)'

/** A hitter's team as the board shows it, marked when it's the club's, whose abbreviation is
 * `clubAbbreviation`. */
export function shownTeam(team: string | null, clubAbbreviation: string): string {
  if (team === null) return UNKNOWN_TEAM
  return team === clubAbbreviation ? `${team} ${OURS}` : team
}
