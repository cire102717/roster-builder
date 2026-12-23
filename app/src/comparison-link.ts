/**
 * The comparison's own part of a link: which of the shortlist's hitters it sets side by side, and what it keeps of the
 * board's view for the way back to the board. The shortlist itself is read with every route's (src/shared-link.ts).
 */

import type { BoardSearch } from './board-link.ts'
import { type LinkReading, listOrNone, namesHitterIn, readIds, type SharedSearch } from './shared-link.ts'
import type { Snapshot } from './snapshot/snapshot.gen.ts'

/** The fewest hitters a comparison sets side by side. */
export const FEWEST_COMPARED = 2

/** The most hitters a comparison takes. */
export const MOST_COMPARED = 4

/** The comparison's own part of a link. It's left out when no one is chosen. */
export interface ComparisonSearch {
  /** The hitters chosen from the shortlist, by MLBAM ID, in the order they were chosen, which a link writes as
   * "compare=682928,677800". */
  compare?: number[]
}

/** The board's parameters the comparison keeps for the way back to the board: its sort, which way it's sorted,
 * whose lines it shows, and whether the market filter is on, so the board lists the shortlist as it was left. */
const KEPT_FOR_THE_BOARD = ['sort', 'order', 'view', 'market'] as const satisfies ReadonlyArray<keyof BoardSearch>

/** What the comparison keeps of the board's view, as the link wrote it. The board reads it when it shows it, and names
 * any value it can't use, so the comparison doesn't check it. */
export type KeptForTheBoard = Pick<BoardSearch, (typeof KEPT_FOR_THE_BOARD)[number]>

/** Everything the comparison's link carries: its own choice, the shortlist every route shares, and what it keeps of the
 * board's view. */
export type ComparisonLink = ComparisonSearch & SharedSearch & KeptForTheBoard

/** What the comparison reads from a link, and the hitters it chose that the comparison leaves out. */
export interface ComparisonReading extends LinkReading<ComparisonSearch> {
  /** The hitters it chose who aren't on the shortlist, by MLBAM ID. */
  notPinned: number[]
  /** The hitters on the shortlist it chose after the first four, by MLBAM ID. */
  leftOut: number[]
}

/**
 * The hitters `link`, a link's parameters, chooses to compare from `shortlist`: the first four it lists that are on
 * it. An ID that isn't a whole number, or names no hitter in `snapshot`, is dropped, and named once among the values
 * that can't be used.
 */
export function readComparisonLink(
  link: Record<string, unknown>,
  snapshot: Snapshot,
  shortlist: number[],
): ComparisonReading {
  const { ids, ignored } = readIds('compare', link.compare, namesHitterIn(snapshot))
  const pinned = ids.filter((id) => shortlist.includes(id))
  return {
    search: { compare: listOrNone(pinned.slice(0, MOST_COMPARED)) },
    ignored,
    notPinned: ids.filter((id) => !shortlist.includes(id)),
    leftOut: pinned.slice(MOST_COMPARED),
  }
}

/** What `link`, a link's parameters or the board's own view, keeps of the board's view, as it wrote it. An empty value
 * means the board's default, so it's left out. */
export function keptForTheBoard(link: { [K in keyof KeptForTheBoard]?: unknown }): KeptForTheBoard {
  // Typed as the board reads them, though they're as written, "sort=nope" too: the router types every link's text that
  // way (src/router.tsx), and the board reads it again. Flag parameters such as market arrive as true from the board
  // and as text from a link.
  return Object.fromEntries(
    KEPT_FOR_THE_BOARD.flatMap((key) => {
      const value = link[key]
      return value === true || (typeof value === 'string' && value !== '') ? [[key, value]] : []
    }),
  ) as KeptForTheBoard
}
