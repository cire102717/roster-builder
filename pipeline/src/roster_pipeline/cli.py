"""`build-snapshot`: builds the committed snapshot from the raw source files."""

import argparse
import subprocess
from datetime import UTC, datetime
from pathlib import Path

from roster_pipeline.backtest import baselines, format_error, gate
from roster_pipeline.build import build

REPO_ROOT = Path(__file__).resolve().parents[3]


def main() -> None:
    parser = argparse.ArgumentParser(
        prog="build-snapshot",
        description="Build the snapshot, its JSON Schema and the provenance manifest "
                    "from the raw source files.",
    )
    parser.add_argument("--sources", type=Path, default=REPO_ROOT / "data" / "raw",
                        help="directory holding lahman/, chadwick/ and savant/ (default: data/raw)")
    parser.add_argument("--out", type=Path, default=REPO_ROOT / "data",
                        help="where to write the snapshot, schema and manifest (default: data)")
    args = parser.parse_args()
    pipeline_sha = _pipeline_sha()
    snapshot, manifest = build(args.sources, args.out,
                               built_at=datetime.now(UTC).replace(microsecond=0),
                               pipeline_sha=pipeline_sha)
    print(f"Wrote snapshot.json, snapshot.schema.json and manifest.json to {args.out}")
    print(f"{len(manifest.unmatched)} unmatched players are listed in the manifest")
    check = manifest.overlap_check
    for season in check.seasons:
        print(f"Overlap check, {season.season}: {season.players_compared} players compared, "
              f"{len(season.differences)} differences within the tolerance of {check.tolerance}")
    if backtest := snapshot.backtest:
        against = " and ".join(f"{format_error(error)} for {name}"
                               for name, error in baselines(backtest).items())
        print(f"Backtest, {backtest.season}: {backtest.hitters_scored} hitters scored. Marcel's "
              f"error is {format_error(backtest.marcel)} "
              f"({format_error(backtest.marcel_as_published)} as published), against {against}")
    for failure in gate(snapshot.backtest):
        print(f"{failure} CI will reject this snapshot.")
    if pipeline_sha.endswith("-dirty"):
        print("pipeline/ has uncommitted changes, so CI will reject this snapshot. "
              "Commit them and build again.")


def _pipeline_sha() -> str:
    """The commit the pipeline runs from, suffixed -dirty if pipeline/ has uncommitted changes."""
    sha = _git("rev-parse", "HEAD")
    return f"{sha}-dirty" if _git("status", "--porcelain", "--", "pipeline") else sha


def _git(*args: str) -> str:
    return subprocess.run(["git", "-C", str(REPO_ROOT), *args], check=True,
                          capture_output=True, text=True).stdout.strip()
