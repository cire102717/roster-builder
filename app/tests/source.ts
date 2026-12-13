/** The app's own source, for the checks that can only be made by reading it: what a stylesheet
 * says, since jsdom doesn't load stylesheets, and what a module imports. */

import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'

/** Every file under `src/` but the generated ones, relative to the app, with its text. */
export function sourceFiles(): Array<{ path: string; text: string }> {
  return readdirSync('src', { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && !entry.name.endsWith('.gen.ts'))
    .map((entry) => relative('.', join(entry.parentPath, entry.name)))
    .map((path) => ({ path, text: readFileSync(path, 'utf8') }))
}

// An import or re-export's specifier: `from '…'`, a bare `import '…'`, or `import('…')`.
const SPECIFIER = /(?:\bfrom|\bimport)\s*\(?\s*['"]([^'"]+)['"]/g

/** Everything `path`, a file under the app, imports, followed through the app's own files: each
 * specifier as it's written, whether a package or a relative path. */
export function dependencies(path: string, seen = new Set<string>()): string[] {
  if (seen.has(path)) {
    return []
  }
  seen.add(path)
  return [...readFileSync(path, 'utf8').matchAll(SPECIFIER)].flatMap(([, specifier]) =>
    specifier!.startsWith('.') && /\.tsx?$/.test(specifier!)
      ? [specifier!, ...dependencies(relative('.', join(dirname(path), specifier!)), seen)]
      : [specifier!],
  )
}
