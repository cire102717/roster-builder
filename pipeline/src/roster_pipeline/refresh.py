"""A refresh: rebuild the snapshot and every club's pool from updated sources and open them as
a `data:` PR, once CI has passed on it, with the diff summary as its description (ADR-0005)."""

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Protocol

from roster_pipeline.build import WRITTEN_FILES, build
from roster_pipeline.clubs import pool_file
from roster_pipeline.contracts import ROWS_FILE, well_formed_rows
from roster_pipeline.trade_reports import TRADE_REPORTS_FILE, well_formed_trade_reports
from roster_pipeline.models import ClubProfile
from roster_pipeline.summary import BuiltSnapshot, diff_summary


class RefreshStopped(Exception):
    """Why a refresh stopped before opening its PR."""


@dataclass(frozen=True)
class CiRun:
    """CI's run on a refresh's branch."""

    passed: bool
    url: str


class Repo(Protocol):
    """git and GitHub, as a refresh uses them."""

    def check_ready(self) -> None:
        """Raise RefreshStopped unless a refresh can start here."""

    def push_branch(self, branch: str, paths: list[Path], message: str) -> None:
        """Commit `paths` to a new branch, which the checkout moves to, and push it."""

    def run_ci(self, branch: str) -> CiRun:
        """Run CI on the branch and wait for it to finish."""

    def open_pull_request(self, branch: str, title: str, body: str, *, draft: bool) -> str:
        """Open a PR from the branch into main, as a draft if `draft`, and return its URL."""

    def delete_branch(self, branch: str) -> None:
        """Delete the branch from GitHub, if it got there. Never raises, so whatever stopped
        the refresh is what's reported."""

    def switch_to_main(self) -> None:
        """Move the checkout back to main. The local branch is kept."""


def refresh(sources_dir: Path, data_dir: Path, repo: Repo, *, clubs: Sequence[ClubProfile],
            built_at: datetime, pipeline_sha: str) -> str:
    """Rebuild the snapshot in `data_dir` from `sources_dir` and the contract rows in `data_dir`,
    and the pool of each of `clubs`, and open them as a `data:` PR.
    Returns the PR's URL. Whatever stops it before the PR is opened, the checkout ends on
    main with the committed files, and the branch isn't left on GitHub.

    If the refreshed pools and the rows disagree, CI can't pass until the rows are drafted, so
    the PR opens as a draft without waiting for CI, and the rows are drafted on its branch."""
    repo.check_ready()
    committed = BuiltSnapshot.read(data_dir, clubs)
    paths = [*(data_dir / name for name in WRITTEN_FILES),
             *(pool_file(data_dir, club.abbreviation) for club in clubs)]
    committed_files = {path: path.read_bytes() for path in paths}
    rows_json = (data_dir / ROWS_FILE).read_text()
    trade_reports_json = (data_dir / TRADE_REPORTS_FILE).read_text()
    try:
        # The build checks every source and writes nothing unless they all pass.
        build(sources_dir, data_dir, clubs=clubs, rows_json=rows_json,
              trade_reports_json=trade_reports_json,
              built_at=built_at, pipeline_sha=pipeline_sha, rows_may_disagree=True)
    except (ValueError, FileNotFoundError) as error:
        raise RefreshStopped(f"The build stopped, so nothing was pushed.\n{error}") from error
    refreshed = BuiltSnapshot.read(data_dir, clubs)
    if _traced(refreshed) == _traced(committed):
        _put_back(committed_files)
        raise RefreshStopped("The refreshed snapshot and manifest are the same as the "
                             "committed ones, so there's nothing to refresh.")
    # Worked out before anything is pushed, so it can't fail on a branch CI has passed.
    summary = diff_summary(committed, refreshed)
    branch = f"data/refresh-{built_at:%Y-%m-%d-%H%M%S}"
    title = f"data: refresh the snapshot, built {built_at:%Y-%m-%d}"
    try:
        repo.push_branch(branch, paths, title)
        if _rows_disagree(refreshed, rows_json, trade_reports_json):
            url = repo.open_pull_request(
                branch, title,
                "Refreshed with `uv run refresh-snapshot`. It's a draft because the clubs' pools "
                "and the contract rows disagree, so CI fails until they agree. Add and remove the "
                "rows each club's section lists on this branch, then rebuild with "
                f"`uv run build-snapshot`.\n\n## Diff summary\n\n{summary}",
                draft=True,
            )
        else:
            ci = repo.run_ci(branch)
            if not ci.passed:
                raise RefreshStopped(f"CI failed on {branch}, so no PR was opened: {ci.url}\n"
                                     f"The branch is deleted from GitHub but kept here, to look "
                                     f"at with: git switch {branch}")
            url = repo.open_pull_request(
                branch, title,
                f"Refreshed with `uv run refresh-snapshot`. CI passed on this commit before the "
                f"PR opened: {ci.url}\n\n## Diff summary\n\n{summary}",
                draft=False,
            )
    # Ctrl-C too: a branch left checked out would stop the next refresh from starting.
    except BaseException:
        repo.delete_branch(branch)
        repo.switch_to_main()
        _put_back(committed_files)
        raise
    repo.switch_to_main()
    return url


def _rows_disagree(built: BuiltSnapshot, rows_json: str, trade_reports_json: str) -> bool:
    """Whether the built pools and the contract rows or trade reports disagree: whether some
    club's target has no contract row, or some contract row or trade report is for no club's
    target (including a hitter who left the snapshot). A row for a hitter who signed overseas is
    for no target, so it disagrees only once they leave the snapshot."""
    targets = {mlbam_id for club_pool in built.pools.values() for mlbam_id in club_pool.targets}
    in_snapshot = {hitter.mlbam_id for hitter in built.snapshot.hitters}
    contract_rows = {row.mlbam_id for row in well_formed_rows(rows_json)
                     if not (row.signed_overseas and row.mlbam_id in in_snapshot)}
    trade_report_rows = {row.mlbam_id for row in well_formed_trade_reports(trade_reports_json)}
    return targets != contract_rows or not (trade_report_rows <= targets)


def _put_back(committed_files: dict[Path, bytes]) -> None:
    for path, contents in committed_files.items():
        path.write_bytes(contents)


def _traced(built: BuiltSnapshot) -> tuple[dict, dict]:
    """What a refresh changes when it changes anything: the snapshot, and what the manifest
    traces it to. When and by which commit it was built don't count, as every build has its
    own. The pools don't count either: CI checks that each committed pool is what the pool
    rules give from the committed snapshot, so they change only when it does."""
    return (built.snapshot.model_dump(exclude={"built_at"}),
            built.manifest.model_dump(exclude={"built_at", "pipeline_sha"}))
