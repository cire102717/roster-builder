/** `pnpm gen:types`: writes the snapshot's TypeScript types from the committed JSON Schema. */

import { readFile, writeFile } from 'node:fs/promises'
import { relative } from 'node:path'
import { generateSnapshotTypes, SCHEMA_PATH, TYPES_PATH } from './snapshot-types.ts'

const schema = JSON.parse(await readFile(SCHEMA_PATH, 'utf8'))
await writeFile(TYPES_PATH, await generateSnapshotTypes(schema))
console.log(`Wrote ${relative(process.cwd(), TYPES_PATH)}`)
