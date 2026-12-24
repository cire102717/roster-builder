/** The upside flags (ADR-0004) in words: what each is called, and the facts that set it off. The pipeline raises
 * them; the board, the player card, the comparison and the methodology page name them from here. */

import { baseballDecimal, LIST } from './format.ts'
import type { FlagTrigger, UpsideFlag } from './snapshot/snapshot.gen.ts'

export const FLAG_NAMES: Record<UpsideFlag['rule'], string> = {
  xwoba_ahead_of_woba: 'xwOBA ahead of wOBA',
  hard_contact_on_the_ground: 'Hard contact on the ground',
}

/** The facts that set `flag` off in `season`, each with the threshold it reached. */
export function flagFacts({ triggers }: UpsideFlag, season: number): string {
  return `${LIST.format(triggers.map(triggerText))}, in ${season}`
}

function triggerText({ metric, value, threshold }: FlagTrigger): string {
  switch (metric) {
    case 'xwoba_lead':
      return `xwOBA ${baseballDecimal(value, 3)} above wOBA (threshold ${baseballDecimal(threshold, 3)})`
    case 'hard_hit_pct':
      return `hard-hit rate ${value.toFixed(1)}% (threshold ${threshold}%)`
    case 'gb_pct':
      return `ground-ball rate ${value.toFixed(1)}% (threshold ${threshold}%)`
  }
}
