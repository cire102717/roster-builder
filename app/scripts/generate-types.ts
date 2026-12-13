/** `pnpm gen:types`: writes the snapshot's and the club profile's TypeScript types from the
 * committed JSON Schemas. */

import { writeFile } from 'node:fs/promises'
import { relative } from 'node:path'
import { GENERATED_TYPES } from './generated-types.ts'

for (const { path, generate } of GENERATED_TYPES) {
  await writeFile(path, await generate())
  console.log(`Wrote ${relative(process.cwd(), path)}`)
}
