"""The repo the pipeline runs from and its GitHub remote, through git and gh: the real Repo a
refresh uses. Tests use a fake in its place, because git and GitHub are system edges."""

import re
import subprocess
import time
from pathlib import Path

from roster_pipeline.refresh import CiRun, RefreshStopped

# The workflow with every check a PR needs. Its workflow_dispatch trigger lets a refresh run
# it on a branch before any PR exists.
CI_WORKFLOW = "ci.yml"
# How long to wait for GitHub to list a run it has just been asked to start.
RUN_LISTED_WITHIN_SECONDS = 60


class GitRepo:
    def __init__(self, root: Path):
        self.root = root

    def check_ready(self) -> None:
        """A refresh starts from a clean main that matches GitHub's, with gh logged in, so its
        branch holds nothing but the files the build writes."""
        self._run("gh", "auth", "status")
        branch = self._run("git", "branch", "--show-current")
        if branch != "main":
            raise RefreshStopped(f"A refresh starts from main, and this is "
                                 f"{branch or 'a detached HEAD'}. Switch to main first.")
        if changes := self._run("git", "status", "--porcelain"):
            raise RefreshStopped("A refresh commits only the files the build writes, so the "
                                 f"working tree must be clean. Commit or stash these first:\n"
                                 f"{changes}")
        self._run("git", "fetch", "--quiet", "origin", "main")
        if self._run("git", "rev-parse", "HEAD") != self._run("git", "rev-parse", "origin/main"):
            raise RefreshStopped("main isn't the same as origin/main. Pull first, or merge "
                                 "your commits through a PR.")

    def push_branch(self, branch: str, paths: list[Path], message: str) -> None:
        self._run("git", "switch", "--quiet", "--create", branch)
        self._run("git", "add", "--", *map(str, paths))
        self._run("git", "commit", "--quiet", "--message", message)
        self._run("git", "push", "--quiet", "--set-upstream", "origin", branch)
        print(f"Pushed {branch}.")

    def run_ci(self, branch: str) -> CiRun:
        sha = self._run("git", "rev-parse", "HEAD")
        started = self._run("gh", "workflow", "run", CI_WORKFLOW, "--ref", branch)
        run_id = _run_id(started) or self._listed_run(branch, sha)
        url = self._run("gh", "run", "view", run_id, "--json", "url", "--jq", ".url")
        print(f"CI is running on {branch}: {url}")
        # Not captured, so the checks' progress shows as they run. Its exit status can't
        # tell a failed check from a lost connection, so the run's conclusion decides.
        subprocess.run(["gh", "run", "watch", run_id, "--compact", "--interval", "10"],
                       cwd=self.root)
        conclusion = self._run("gh", "run", "view", run_id, "--json", "status,conclusion",
                               "--jq", '"\\(.status) \\(.conclusion)"')
        if not conclusion.startswith("completed "):
            raise RefreshStopped(f"CI hasn't finished on {branch}, so no PR was opened: {url}")
        return CiRun(passed=conclusion == "completed success", url=url)

    def open_pull_request(self, branch: str, title: str, body: str, *, draft: bool) -> str:
        url = self._run("gh", "pr", "create", "--base", "main", "--head", branch,
                        "--title", title, "--body-file", "-", *(["--draft"] if draft else []),
                        stdin=body)
        return url.splitlines()[-1]

    def delete_branch(self, branch: str) -> None:
        try:
            self._run("git", "push", "--quiet", "origin", "--delete", branch)
        except RefreshStopped:
            print(f"If {branch} is on GitHub, delete it with: git push origin --delete {branch}")

    def switch_to_main(self) -> None:
        self._run("git", "switch", "--quiet", "main")

    def _listed_run(self, branch: str, sha: str) -> str:
        """The ID of the CI run just started on the branch's commit, once GitHub lists it."""
        deadline = time.monotonic() + RUN_LISTED_WITHIN_SECONDS
        while time.monotonic() < deadline:
            if run_id := self._run("gh", "run", "list", "--workflow", CI_WORKFLOW,
                                   "--branch", branch, "--commit", sha,
                                   "--event", "workflow_dispatch", "--limit", "1",
                                   "--json", "databaseId", "--jq", ".[0].databaseId // empty"):
                return run_id
            time.sleep(3)
        raise RefreshStopped(f"CI was started on {branch}, but GitHub hasn't listed the run "
                             f"after {RUN_LISTED_WITHIN_SECONDS} seconds, so no PR was opened.")

    def _run(self, *command: str, stdin: str | None = None) -> str:
        try:
            done = subprocess.run(command, cwd=self.root, input=stdin, capture_output=True,
                                  text=True, check=True)
        except FileNotFoundError as error:
            raise RefreshStopped(f"{command[0]} isn't installed.") from error
        except subprocess.CalledProcessError as error:
            raise RefreshStopped(f"`{' '.join(command[:3])}` failed:\n"
                                 f"{(error.stderr or error.stdout).strip()}") from error
        return done.stdout.strip()


def _run_id(started: str) -> str | None:
    """The run's ID, from the URL `gh workflow run` prints when GitHub returns it."""
    match = re.search(r"/actions/runs/(\d+)", started)
    return match[1] if match else None
