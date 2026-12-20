/** Every committed club, for the tests that check each one. */

import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ClubProfile } from '../src/club.ts'

// Relative to the app, where the tests run.
const CLUBS_DIR = '../data/clubs'

/** Each club's profile, from its folder in data/clubs, in order of abbreviation. */
export function committedClubs(): ClubProfile[] {
  return readdirSync(CLUBS_DIR)
    .sort()
    .map((folder) => JSON.parse(readFileSync(join(CLUBS_DIR, folder, 'club.json'), 'utf8')) as ClubProfile)
}
