/** The connector's Brief: a target's committed Brief word for word, or why there isn't one to give (ADR-0007). */

import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { assumptionsInUse } from '../assumptions.ts'
import {
  BRIEF_BLOCKED,
  BRIEFS_UNAVAILABLE,
  briefTitle,
  noBriefText,
  numberedFacts,
  WHAT_A_BRIEF_CANT_TELL_YOU,
  writtenText,
} from '../brief-text.ts'
import type { Claim, PublishedBrief } from '../briefs.gen.ts'
import type { Briefs } from '../club.ts'
import { findHitter, HITTER_INPUT } from './find-hitter.ts'
import { HITTER, hitterOf } from './hitter-parts.ts'
import { type AnswerContext, CannotAnswer, registerTool } from './tool.ts'

const CLAIM = z.object({
  text: z.string(),
  facts: z.array(z.number()).describe('The numbers of the `facts` it cites.'),
})

const BRIEF = z.object({
  title: z.string(),
  label: z.string().describe('Always say this with the Brief.'),
  written: z.string().describe('Who it was written for, when, and from what data. Pass it on.'),
  summary: CLAIM,
  case_for: z.array(CLAIM),
  case_against: z.array(CLAIM),
  development_focus_areas: z.array(CLAIM.extend({ area: z.string() })),
  cannot_tell_you: z.string().describe("What the Brief hasn't seen. Always include it."),
  facts: z
    .array(z.object({ number: z.number(), label: z.string(), value: z.string(), source: z.string(), url: z.string().optional() }))
    .describe('The facts the claims cite.'),
})

export function registerGetBrief(server: McpServer, context: AnswerContext): void {
  const { club, snapshot, origin } = context
  registerTool(server, context, {
    name: 'get_brief',
    title: 'Get a Brief',
    description:
      `Gets the Acquisition & Development Brief for one of the targets of the ${club.name}: a one-page case for and against ` +
      'acquiring them, written by AI ahead of time and reviewed. Give its text word for word, without rewording or adding ' +
      'to it. Briefs are written at the default assumptions, so this takes none.',
    input: z.strictObject({ hitter: HITTER_INPUT }),
    data: { hitter: HITTER, brief: BRIEF },
    answer({ hitter: named }) {
      const { briefs } = context
      if (briefs === null) throw new CannotAnswer(BRIEFS_UNAVAILABLE)
      const hitter = findHitter(context, named)
      const brief = publishedBriefOf(hitter, briefs, context)
      return {
        data: {
          hitter: hitterOf(hitter, context),
          brief: {
            title: briefTitle(hitter.name),
            label: 'Written by AI, at the default assumptions.',
            written: writtenText(briefs, club, snapshot.built_at),
            ...claimsOf(brief),
            cannot_tell_you: WHAT_A_BRIEF_CANT_TELL_YOU,
          },
        },
        rules: [`How Briefs are written and checked: ${origin}/methodology#briefs`],
        assumptions: assumptionsInUse(club, {}),
        boardPath: `/brief/${hitter.mlbam_id}`,
      }
    },
  })
}

/** `hitter`'s Brief. Throws, saying which, if they aren't a target, have none, or theirs was blocked. */
function publishedBriefOf(
  { mlbam_id, name }: { mlbam_id: number; name: string },
  { briefs }: Briefs,
  { pool }: AnswerContext,
): PublishedBrief {
  if (!pool.targets.includes(mlbam_id)) {
    throw new CannotAnswer(`${name} isn't one of the club's targets, and Briefs are written only for them.`)
  }
  const brief = briefs.find((each) => each.mlbam_id === mlbam_id)
  if (brief === undefined) throw new CannotAnswer(noBriefText(name))
  if (brief.status === 'blocked') {
    throw new CannotAnswer(`The Brief for ${name} was blocked. ${BRIEF_BLOCKED} look_up_hitter has their figures.`)
  }
  return brief
}

/** `brief`'s claims as they're committed, and the facts they cite, numbered as the Brief page numbers them. */
function claimsOf(brief: PublishedBrief) {
  const facts = numberedFacts(brief)
  const claimOf = ({ text, fact_ids }: Claim) => ({
    text,
    facts: fact_ids.map((id) => facts.findIndex((fact) => fact.id === id) + 1),
  })
  return {
    summary: claimOf(brief.summary),
    case_for: brief.case_for.map(claimOf),
    case_against: brief.case_against.map(claimOf),
    development_focus_areas: brief.development_focus_areas.map((area) => ({ area: area.area, ...claimOf(area) })),
    facts: facts.map(({ label, display, source, source_url }, i) => ({
      number: i + 1,
      label,
      value: display,
      source,
      url: source_url ?? undefined,
    })),
  }
}
