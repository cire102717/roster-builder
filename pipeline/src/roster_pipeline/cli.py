"""`build-snapshot` builds the committed snapshot and every club's pool from the raw source files.
`build-pools` builds every club's pool alone, from the committed snapshot.
`refresh-snapshot` rebuilds the snapshot and the pools and opens them as a `data:` PR, once CI
has passed on it."""

import argparse
import subprocess
import sys
from datetime import UTC, datetime
from pathlib import Path

from roster_pipeline.backtest import baselines, format_error, gate
from roster_pipeline.build import WRITTEN_FILES, build, build_pools
from roster_pipeline.clubs import CLUBS_FOLDER, pool_file, read_clubs, read_pool
from roster_pipeline.contracts import ROWS_FILE
from roster_pipeline.trade_reports import TRADE_REPORTS_FILE
from roster_pipeline.git_repo import GitRepo
from roster_pipeline.models import Pool
from roster_pipeline.refresh import RefreshStopped, refresh

REPO_ROOT = Path(__file__).resolve().parents[3]
DATA = REPO_ROOT / "data"
SOURCES = DATA / "raw"
# The clubs: a folder each, named by the club's abbreviation and holding its club profile, the
# only place the club is defined, and its pool.
CLUBS_DIR = DATA / CLUBS_FOLDER


def main() -> None:
    parser = argparse.ArgumentParser(
        prog="build-snapshot",
        description="Build the snapshot, its JSON Schema, the provenance manifest and every "
                    "club's pool from the raw source files.",
    )
    _sources_argument(parser)
    parser.add_argument("--out", type=Path, default=DATA,
                        help="where to write the snapshot, the schemas and the manifest, and "
                             "each club's pool under clubs/ (default: data)")
    args = parser.parse_args()
    pipeline_sha = _pipeline_sha()
    clubs = read_clubs(CLUBS_DIR)
    snapshot, manifest = build(args.sources, args.out, clubs=clubs,
                               rows_json=(DATA / ROWS_FILE).read_text(),
                               trade_reports_json=(DATA / TRADE_REPORTS_FILE).read_text(),
                               built_at=datetime.now(UTC).replace(microsecond=0),
                               pipeline_sha=pipeline_sha)
    *rest, last = WRITTEN_FILES
    print(f"Wrote {', '.join(rest)} and {last} to {args.out}")
    _print_pools(args.out, {club.abbreviation: read_pool(args.out, club.abbreviation)
                            for club in clubs})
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


def pools() -> None:
    argparse.ArgumentParser(
        prog="build-pools",
        description="Build every club's pool from the committed snapshot and the club's "
                    "profile, without the raw source files or a refresh.",
    ).parse_args()
    _print_pools(DATA, build_pools(DATA))


def refresh_snapshot() -> None:
    parser = argparse.ArgumentParser(
        prog="refresh-snapshot",
        description="Rebuild the snapshot and every club's pool from the raw source files on a "
                    "new branch, run CI on it, and open it as a data: PR with the diff summary "
                    "once CI passes.",
    )
    _sources_argument(parser)
    args = parser.parse_args()
    try:
        url = refresh(args.sources, DATA, GitRepo(REPO_ROOT), clubs=read_clubs(CLUBS_DIR),
                      built_at=datetime.now(UTC).replace(microsecond=0),
                      pipeline_sha=_pipeline_sha())
    except RefreshStopped as stopped:
        sys.exit(f"The refresh stopped. {stopped}")
    print(f"Opened {url}")


def _print_pools(data_dir: Path, written: dict[str, Pool]) -> None:
    """Says where each club's pool in `written`, by abbreviation, was written under `data_dir`,
    and what's in it."""
    if not written:
        print(f"There are no clubs in {CLUBS_DIR}, so no pools were written")
    for abbreviation, pool in written.items():
        needs = ", ".join(need.position for need in pool.positional_needs) or "none"
        print(f"Wrote {pool_file(data_dir, abbreviation)}: positional needs {needs}, and "
              f"{len(pool.targets)} targets")


def _sources_argument(parser: argparse.ArgumentParser) -> None:
    parser.add_argument("--sources", type=Path, default=SOURCES,
                        help="directory holding lahman/, chadwick/ and savant/ (default: data/raw)")


def _pipeline_sha() -> str:
    """The commit the pipeline runs from, suffixed -dirty if pipeline/ has uncommitted changes."""
    sha = _git("rev-parse", "HEAD")
    return f"{sha}-dirty" if _git("status", "--porcelain", "--", "pipeline") else sha


def _git(*args: str) -> str:
    return subprocess.run(["git", "-C", str(REPO_ROOT), *args], check=True,
                          capture_output=True, text=True).stdout.strip()
