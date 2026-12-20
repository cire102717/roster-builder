"""`build-snapshot` builds the committed snapshot from the raw source files.
`refresh-snapshot` rebuilds it and opens it as a `data:` PR, once CI has passed on it."""

import argparse
import subprocess
import sys
from datetime import UTC, datetime
from pathlib import Path

from roster_pipeline.backtest import baselines, format_error, gate
from roster_pipeline.build import WRITTEN_FILES, build
from roster_pipeline.clubs import only_club
from roster_pipeline.git_repo import GitRepo
from roster_pipeline.models import ClubProfile
from roster_pipeline.refresh import RefreshStopped, refresh

REPO_ROOT = Path(__file__).resolve().parents[3]
SOURCES = REPO_ROOT / "data" / "raw"
# The clubs: a folder each, named by the club's abbreviation and holding its club profile, the
# only place the club is defined.
CLUBS_DIR = REPO_ROOT / "data" / "clubs"


def main() -> None:
    parser = argparse.ArgumentParser(
        prog="build-snapshot",
        description="Build the snapshot, its JSON Schema and the provenance manifest "
                    "from the raw source files.",
    )
    _sources_argument(parser)
    parser.add_argument("--out", type=Path, default=REPO_ROOT / "data",
                        help="where to write the snapshot, the schemas and the manifest "
                             "(default: data)")
    args = parser.parse_args()
    pipeline_sha = _pipeline_sha()
    snapshot, manifest = build(args.sources, args.out, club=_club(),
                               built_at=datetime.now(UTC).replace(microsecond=0),
                               pipeline_sha=pipeline_sha)
    *rest, last = WRITTEN_FILES
    print(f"Wrote {', '.join(rest)} and {last} to {args.out}")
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


def refresh_snapshot() -> None:
    parser = argparse.ArgumentParser(
        prog="refresh-snapshot",
        description="Rebuild the snapshot from the raw source files on a new branch, run CI "
                    "on it, and open it as a data: PR with the diff summary once CI passes.",
    )
    _sources_argument(parser)
    args = parser.parse_args()
    try:
        url = refresh(args.sources, REPO_ROOT / "data", GitRepo(REPO_ROOT), club=_club(),
                      built_at=datetime.now(UTC).replace(microsecond=0),
                      pipeline_sha=_pipeline_sha())
    except RefreshStopped as stopped:
        sys.exit(f"The refresh stopped. {stopped}")
    print(f"Opened {url}")


def _club() -> ClubProfile:
    """The club the build serves, its profile checked against its model."""
    return only_club(CLUBS_DIR)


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
