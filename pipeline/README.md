# Pipeline

Builds the snapshot the app serves from the raw source files. Raw files are downloaded by hand (ADR-0001) and never committed. Only the derived snapshot and its JSON Schema are committed (ADR-0005).

## Rebuilding the snapshot

1. Download the **Comma-delimited version** of the Lahman Baseball Database from [SABR](https://sabr.org/lahman-database/).
2. Unzip it and put the CSV files directly in `data/raw/lahman/`.
3. From this directory, run:

   ```
   uv run build-snapshot
   ```

This writes `data/snapshot.json` and `data/snapshot.schema.json` at the repo root.

If the schema changed, regenerate the app's types from `app/` with `pnpm gen:types`. The app's tests fail until you do.

## Rules

- **Season:** the latest season in the Lahman files.
- **Stints:** a hitter who played for more than one team gets one combined season line.
- **Hitters only:** a player counts as a pitcher, and is left out, when their games pitched are at least half of their total games that season, across all teams. Two-way players and hitters who pitched in a blowout stay in. A player with no Appearances row that season is kept as a hitter; the 2025 release has a few, one with 591 PA.
- **Plate appearances:** players with no plate appearances, such as pure pinch runners, are left out. PA is AB + BB + HBP + SH + SF.
- **Order:** hitters are listed by Lahman ID so data PRs show clean diffs.
- **Schema version:** `schema_version` changes on every breaking change to the snapshot's shape. The schema is generated from the Pydantic models, so the models are the single source of truth.
- **No unexpected fields:** the models and the schema reject any key they don't define, so a raw source column can't slip into the snapshot.

## Dependencies

Dependencies are pinned to exact versions, and `uv add` pins new ones the same way. `exclude-newer` in `pyproject.toml` stops uv resolving any release less than three days old, including a transitive one. The cutoff is recorded in `uv.lock` when it's resolved, so the lockfile stays valid as time passes.

## Tests

```
uv run pytest
```

- `tests/test_build.py` drives the pipeline seam with small Lahman files written by `tests/lahman_sources.py`.
- `tests/test_contract.py` checks the committed snapshot against the committed schema, and the schema against the models.

## Data license

The Lahman Baseball Database is copyright SABR and licensed under [CC BY-SA 3.0](http://creativecommons.org/licenses/by-sa/3.0/). Because the snapshot is derived from it, the snapshot carries the same license.
