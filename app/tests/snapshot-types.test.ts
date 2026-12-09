// @vitest-environment node
/** Seam 2: the snapshot's TypeScript types and the committed JSON Schema. */

import { readFile } from 'node:fs/promises'
import { expect, test } from 'vitest'
import { generateSnapshotTypes, SCHEMA_PATH, TYPES_PATH } from '../scripts/snapshot-types.ts'

test('the committed snapshot types match what the schema generates', async () => {
  const schema = JSON.parse(await readFile(SCHEMA_PATH, 'utf8'))
  const committed = await readFile(TYPES_PATH, 'utf8')

  expect(committed, 'Regenerate them with `pnpm gen:types`').toBe(
    await generateSnapshotTypes(schema),
  )
})
