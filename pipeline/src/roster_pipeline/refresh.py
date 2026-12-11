"""A refresh: rebuild the snapshot from updated sources and open it as a `data:` PR, once CI
has passed on it, with the diff summary as its description (ADR-0005)."""

from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Protocol

from roster_pipeline.build import build
from roster_pipeline.summary import BuiltSnapshot, diff_summary

# The files a build writes, which are all a refresh commits.
DATA_FILES = ("snapshot.json", "snapshot.schema.json", "manifest.json")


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
        """Commit `paths` to a new branch and push it."""

    def run_ci(self, branch: str) -> CiRun:
        """Run CI on the branch and wait for it to finish."""

    def drop_branch(self, branch: str) -> None:
        """Delete the pushed branch."""

    def open_pull_request(self, branch: str, title: str, body: str) -> str:
        """Open a PR from the branch into main, and return its URL."""


def refresh(sources_dir: Path, data_dir: Path, repo: Repo, *, built_at: datetime,
            pipeline_sha: str) -> str:
    """Rebuild the snapshot in `data_dir` from `sources_dir` and open it as a `data:` PR.
    Returns the PR's URL."""
    repo.check_ready()
    committed = BuiltSnapshot.read(data_dir)
    committed_files = {name: (data_dir / name).read_bytes() for name in DATA_FILES}
    try:
        # The build checks every source and writes nothing unless they all pass.
        build(sources_dir, data_dir, built_at=built_at, pipeline_sha=pipeline_sha)
    except (ValueError, FileNotFoundError) as error:
        raise RefreshStopped(f"The build stopped, so nothing was pushed.\n{error}") from error
    refreshed = BuiltSnapshot.read(data_dir)
    if _without_build_time(refreshed.snapshot) == _without_build_time(committed.snapshot):
        for name, contents in committed_files.items():
            (data_dir / name).write_bytes(contents)
        raise RefreshStopped("The refreshed snapshot is the same as the committed one, so "
                             "there's nothing to refresh.")
    branch = f"data/refresh-{built_at:%Y-%m-%d-%H%M}"
    title = f"data: refresh the snapshot, built {built_at:%Y-%m-%d}"
    repo.push_branch(branch, [data_dir / name for name in DATA_FILES], title)
    ci = repo.run_ci(branch)
    if not ci.passed:
        repo.drop_branch(branch)
        raise RefreshStopped(f"CI failed on {branch}, so no PR was opened: {ci.url}\n"
                             f"The branch is deleted from GitHub but kept here, to look at "
                             f"with: git switch {branch}")
    body = (f"Refreshed with `uv run refresh-snapshot`. CI passed on this commit before the "
            f"PR opened: {ci.url}\n\n## Diff summary\n\n{diff_summary(committed, refreshed)}")
    return repo.open_pull_request(branch, title, body)


def _without_build_time(snapshot: dict) -> dict:
    return {key: value for key, value in snapshot.items() if key != "built_at"}
