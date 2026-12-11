/** The snapshot's rows that come from Lahman or from Savant, each as one type whichever source it's from. */

import type { Hitter, Snapshot } from './snapshot.gen.ts'

/** A season a hitter batted in. */
export type HitterSeason = Hitter['seasons'][number]

/** A season's league context. */
export type LeagueContext = Snapshot['league'][number]
