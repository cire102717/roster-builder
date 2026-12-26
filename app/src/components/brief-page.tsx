import { type ReactNode, useId } from 'react'
import { type BriefRun, numberedFacts, WHAT_A_BRIEF_CANT_TELL_YOU, writtenText } from '../brief-text.ts'
import type { Claim, PublishedBrief } from '../briefs.gen.ts'
import type { ClubProfile } from '../club.ts'
import { CitationChip } from './citation-chip.tsx'

/**
 * A published Brief under its heading, as its page shows and prints it, on one page. The header, the notice and the
 * last section are the site's own words. Only the claims are the model's, and they're rendered as plain text. The
 * /design page shows one too, a level further down its headings.
 */
export function BriefBody({
  brief,
  run,
  club,
  who,
  snapshotBuiltAt,
  Heading = 'h2',
}: {
  brief: PublishedBrief
  run: BriefRun
  club: ClubProfile
  /** The hitter's position, team and age, as the player card's lead gives them. */
  who: string
  /** When the data the site serves now was built. */
  snapshotBuiltAt: string
  Heading?: 'h2' | 'h4'
}) {
  const numbered = numberedFacts(brief)
  const citations = (factIds: string[]) =>
    factIds.map((id) => {
      const index = numbered.findIndex((fact) => fact.id === id)
      return <CitationChip key={id} fact={numbered[index]!} number={index + 1} />
    })
  const claims = (list: Claim[]) => (
    <ul className={LIST_CLASSES}>
      {list.map((claim, i) => (
        <li key={i}>
          {claim.text}
          {citations(claim.fact_ids)}
        </li>
      ))}
    </ul>
  )
  const section = (heading: string, children: ReactNode, className?: string) => (
    <BriefSection Heading={Heading} heading={heading} className={className}>
      {children}
    </BriefSection>
  )
  return (
    <div className="print:text-[0.6875rem] print:leading-tight">
      <p className="my-0 text-muted-foreground">{who}</p>
      <p className="mt-1 mb-0 max-w-[70ch] type-small text-muted-foreground print:max-w-none print:text-[0.6875rem] print:leading-tight">
        {writtenText(run, club, snapshotBuiltAt)}
      </p>
      {section(
        'Summary',
        <p className="my-0 print:max-w-none">
          {brief.summary.text}
          {citations(brief.summary.fact_ids)}
        </p>,
      )}
      {section('The case for', claims(brief.case_for))}
      {section('The case against', claims(brief.case_against))}
      {section(
        'Development focus areas',
        <ul className={LIST_CLASSES}>
          {brief.development_focus_areas.map((area, i) => (
            <li key={i}>
              <strong>{area.area}.</strong> {area.text}
              {citations(area.fact_ids)}
            </li>
          ))}
        </ul>,
      )}
      {section(
        "What this Brief can't tell you",
        <p className="my-0 print:max-w-none">{WHAT_A_BRIEF_CANT_TELL_YOU}</p>,
      )}
      {section(
        'Facts & sources',
        <ol className="my-0 max-w-none list-none columns-2 gap-x-4 p-0 type-print-table leading-tight [&>li]:my-0">
          {numbered.map((fact, i) => (
            <li key={fact.id} className="break-inside-avoid">
              [{i + 1}] {fact.label}: {fact.display}. {fact.source}
            </li>
          ))}
        </ol>,
        // On screen, each citation opens its own fact.
        'hidden print:block',
      )}
    </div>
  )
}

const LIST_CLASSES = 'my-0 list-disc pl-5 print:max-w-none [&>li]:my-1 print:[&>li]:my-0'

function BriefSection({
  Heading,
  heading,
  className = '',
  children,
}: {
  Heading: 'h2' | 'h4'
  heading: string
  className?: string
  children: ReactNode
}) {
  const id = useId()
  return (
    <section aria-labelledby={id} className={`max-w-[70ch] print:max-w-none ${className}`}>
      <Heading id={id} className="mt-5 mb-1 type-subsection print:mt-1.5 print:mb-0 print:text-xs">
        {heading}
      </Heading>
      {children}
    </section>
  )
}
