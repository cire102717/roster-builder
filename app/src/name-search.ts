/** Finding a hitter by name, as the board's name search does. */

import type { Hitter } from './snapshot/snapshot.gen.ts'

/** Whether every word of `search` starts a word of `name`, ignoring case, accents and
 * punctuation: "duran" finds Durán, and "ohearn" O'Hearn. */
export function matchesName(name: string, search: string): boolean {
  const words = nameWords(name)
  return searchWords(search).every((word) => words.some((part) => part.startsWith(word)))
}

/** Whether `search` is the whole of `name`, ignoring what `matchesName` ignores. */
export function isFullName(name: string, search: string): boolean {
  return searchWords(name).join(' ') === searchWords(search).join(' ')
}

/** Whether `search` has anything to find a name by: a letter or a digit. Without one,
 * `matchesName` matches every name. */
export function searchesForName(search: string): boolean {
  return searchWords(search).length > 0
}

/** The words a name can be found by. Each word counts whole and in parts, so "Crow-Armstrong"
 * is "crowarmstrong", "crow" and "armstrong". A run of initials also counts as one word:
 * "J. T." is "jt". */
function nameWords(name: string): string[] {
  const written = fold(name).split(/\s+/).filter(Boolean)
  const words = written.flatMap((word) => [unpunctuated(word), ...word.split(PUNCTUATION)]).filter(Boolean)
  let initials = ''
  for (const word of [...written.map(unpunctuated), '']) {
    if (word.length === 1) initials += word
    else {
      if (initials.length > 1) words.push(initials)
      initials = ''
    }
  }
  return words
}

/** The words of a search, each without its punctuation, so "o'hearn" is "ohearn". */
function searchWords(search: string): string[] {
  return fold(search).split(/\s+/).map(unpunctuated).filter(Boolean)
}

/** `text` in lower case without accents. Decomposing "á" gives "a" and a combining accent,
 * which is dropped. */
function fold(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

// Anything in a name that isn't a letter or a digit: hyphens, apostrophes and periods.
const PUNCTUATION = /[^\p{L}\p{N}]+/u

function unpunctuated(word: string): string {
  return word.replace(new RegExp(PUNCTUATION, 'gu'), '')
}

/** Every hitter `named` could mean: an MLBAM ID, a whole name, or part of one. */
export function hittersNamed(hitters: Hitter[], named: string): Hitter[] {
  if (/^\d+$/.test(named)) return hitters.filter(({ mlbam_id }) => mlbam_id === Number(named))
  if (!searchesForName(named)) return []
  const exact = hitters.filter(({ name }) => isFullName(name, named))
  return exact.length > 0 ? exact : hitters.filter(({ name }) => matchesName(name, named))
}
