# The derived snapshot is committed to git with a provenance manifest

The app serves a derived snapshot that the Python pipeline builds from the sources. The raw Savant files aren't in git, so CI can't rebuild the snapshot. Instead, the snapshot is committed along with a provenance manifest: source checksums, the pipeline's git SHA, the schema version, the build time and any unmatched players. Each refresh is a `data:` PR whose description includes an auto-generated diff summary, so data changes are reviewed the same way code is. Pydantic models generate a JSON Schema, the TypeScript types are generated from that schema, and a CI contract test checks the committed snapshot against it.

## Considered options

- **Keep the snapshot in Vercel Blob or S3 and fetch it at build time**: harder to audit, and there's no review step for data changes.

## Consequences

- Committing the snapshot publishes data derived from Lahman, which is share-alike. So the snapshot is licensed CC BY-SA 3.0 while the code is MIT. Fields derived from MLB Advanced Media data are marked © MLBAM and excluded from that license.
- CI tests the pipeline on small sample data, not on the real sources.
- Only derived fields ship. A guard keeps raw source data out of the client bundle.
- Each club's pool is committed too, in the club's folder (ADR-0010). It's derived from the committed snapshot, and CI checks it against the pool rules applied to that snapshot, so a stale or hand-edited pool fails. It's licensed as the snapshot is, and all of it is marked © MLBAM. One refresh rebuilds the snapshot and every club's pool, with one manifest and one `data:` PR.
