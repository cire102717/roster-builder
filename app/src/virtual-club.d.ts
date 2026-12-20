/** The club the site is built for: the club profile in the folder CLUB chooses
 * (scripts/club-choice.ts). Tests get the fake club (vitest.config.ts).
 *
 * A module declaration can't import relatively, so the type is named inline. An import
 * statement here would fail silently, under skipLibCheck, and leave `profile` untyped. */
declare module 'virtual:club' {
  export const profile: import('./club.gen.ts').ClubProfile
}
