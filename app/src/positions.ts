/** The nine positions a hitter can have on the board, in scorebook order. */

import type { Hitter } from './snapshot/snapshot.gen.ts'

export type Position = Hitter['position']

/** Each position's number in the scorebook, catcher (2) to right field (9). The DH has none,
 * so it comes last. */
export const SCOREBOOK: Record<Position, number> = {
  C: 2,
  '1B': 3,
  '2B': 4,
  '3B': 5,
  SS: 6,
  LF: 7,
  CF: 8,
  RF: 9,
  DH: 10,
}

/** The positions in scorebook order. */
export const POSITIONS = Object.keys(SCOREBOOK) as Position[]

/** Whether `value` is a position as the snapshot writes it: "SS", not "ss". */
export function isPosition(value: unknown): value is Position {
  return typeof value === 'string' && Object.hasOwn(SCOREBOOK, value)
}
