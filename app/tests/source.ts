/** The app's own source, for the checks that can only be made by reading it: jsdom
 * doesn't load stylesheets, so no rendered page can show what one says. */

import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'

/** Every file under `src/` but the generated ones, relative to the app, with its text. */
export function sourceFiles(): Array<{ path: string; text: string }> {
  return readdirSync('src', { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && !entry.name.endsWith('.gen.ts'))
    .map((entry) => relative('.', join(entry.parentPath, entry.name)))
    .map((path) => ({ path, text: readFileSync(path, 'utf8') }))
}
