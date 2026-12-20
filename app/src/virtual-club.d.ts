/** The club the site is built for: the club profile in the folder CLUB chooses
 * (scripts/club-choice.ts). Tests get the fake club (vitest.config.ts). */
declare module 'virtual:club' {
  import type { ClubProfile } from './club.gen.ts'

  export const profile: ClubProfile
}
