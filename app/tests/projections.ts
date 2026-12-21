/** Projections that reach through the valuation horizon, for tests that value a hitter. */

import type { Hitter } from '../src/snapshot/snapshot.gen.ts'

// The seasons a snapshot projects: 2027, and the five after it.
const PROJECTED_SEASONS = 6

/** `hitter`, projected for 2027–32 as a snapshot projects every hitter: each later season is
 * their 2027 line a year older. `war` gives each season's Projected WAR (approx.) from 2027, and
 * its last value carries on through 2032: unless it's given, 2027's carries on. */
export function projectedThrough2032(hitter: Hitter, war?: number[]): Hitter {
  const [first] = hitter.projection.seasons
  if (first === undefined) throw new Error(`${hitter.name} needs a 2027 projection`)
  const wars = war ?? [first.war]
  return {
    ...hitter,
    projection: {
      ...hitter.projection,
      seasons: Array.from({ length: PROJECTED_SEASONS }, (_, i) => ({
        ...first,
        season: first.season + i,
        age: first.age + i,
        war: wars[Math.min(i, wars.length - 1)]!,
      })),
    },
  }
}
