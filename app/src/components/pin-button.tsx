import { cn } from 'cn'
import type { MouseEvent, Ref } from 'react'
import type { Hitter } from '../snapshot/snapshot.gen.ts'
import { Button } from './ui/button.tsx'

/**
 * A hitter's pin: a toggle that pins them to the shortlist, or unpins them. Its label stays
 * "Pin" and its name names the hitter, "Pin CJ Abrams", so a pin on the board is told from the
 * rest. Whether it's pressed says whether they're pinned, which a pinned hitter's pin shows by
 * being filled with the text color.
 */
export function PinButton({
  hitter,
  pinned,
  onClick,
  tabIndex,
  ref,
  compact = false,
}: {
  hitter: Hitter
  pinned: boolean
  onClick: (event: MouseEvent<HTMLButtonElement>) => void
  /** -1 takes it out of the Tab order, as the board does every pin but one. */
  tabIndex?: number
  ref?: Ref<HTMLButtonElement>
  /** As tall as a line of the board's text, so a row with a pin is no taller than its hitter's
   * name: the board keeps as many rows on screen, and a name focus scrolls into view isn't
   * left with its row's top under the board's header. */
  compact?: boolean
}) {
  return (
    <Button
      type="button"
      variant="outline"
      aria-label={`Pin ${hitter.name}`}
      aria-pressed={pinned}
      tabIndex={tabIndex}
      ref={ref}
      // Text in the text color, even in the hitter on the player card's row, which is painted
      // in the club color.
      className={cn(
        'text-foreground aria-pressed:bg-foreground aria-pressed:text-background',
        compact && 'h-5 px-1.5 leading-4',
      )}
      onClick={onClick}
    >
      Pin
    </Button>
  )
}
