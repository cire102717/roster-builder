// @vitest-environment node
/** Seam 2: the app's generated types, the snapshot's, the club profile's and the pool's, and the
 * JSON Schemas the pipeline commits for them. */

import { readFile } from 'node:fs/promises'
import { relative } from 'node:path'
import { expect, test } from 'vitest'
import { GENERATED_TYPES } from '../scripts/schema-types.ts'

test('the snapshot, the club profile, the pool, the Briefs and the Acquisition Plans each have types generated from their schema', () => {
  expect(GENERATED_TYPES.map(({ path }) => relative('.', path))).toEqual([
    'src/snapshot/snapshot.gen.ts',
    'src/club.gen.ts',
    'src/pool.gen.ts',
    'src/briefs.gen.ts',
    'src/plans.gen.ts',
  ])
})

test.each(GENERATED_TYPES)('the committed $path matches what its schema generates', async ({ path, generate }) => {
  const committed = await readFile(path, 'utf8')

  expect(committed, 'Regenerate them with `pnpm gen:types`').toBe(await generate())
})
