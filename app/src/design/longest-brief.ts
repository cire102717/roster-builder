/**
 * The longest Brief there can be, made up: three claims in each section, every text as long as data/briefs.schema.json
 * allows, and as many facts. The schema sets no limit on a fact's own text, so these follow the longest the pipeline
 * writes (pipeline/src/roster_pipeline/facts.py), with a trade report's whole sentence among them. The /design page
 * shows it, and the smoke tests print it. tests/brief.test.tsx holds it to the schema's limits.
 */

import type { Claim, Fact, PublishedBrief } from '../briefs.gen.ts'

const WORDS =
  'This claim is made up, and runs as long as any claim can: a real one would weigh what the hitter is projected to do against what a trade would cost the club, and cite the facts it leans on at the end.'

/** `text`, filled out to exactly `length` characters. */
const ofLength = (text: string, length: number) => text.padEnd(length, '.')

const REPORT = {
  label: 'Trade report this offseason',
  display:
    'Sampleville has told other clubs it would listen to offers for its third baseman this winter, and at least four of them have asked about him, though a deal before the season starts is not thought to be close',
  source: 'Snapshot (cited trade report)',
}

const FACTS: Fact[] = Array.from({ length: 24 }, (_, i) => ({
  id: `sample:${i + 1}`,
  value: 1,
  unit: 'count',
  ...[
    { label: '2027 Projected WAR (approx.) upgrade over Sampleville Wanderers best at 3B', display: '+2.8', source: 'Club pool (ADR-0009)' },
    { label: '2027 payroll-fit cost (break-even, minimum floor)', display: '$17.50M', source: 'Default valuation' },
    { label: '2026 hard-hit rate', display: '43.0%', source: 'Snapshot (Baseball Savant Statcast)' },
    { label: 'Projected WAR (approx.) over played valuation horizon', display: '14.2', source: 'Snapshot (Marcel projection)' },
  ][i % 4]!,
  ...(i === 1 && REPORT),
  source_url: i % 4 === 1 ? 'https://www.example.com/report' : null,
}))

// Three facts for each claim, and every fact cited.
const claim = (i: number): Claim => ({
  text: ofLength(WORDS, 200),
  fact_ids: [0, 1, 2].map((n) => FACTS[(i * 3 + n) % FACTS.length]!.id),
})

const area = (i: number) => ({ area: ofLength('Get the ball in the air to the pull side much more often now', 60), ...claim(i) })

export const LONGEST_BRIEF: PublishedBrief = {
  status: 'published',
  mlbam_id: 0,
  name: 'Sample Hitter',
  input_hash: '',
  attempts: 1,
  input_tokens: 0,
  output_tokens: 0,
  summary: claim(0),
  case_for: [claim(1), claim(2), claim(3)],
  case_against: [claim(4), claim(5), claim(6)],
  development_focus_areas: [area(7), area(8), area(9)],
  facts: FACTS,
}
