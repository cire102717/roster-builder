import type { MouseEvent, Ref } from 'react'
import { Button } from './ui/button.tsx'

/**
 * A hitter's pin: a toggle that pins them to the shortlist, or unpins them. Its name names the
 * hitter, "Pin CJ Abrams", so a pin on the board is told from the rest, and whether it's pressed
 * says whether they're pinned. It shows a pushpin, filled when they're pinned and hollow when
 * they aren't.
 *
 * The player card's says "Pin" beside its pushpin, and is filled with the text color when
 * pressed. The board's is the pushpin alone, in its row's text color, and no bigger than a line
 * of its text: a row with a pin is no taller than its hitter's name, and the column is narrow
 * enough that wOBA still shows on a laptop.
 */
export function PinButton({
  hitterName,
  pinned,
  onClick,
  tabIndex,
  ref,
  compact = false,
}: {
  hitterName: string
  pinned: boolean
  onClick: (event: MouseEvent<HTMLButtonElement>) => void
  /** -1 takes it out of the Tab order, as the board does every pin but one. */
  tabIndex?: number
  ref?: Ref<HTMLButtonElement>
  /** The board's: the pushpin alone. */
  compact?: boolean
}) {
  const shared = { type: 'button', 'aria-label': `Pin ${hitterName}`, 'aria-pressed': pinned, tabIndex, ref, onClick } as const
  if (compact) {
    return (
      // Set on the top of its line, not the text's baseline, which would leave room under it for
      // letters' descenders and make the row taller.
      <Button {...shared} variant="ghost" className="size-5 p-0 align-top print:hidden">
        <Pushpin pinned={pinned} />
      </Button>
    )
  }
  return (
    // Text in the text color, wherever the card sits.
    <Button
      {...shared}
      variant="outline"
      className="text-foreground aria-pressed:bg-foreground aria-pressed:text-background print:hidden"
    >
      <Pushpin pinned={pinned} />
      Pin
    </Button>
  )
}

/** A pushpin in the text color: its head, the body that flares to its base, and its needle.
 * Pinned, the body is filled. It's hidden from assistive technology, which hears whether the
 * pin is pressed. */
function Pushpin({ pinned }: { pinned: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="size-4 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M8 3h8" />
      <path d="M10 3h4v6l4 5H6l4-5z" fill={pinned ? 'currentColor' : 'none'} />
      <path d="M12 14v7" />
    </svg>
  )
}
