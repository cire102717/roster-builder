import snapshotJson from '../../../data/snapshot.json'
import type { Snapshot } from './snapshot.gen.ts'

// CI checks both halves of the contract, which is what makes this cast safe: pytest
// validates the snapshot against data/snapshot.schema.json, and Vitest checks that
// the Snapshot type is what that schema generates.
export const committedSnapshot = snapshotJson as Snapshot
