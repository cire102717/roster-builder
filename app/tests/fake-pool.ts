import type { Pool } from '../src/club.ts'

/** The fake club's pool: no positional needs and no targets. Every route test runs against it
 * unless the test passes a pool of its own, so a page can only show a club's needs or targets by
 * reading the pool it's given. */
export const FAKE_POOL: Pool = { positional_needs: [], targets: [] }
