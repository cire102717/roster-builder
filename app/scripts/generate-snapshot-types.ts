/** `pnpm gen:types`: writes the snapshot's TypeScript types from the committed JSON Schema. */

import { writeFile } from 'node:fs/promises'
import { relative } from 'node:path'
import { generateSnapshotTypes, TYPES_PATH } from './snapshot-types.ts'

await writeFile(TYPES_PATH, await generateSnapshotTypes())
console.log(`Wrote ${relative(process.cwd(), TYPES_PATH)}`)
