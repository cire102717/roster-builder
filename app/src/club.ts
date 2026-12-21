import { pool, profile } from 'virtual:club'
import type { ClubProfile } from './club.gen.ts'
import type { Pool } from './pool.gen.ts'

/** The club the board is prepared for. Its shape comes from the pipeline's model (club.gen.ts). */
export type { Citation, ClubProfile } from './club.gen.ts'
/** The club's positional needs and its targets, which the pipeline works out from the snapshot.
 * Its shape comes from the pipeline's model (pool.gen.ts). */
export type { Pool, PositionalNeed } from './pool.gen.ts'

/** The club this deployment serves: the one CLUB chose when it was built. */
export const deploymentClub: ClubProfile = profile

/** That club's pool. */
export const deploymentPool: Pool = pool
