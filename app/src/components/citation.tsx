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
