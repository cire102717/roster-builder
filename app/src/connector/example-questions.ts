import { DEFAULT_VALUATION } from '../assumptions.ts'
import type { Briefs, Pool } from '../club.ts'
import { dollars } from '../format.ts'
import { valuationOf } from '../hitter-valuation.ts'
import { projectedLine } from '../lines.ts'
import { firstProjectedSeason } from '../marcel.ts'
import { hittersNamed } from '../name-search.ts'
import type { Position } from '../positions.ts'
import type { Hitter, Snapshot } from '../snapshot/snapshot.gen.ts'

/** The hitters at each position, as a question names them. */
const PLAYERS_AT: Record<Position, string> = {
  C: 'catchers',
  '1B': 'first basemen',
  '2B': 'second basemen',
  '3B': 'third basemen',
  SS: 'shortstops',
  LF: 'left fielders',
  CF: 'center fielders',
  RF: 'right fielders',
  DH: 'designated hitters',
}

/** Questions to try first, one for each tool. The position they name is the club's first positional need, and
 * the hitters come from its own targets, so a refresh can't leave a question the connector would refuse. A
 * question with no position or hitter to name is left out. */
export function exampleQuestions(site: { snapshot: Snapshot; pool: Pool; briefs: Briefs | null }): string[] {
  const best = hittersToName(site)
  const [need] = site.pool.positional_needs
  const [first, second, third] = best.map(({ name }) => name)
  // A guaranteed contract's salaries don't follow the minimum salary, so asking about one would show no change.
  const moved = best.find((hitter) => surplusAt(hitter, 1_000_000) !== surplusAt(hitter))?.name
  return [
    "What are the club's positional needs, and who would be an upgrade at each?",
    ...(need ? [`Which ${PLAYERS_AT[need.position]} under 30 fit our payroll room?`] : []),
    ...(first && second && third ? [`How do ${first}, ${second} and ${third} compare on projection, contract and value?`] : []),
    ...(moved ? [`What would ${moved}'s surplus value be if the minimum salary were $1 million?`] : []),
    ...(first && site.briefs ? [`Show me the Brief for ${first}, word for word.`] : []),
  ]
}

/** The club's targets that every question can be asked about, best first: each has surplus value, a published
 * Brief if the site has Briefs, and a name that finds no one else. */
function hittersToName({ snapshot, pool, briefs }: { snapshot: Snapshot; pool: Pool; briefs: Briefs | null }): Hitter[] {
  const targets = new Set(pool.targets)
  const published = briefs && new Set(briefs.briefs.filter(({ status }) => status === 'published').map(({ mlbam_id }) => mlbam_id))
  const season = firstProjectedSeason(snapshot.season)
  const war = (hitter: Hitter) => projectedLine(hitter, season)?.war ?? -Infinity
  return snapshot.hitters
    .filter(
      (hitter) =>
        targets.has(hitter.mlbam_id) &&
        (published === null || published.has(hitter.mlbam_id)) &&
        surplusAt(hitter) !== undefined &&
        hittersNamed(snapshot.hitters, hitter.name).length === 1,
    )
    .sort((a, b) => war(b) - war(a))
}

/** `hitter`'s surplus value as the board shows it, at the default assumptions but for `minimumSalary`. */
function surplusAt(hitter: Hitter, minimumSalary = DEFAULT_VALUATION.minimumSalary): string | undefined {
  const value = valuationOf(hitter, { ...DEFAULT_VALUATION, minimumSalary })
  return value?.measure === 'surplus value' ? dollars(value.surplusValue) : undefined
}
