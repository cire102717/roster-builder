"""A refresh: rebuild the snapshot from updated sources and open it as a `data:` PR, once CI
has passed on it, with the diff summary as its description (ADR-0005)."""

from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Protocol

from roster_pipeline.build import WRITTEN_FILES, build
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

    def open_pull_request(self, branch: str, title: str, body: str) -> str:
        """Open a PR from the branch into main, and return its URL."""

    def delete_branch(self, branch: str) -> None:
        """Delete the branch from GitHub, if it got there. Never raises, so whatever stopped
        the refresh is what's reported."""

    def switch_to_main(self) -> None:
        """Move the checkout back to main. The local branch is kept."""


def refresh(sources_dir: Path, data_dir: Path, repo: Repo, *, club: ClubProfile,
            built_at: datetime, pipeline_sha: str) -> str:
    """Rebuild the snapshot in `data_dir` from `sources_dir` for `club` and open it as a
    `data:` PR.
    Returns the PR's URL. Whatever stops it before the PR is opened, the checkout ends on
    main with the committed files, and the branch isn't left on GitHub."""
    repo.check_ready()
    committed = BuiltSnapshot.read(data_dir)
    committed_files = {name: (data_dir / name).read_bytes() for name in WRITTEN_FILES}
    try:
        # The build checks every source and writes nothing unless they all pass.
        build(sources_dir, data_dir, club=club, built_at=built_at, pipeline_sha=pipeline_sha)
    except (ValueError, FileNotFoundError) as error:
        raise RefreshStopped(f"The build stopped, so nothing was pushed.\n{error}") from error
    refreshed = BuiltSnapshot.read(data_dir)
    if _traced(refreshed) == _traced(committed):
        _put_back(data_dir, committed_files)
        raise RefreshStopped("The refreshed snapshot and manifest are the same as the "
                             "committed ones, so there's nothing to refresh.")
    # Worked out before anything is pushed, so it can't fail on a branch CI has passed.
    summary = diff_summary(committed, refreshed)
    branch = f"data/refresh-{built_at:%Y-%m-%d-%H%M%S}"
    title = f"data: refresh the snapshot, built {built_at:%Y-%m-%d}"
    try:
        repo.push_branch(branch, [data_dir / name for name in WRITTEN_FILES], title)
        ci = repo.run_ci(branch)
        if not ci.passed:
            raise RefreshStopped(f"CI failed on {branch}, so no PR was opened: {ci.url}\n"
                                 f"The branch is deleted from GitHub but kept here, to look "
                                 f"at with: git switch {branch}")
        url = repo.open_pull_request(
            branch, title,
            f"Refreshed with `uv run refresh-snapshot`. CI passed on this commit before the "
            f"PR opened: {ci.url}\n\n## Diff summary\n\n{summary}",
        )
    # Ctrl-C too: a branch left checked out would stop the next refresh from starting.
    except BaseException:
        repo.delete_branch(branch)
        repo.switch_to_main()
        _put_back(data_dir, committed_files)
        raise
    repo.switch_to_main()
    return url


def _put_back(data_dir: Path, committed_files: dict[str, bytes]) -> None:
    for name, contents in committed_files.items():
        (data_dir / name).write_bytes(contents)


def _traced(built: BuiltSnapshot) -> tuple[dict, dict]:
    """What a refresh changes when it changes anything: the snapshot, and what the manifest
    traces it to. When and by which commit it was built don't count, as every build has its
    own."""
    return (built.snapshot.model_dump(exclude={"built_at"}),
            built.manifest.model_dump(exclude={"built_at", "pipeline_sha"}))
