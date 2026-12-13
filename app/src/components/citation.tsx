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
