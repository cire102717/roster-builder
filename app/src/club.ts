import { profile } from 'virtual:club'
import type { ClubProfile } from './club.gen.ts'

/** The club the board is prepared for. Its shape comes from the pipeline's model (club.gen.ts). */
export type { Citation, ClubProfile } from './club.gen.ts'

/** The club this deployment serves: the one CLUB chose when it was built. */
export const deploymentClub: ClubProfile = profile
