import clubJson from '../../data/club.json'
import type { ClubProfile } from './club.gen.ts'

/** The club the board is prepared for. Its shape comes from the pipeline's model (club.gen.ts). */
export type { Citation, ClubProfile } from './club.gen.ts'

/** The club this deployment serves, from data/club.json. */
export const committedClub: ClubProfile = clubJson
