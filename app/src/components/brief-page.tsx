import { type ReactNode, useId } from 'react'
import type { Claim, Fact, PublishedBrief } from '../briefs.gen.ts'
import type { Briefs, ClubProfile } from '../club.ts'
import { day } from '../format.ts'
import { CitationChip } from './citation-chip.tsx'

/** What a Brief's page is headed, for `name` if it's about someone. */
export function briefTitle(name?: string): string {
  return name === undefined ? 'Acquisition & Development Brief' : `${name}: Acquisition & Development Brief`
}

/** What a Brief's header says of the file it's from. */
export type BriefRun = Pick<Briefs, 'generated_at' | 'snapshot_built_at'>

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
        Written for the {club.name} on {day(run.generated_at)}, from data built {day(run.snapshot_built_at)}. Every
        dollar figure is at the default assumptions, with the club's default payroll room: changes made on the board
        don't change it.
        {run.snapshot_built_at !== snapshotBuiltAt &&
          ` The board's data has been rebuilt since, on ${day(snapshotBuiltAt)}, so its figures may differ.`}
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
        <p className="my-0 print:max-w-none">
          It knows only the facts it cites. It hasn't seen medical records, scouting reports or video, and doesn't
          know what the player wants or what their team would ask in a trade. The projections are estimates. A language
          model wrote the claims: a check matched each number to a cited fact, but the reasoning is for you to judge.
        </p>,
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

/** The facts `brief` cites, in the order it first cites them, which is how they're numbered. The citation check has
 * made sure each cited ID is among the Brief's facts. */
function numberedFacts(brief: PublishedBrief): Fact[] {
  const cited = [brief.summary, ...brief.case_for, ...brief.case_against, ...brief.development_focus_areas]
  const ids = new Set(cited.flatMap((claim) => claim.fact_ids))
  return [...ids].map((id) => brief.facts.find((fact) => fact.id === id)!)
}
