/** A regular's Statcast metrics in words, for the pages and the connector to give the same ones the same way. */

import { baseballDecimal } from './format.ts'
import type { StatcastSeason } from './snapshot/snapshot.gen.ts'

const rate = (value: number) => `${value.toFixed(1)}%`
const speed = (value: number) => `${value.toFixed(1)} mph`
const average = (value: number) => baseballDecimal(value, 3)

/** The metrics shown: how well the hitter was expected to do and how they hit the ball, then their swing. */
const METRICS_SHOWN = [
  ['xwOBA', 'savant_xwoba', average],
  ["Savant's wOBA", 'savant_woba', average],
  ['Exit velocity', 'exit_velocity', speed],
  ['Hard-hit rate', 'hard_hit_pct', rate],
  ['Barrel rate', 'barrel_pct', rate],
  ['Ground-ball rate', 'gb_pct', rate],
  ['Bat speed', 'bat_speed', speed],
  ['Squared-up rate', 'squared_up_pct', rate],
  ['Whiff rate', 'whiff_pct', rate],
  ['Chase rate', 'chase_pct', rate],
] as const satisfies ReadonlyArray<readonly [string, keyof StatcastSeason, (value: number) => string]>

/** Each metric shown from `statcast`, with its value. A metric Savant left blank says so, never zero. */
export function statcastFacts(statcast: StatcastSeason): { metric: string; value: string }[] {
  return METRICS_SHOWN.map(([metric, key, format]) => {
    const value = statcast[key]
    return { metric, value: value === null ? 'Not measured' : format(value) }
  })
}
