import { useId } from 'react'
import type { Fact } from '../briefs.gen.ts'

/**
 * A claim's citation of `fact`, by its number in the Brief: on screen, a button that opens the fact beside it, and in
 * print, a superscript that leads to the Facts & sources list. The browser's own popover opens it by pointer or
 * keyboard, closes it with Escape or a click elsewhere, and puts focus back on the button.
 */
export function CitationChip({ fact, number }: { fact: Fact; number: number }) {
  const id = useId()
  return (
    <>
      <button
        type="button"
        popoverTarget={id}
        aria-label={`Fact ${number}: ${fact.label}`}
        className="ml-1 inline-flex h-6 min-w-6 cursor-pointer items-center justify-center rounded-sm border border-input bg-background px-1 font-sans type-label text-primary tabular-nums hover:underline print:hidden"
      >
        {number}
      </button>
      <sup className="hidden print:inline">[{number}]</sup>
      {/* No display utility here: it would show the popover while it's closed. */}
      <span
        id={id}
        popover="auto"
        className="fact-popover max-w-72 rounded-md border border-input bg-background px-3 py-2 type-small font-normal text-foreground print:hidden"
      >
        <span className="block">
          {fact.label}: <strong>{fact.display}</strong>
        </span>
        <span className="block text-muted-foreground">
          Source: {fact.source_url === null ? fact.source : <a href={fact.source_url}>{fact.source}</a>}
        </span>
      </span>
    </>
  )
}
