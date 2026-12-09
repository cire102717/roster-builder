# Pipeline

Builds the snapshot the app serves from the raw source files. Raw files are downloaded by hand and never committed (ADR-0001). The snapshot and its JSON Schema are committed (ADR-0005).

## Rebuilding the snapshot

1. Download the **Comma-delimited version** of the Lahman Baseball Database from [SABR](https://sabr.org/lahman-database/).
2. Unzip it and put the CSV files directly in `data/raw/lahman/`.
3. From this directory, run:

   ```
   uv run build-snapshot
   ```

This writes `data/snapshot.json` and `data/snapshot.schema.json` at the repo root.

## Rules

- **Season:** the latest season in the Lahman files.
- **Stints:** a hitter who played for more than one team gets one combined season line.
- **Hitters only:** a player counts as a pitcher, and is left out, when their games pitched are at least half of their total games that season, across all teams. Two-way players and position players who pitched in a blowout stay in.
- **Plate appearances:** players with no plate appearances, such as pure pinch runners, are left out. PA is AB + BB + HBP + SH + SF.
- **Order:** hitters are listed by Lahman ID so data PRs show clean diffs.
- **Schema version:** `schema_version` changes on every breaking change to the snapshot's shape. The schema is generated from the Pydantic models, so the models are the single source of truth.

## Tests

```
uv run pytest
```

- `tests/test_build.py` drives the pipeline seam with small Lahman files written by `tests/lahman_sources.py`.
- `tests/test_contract.py` checks the committed snapshot against the committed schema, and the schema against the models.

## Data license

The Lahman Baseball Database is copyright SABR and licensed under [CC BY-SA 3.0](http://creativecommons.org/licenses/by-sa/3.0/). Because the snapshot is derived from it, the snapshot carries the same license.
