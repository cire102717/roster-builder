import { DEFAULT_VALUATION } from '../assumptions.ts'
import type { Briefs, Pool } from '../club.ts'
import { valuationOf } from '../hitter-valuation.ts'
import { projectedLine } from '../lines.ts'
import { firstProjectedSeason } from '../marcel.ts'
import { hittersNamed } from '../name-search.ts'
import type { Snapshot } from '../snapshot/snapshot.gen.ts'

/** Questions to try first, one for each tool. The hitters they name come from the club's own targets, so a
 * refresh can't leave a question the connector would refuse. A question with no hitter to name is left out. */
export function exampleQuestions(site: { snapshot: Snapshot; pool: Pool; briefs: Briefs | null }): string[] {
  const [first, second, third] = hittersToName(site)
  return [
    "What are the club's positional needs, and who would be an upgrade at each?",
    'Which catchers under 30 fit our payroll room?',
    ...(first && second && third ? [`How do ${first}, ${second} and ${third} compare on projection, contract and value?`] : []),
    ...(first ? [`What would ${first}'s surplus value be if the minimum salary were $1 million?`] : []),
    ...(first && site.briefs ? [`Show me the Brief for ${first}, word for word.`] : []),
  ]
}

/** The names of the club's best three targets that every question can be asked about: each has surplus value,
 * a published Brief if the site has Briefs, and a name that finds no one else. */
function hittersToName({ snapshot, pool, briefs }: { snapshot: Snapshot; pool: Pool; briefs: Briefs | null }): string[] {
  const targets = new Set(pool.targets)
  const published = briefs && new Set(briefs.briefs.filter(({ status }) => status === 'published').map(({ mlbam_id }) => mlbam_id))
  const season = firstProjectedSeason(snapshot.season)
  return snapshot.hitters
    .filter(
      (hitter) =>
        targets.has(hitter.mlbam_id) &&
        (published === null || published.has(hitter.mlbam_id)) &&
        valuationOf(hitter, DEFAULT_VALUATION)?.measure === 'surplus value' &&
        hittersNamed(snapshot.hitters, hitter.name).length === 1,
    )
    .map((hitter) => ({ name: hitter.name, war: projectedLine(hitter, season)?.war ?? -Infinity }))
    .sort((a, b) => b.war - a.war)
    .slice(0, 3)
    .map(({ name }) => name)
}
