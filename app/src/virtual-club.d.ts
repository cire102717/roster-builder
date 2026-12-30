/** The club the site is built for: the club profile, the pool and any Briefs in the folder CLUB
 * chooses (scripts/club-choice.ts). Tests get the fake club and its pool (vitest.config.ts).
 *
 * A module declaration can't import relatively, so the types are named inline. An import
 * statement here would fail silently, under skipLibCheck, and leave them untyped. */
declare module 'virtual:club' {
  export const profile: import('./club.gen.ts').ClubProfile
  export const pool: import('./pool.gen.ts').Pool
  /** The club's Briefs, or null unless the build set SHOW_BRIEFS=1. */
  export const briefs: import('./briefs.gen.ts').Briefs | null
  /** Whether the site serves the connector: only when the build set SHOW_CONNECTOR=1. */
  export const connector: boolean
  /** The club's Acquisition Plans, or null unless the build set SHOW_PLANS=1. */
  export const plans: import('./plans.gen.ts').ClubPlans | null
}
