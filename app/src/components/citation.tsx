import type { Citation as CitationFields } from '../club.ts'
import { day } from '../format.ts'

/** A public report a figure is taken from: its title, linked, with who published it and when. */
export function Citation({ source }: { source: CitationFields }) {
  return (
    <>
      <a href={source.url}>{source.title}</a> ({source.publisher}, {day(source.published)})
    </>
  )
}

/** The reports a figure is taken from, one after another. */
export function Citations({ sources }: { sources: CitationFields[] }) {
  return sources.map((source, i) => (
    <span key={source.url}>
      {i > 0 && '; '}
      <Citation source={source} />
    </span>
  ))
}

/** The reports a figure is taken from, as their publishers and dates only, for compact displays
 * that link to the full citations elsewhere. */
export function sourceSummary(sources: CitationFields[]): string {
  return sources.map((source) => `${source.publisher}, ${day(source.published)}`).join('; ')
}

/** The reports a figure is taken from, as deduplicated publishers and years only, for tight
 * inline cues such as the needs guide. */
export function sourceYearSummary(sources: CitationFields[]): string {
  const seen = new Set<string>()
  for (const source of sources) {
    seen.add(`${source.publisher}, ${new Date(source.published).getUTCFullYear()}`)
  }
  return [...seen].join('; ')
}

/** "Source" for one report, "Sources" for more. */
export function sourcesLabel(sources: CitationFields[]): string {
  return sources.length === 1 ? 'Source' : 'Sources'
}
