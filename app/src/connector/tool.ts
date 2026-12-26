/** What every one of the connector's tools shares: how it's registered, what each answer carries,
 * how it fails, and the one line it logs. */

import type { McpServer, StandardSchemaWithJSON } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { type AssumptionsInUse, shownInUse, shownValue } from '../assumptions.ts'
import type { Briefs, ClubProfile, Pool } from '../club.ts'
import { creditLines, notAffiliated } from '../credits.ts'
import { day } from '../format.ts'
import type { Snapshot } from '../snapshot/snapshot.gen.ts'

/** What the connector answers from: the data the board shows, for the club it's prepared for. */
export interface AnswerContext {
  snapshot: Snapshot
  club: ClubProfile
  pool: Pool
  /** The club's Briefs, or null on a site built without them. */
  briefs: Briefs | null
  /** The site's own origin, which every link in an answer starts with. */
  origin: string
}

/** No answer or error names more hitters than this (ADR-0013). */
export const MOST_HITTERS = 25

/** A request the connector can't answer. Its message goes to the assistant as written, so it says
 * what's wrong and what would work, and holds no number from a partial answer. */
export class CannotAnswer extends Error {}

/** What `answer` gives for each of `items`. If it can't answer for some, it throws one error that says so for all of
 * them, so the assistant hears everything that's wrong at once. */
export function forEach<Item, Answer>(items: Iterable<Item>, answer: (item: Item) => Answer): Answer[] {
  const answers: Answer[] = []
  const wrong = new Set<string>()
  for (const item of items) {
    try {
      answers.push(answer(item))
    } catch (error) {
      if (!(error instanceof CannotAnswer)) throw error
      wrong.add(error.message)
    }
  }
  if (wrong.size > 0) throw new CannotAnswer([...wrong].join(' '))
  return answers
}

/** What every answer carries beside its data. */
const PROVENANCE = {
  club: z.string().describe('The club the board is prepared for.'),
  sources: z.array(z.string()).describe('The rule or source behind the numbers, with the credits to pass on.'),
  assumptions_changed: z
    .array(z.object({ assumption: z.string(), in_use: z.string(), default: z.string() }))
    .describe("Each assumption that differs from the board's default. If there are any, say the answer is a what-if and list them."),
  data_built: z.string().describe("The date the board's data was built. Nothing after it is reflected."),
  notice: z.string(),
  board_url: z.string().describe('The same view on the board, to check the answer against.'),
}

/** A tool's own part of an answer. */
interface ToolAnswer<Data> {
  data: Data
  /** The rule behind each kind of number in `data`. The credits are added to them. */
  rules: string[]
  /** The assumptions it was worked out at. */
  assumptions: AssumptionsInUse
  /** The path and query of the same view on the board. */
  boardPath: string
}

/** Registers a read-only tool that answers from `context`. `answer` returns the tool's data, or throws
 * CannotAnswer. Any other error is a fault, whose detail reaches neither the assistant nor the log. */
export function registerTool<Input extends z.ZodObject, Data extends z.ZodRawShape>(
  server: McpServer,
  context: AnswerContext,
  tool: {
    name: string
    title: string
    description: string
    input: Input
    data: Data
    answer: (input: z.infer<Input>) => ToolAnswer<z.input<z.ZodObject<Data>>>
  },
): void {
  const { snapshot, club, origin } = context
  const outputSchema = z.object({ ...tool.data, ...PROVENANCE })
  server.registerTool(
    tool.name,
    {
      title: tool.title,
      description: tool.description,
      inputSchema: loggingRefusals(tool.name, tool.input),
      outputSchema,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    (input) => {
      try {
        const { data, rules, assumptions, boardPath } = tool.answer(input)
        // Checked here, because the SDK's own check would send the assistant the schema's complaint.
        const answer = outputSchema.parse({
          ...data,
          club: club.name,
          sources: [...rules, ...creditLines(snapshot.season)],
          assumptions_changed: assumptions.changed.map((assumption) => ({
            assumption: assumption.label,
            in_use: shownInUse(assumption),
            default: shownValue(assumption),
          })),
          data_built: `${day(snapshot.built_at)} (UTC)`,
          notice: notAffiliated(club),
          board_url: origin + boardPath,
        })
        log(tool.name, true)
        return { structuredContent: answer, content: [{ type: 'text' as const, text: JSON.stringify(answer) }] }
      } catch (error) {
        log(tool.name, false)
        const text =
          error instanceof CannotAnswer
            ? error.message
            : `The ${club.name} connector couldn't answer because something went wrong on its side. Try again later.`
        return { isError: true, content: [{ type: 'text' as const, text }] }
      }
    },
  )
}

/** `input`, logging each request it refuses. The SDK checks a request against it, and answers one
 * that doesn't fit with an error, before the tool runs. */
function loggingRefusals<Input extends z.ZodObject>(
  tool: string,
  input: Input,
): StandardSchemaWithJSON<z.input<Input>, z.output<Input>> {
  const standard = input['~standard']
  return {
    '~standard': {
      ...standard,
      async validate(value) {
        const result = await standard.validate(value)
        if (result.issues) log(tool, false)
        return result
      },
    },
  } as StandardSchemaWithJSON<z.input<Input>, z.output<Input>>
}

/** The connector's whole log: which tool ran, and whether it worked. What was asked for could show
 * which hitters a club is interested in, so it's never logged (ADR-0013). */
function log(tool: string, worked: boolean): void {
  console.log(JSON.stringify({ connector: tool, worked }))
}
