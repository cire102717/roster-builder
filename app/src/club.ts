import { briefs, connector, plans, pool, profile } from 'virtual:club'
import type { Briefs } from './briefs.gen.ts'
import type { ClubProfile } from './club.gen.ts'
import type { ClubPlans } from './plans.gen.ts'
import type { Pool } from './pool.gen.ts'

/** The club the board is prepared for. Its shape comes from the pipeline's model (club.gen.ts). */
export type { Citation, ClubProfile } from './club.gen.ts'
/** The club's positional needs and its targets, which the pipeline works out from the snapshot.
 * Its shape comes from the pipeline's model (pool.gen.ts). */
export type { Pool, PositionalNeed } from './pool.gen.ts'

/** The club's Briefs. Their shape comes from the pipeline's model (briefs.gen.ts). */
export type { Briefs } from './briefs.gen.ts'

/** The club's Acquisition Plans. Their shape comes from the pipeline's model (plans.gen.ts). */
export type { ClubPlans } from './plans.gen.ts'

/** The club this deployment serves: the one CLUB chose when it was built. */
export const deploymentClub: ClubProfile = profile

/** That club's pool. */
export const deploymentPool: Pool = pool

/** That club's Briefs, or null when the site was built without them (SHOW_BRIEFS). */
export const deploymentBriefs: Briefs | null = briefs

/** Whether the site serves the connector (SHOW_CONNECTOR). */
export const deploymentConnector: boolean = connector

/** That club's Acquisition Plans, or null when the site was built without them (SHOW_PLANS). */
export const deploymentPlans: ClubPlans | null = plans
