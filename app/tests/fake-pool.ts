import type { Pool } from '../src/club.ts'
import type { Snapshot } from '../src/snapshot/snapshot.gen.ts'

/** The fake club's pool: no positional needs and no targets. It's what `virtual:club` gives in
 * tests, so a page can only show a club's needs or targets by reading the pool it's given. */
export const FAKE_POOL: Pool = { positional_needs: [], targets: [] }

/** A pool with no positional needs whose targets are every hitter in `snapshot`. The board starts
 * from the pool, so it's the pool a route test gets unless it passes its own, and it lists every
 * hitter. A test about the pool passes a pool of its own. */
export function everyoneTargeted(snapshot: Snapshot): Pool {
  return { positional_needs: [], targets: snapshot.hitters.map((hitter) => hitter.mlbam_id) }
}
