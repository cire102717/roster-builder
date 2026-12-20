/** Every committed club, for the tests that check each one. */

import { join } from 'node:path'
import { clubFolders, readClubProfile } from '../scripts/club-choice.ts'
import type { ClubProfile } from '../src/club.ts'

// Relative to the app, where the tests run.
const CLUBS_DIR = '../data/clubs'

/** Each club's profile, from its folder in data/clubs, in order of abbreviation. */
export function committedClubs(): ClubProfile[] {
  return clubFolders(CLUBS_DIR).map((club) => readClubProfile(join(CLUBS_DIR, club)))
}
