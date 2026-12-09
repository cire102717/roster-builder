# Pipeline

Builds the snapshot the app serves from the raw source files, with the provenance manifest that records what went into it. Raw files are downloaded by hand (ADR-0001) and never committed. Only the derived snapshot, its JSON Schema and the manifest are committed (ADR-0005).

## Rebuilding the snapshot

1. Download the **Comma-delimited version** of the Lahman Baseball Database from [SABR](https://sabr.org/lahman-database/).
2. Unzip it and put the CSV files directly in `data/raw/lahman/`.
3. Download the [Chadwick register](https://github.com/chadwickbureau/register) (**Code → Download ZIP**). Put the 16 `data/people-*.csv` files from it directly in `data/raw/chadwick/`. The register's other files aren't used.
4. Commit any changes under `pipeline/` first. The manifest records the pipeline's git commit, and CI rejects a snapshot built from uncommitted code, because nothing could trace it.
5. From this directory, run:

   ```
   uv run build-snapshot
   ```

This writes `data/snapshot.json`, `data/snapshot.schema.json` and `data/manifest.json` at the repo root, and says how many players are unmatched.

If the schema changed, regenerate the app's types from `app/` with `pnpm gen:types`. The app's tests fail until you do.

## Rules

- **Season:** the latest season in the Lahman files.
- **Stints:** a hitter who played for more than one team gets one combined season line.
- **Hitters only:** a player counts as a pitcher, and is left out, when their games pitched are at least half of their total games that season, across all teams. Two-way players and hitters who pitched in a blowout stay in. A player with no Appearances row that season is kept as a hitter; the 2025 release has a few, one with 591 PA.
- **Plate appearances:** players with no plate appearances, such as pure pinch runners, are left out. PA is AB + BB + HBP + SH + SF.
- **Identity:** each hitter is linked to their MLBAM ID through the Chadwick register, by the `bbrefID` in Lahman's People file. Lahman's own `playerID` can't be used: for nine of the 2025 hitters it isn't their Baseball-Reference ID.
- **Unmatched players:** a hitter who can't be linked is left out of the snapshot and listed in the manifest with the reason. Nobody is dropped silently. The reasons are:
  - `no_bbref_id`: Lahman has no `bbrefID` for them (1,275 people in the 2025 release, none of them 2025 hitters).
  - `not_in_register`: the register doesn't have their `bbrefID`.
  - `no_mlbam_id`: the register has them, but with no MLBAM ID.
- **Missing sources stop the build:** so does a batter with no People row, since there'd be no name or ID to list them by.
- **Order:** hitters are listed by Lahman ID so data PRs show clean diffs.
- **Schema version:** `schema_version` changes on every breaking change to the snapshot's shape. The schema is generated from the Pydantic models, so the models are the single source of truth.
- **No unexpected fields:** the models and the schema reject any key they don't define, so a raw source column can't slip into the snapshot.

## Provenance manifest

`data/manifest.json` records what the snapshot was built from:

- `built_at`: when it was built, in UTC. The snapshot carries the same time, which the board shows.
- `pipeline_sha`: the git commit the pipeline ran from, with `-dirty` added if `pipeline/` had uncommitted changes.
- `snapshot_schema_version`: the snapshot's `schema_version`.
- `source_sha256`: a SHA-256 for every source file the build read, by its path under `data/raw/`.
- `unmatched`: the hitters left out because they couldn't be linked, each with one of the reasons above.

The app doesn't read the manifest, so none of it ships to browsers.

## Dependencies

Dependencies are pinned to exact versions, and `uv add` pins new ones the same way. `exclude-newer` in `pyproject.toml` stops uv resolving any release less than three days old, including a transitive one. The cutoff is recorded in `uv.lock` when it's resolved, so the lockfile stays valid as time passes.

## Tests

```
uv run pytest
```

- `tests/test_build.py` drives the pipeline seam with small Lahman and Chadwick files written by `tests/source_files.py`.
- `tests/test_contract.py` checks the committed snapshot against the committed schema, and the schema against the models. It also checks that the committed manifest is valid, matches the snapshot, and was built from committed code.

## Data license

The Lahman Baseball Database is copyright SABR and licensed under [CC BY-SA 3.0](http://creativecommons.org/licenses/by-sa/3.0/). Because the snapshot is derived from it, the snapshot carries the same license.

The Chadwick register is licensed under the [Open Data Commons Attribution License 1.0](https://opendatacommons.org/licenses/by/1-0/). The snapshot's MLBAM IDs come from it, so the board credits it.
