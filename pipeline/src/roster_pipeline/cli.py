"""`build-snapshot` builds the committed snapshot and every club's pool from the raw source files.
`build-pools` builds every club's pool alone, from the committed snapshot.
`refresh-snapshot` rebuilds the snapshot and the pools and opens them as a `data:` PR, once CI
has passed on it.
`eval-briefs` runs the Brief evaluation set, against recorded responses or the live model.
`generate-briefs` writes a club's Briefs with the live model.
`eval-connector` lists the question check's questions for a club's connector, or grades a recorded
run of them."""

import argparse
from collections.abc import Callable
import subprocess
import os
import sys
from datetime import UTC, datetime
from pathlib import Path

from roster_pipeline.backtest import baselines, format_error, gate
from roster_pipeline import claude_api
from roster_pipeline.brief_client import BriefModelClient, ModelUnavailable, RecordedModelClient
from roster_pipeline.brief_cost import MAX_RUN_USD, Budget
from roster_pipeline.brief_eval import format_eval_report, run_eval, select_eval_targets
from roster_pipeline.brief_models import Briefs
from roster_pipeline.build import SNAPSHOT_FILE, WRITTEN_FILES, build, build_pools
from roster_pipeline.clubs import CLUBS_FOLDER, briefs_file, pool_file, read_clubs, read_pool
from roster_pipeline.citation_check import names_of_other_clubs
from roster_pipeline.connector_questions import (ClubData, QuestionSet, format_questions,
                                                 generate_questions)
from roster_pipeline.connector_client import ConnectorClient, ConnectorError
from roster_pipeline.connector_grading import format_run, grade_run
from roster_pipeline.connector_runs import (RecordedRun, data_mark, marks_of, read_run,
                                            run_file, whats_stale)
from roster_pipeline.contracts import ROWS_FILE
from roster_pipeline.trade_reports import TRADE_REPORTS_FILE
from roster_pipeline.generate import generate_briefs, plan_briefs, read_briefs
from roster_pipeline.git_repo import GitRepo
from roster_pipeline.models import ClubProfile, Pool, Snapshot
from roster_pipeline.refresh import RefreshStopped, refresh

REPO_ROOT = Path(__file__).resolve().parents[3]
DATA = REPO_ROOT / "data"
SOURCES = DATA / "raw"
# After the cost of a run that stopped early.
UNCOUNTED = " A call that ended in an error isn't in the cost."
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


def eval_briefs() -> None:
    parser = argparse.ArgumentParser(
        prog="eval-briefs",
        description="Run the ~15-hitter Brief evaluation set for a club, against recorded "
                    "responses or the live model, and report passed, retried and blocked counts.",
    )
    parser.add_argument("--club", required=True,
                        help="club abbreviation whose pool to evaluate")
    parser.add_argument("--recorded", type=Path, default=None,
                        help="path to recorded model responses JSON (default: "
                             "data/fixtures/eval-recorded-<club>.json)")
    parser.add_argument("--list", action="store_true", dest="list_only",
                        help="list the selected eval hitters and the reason for each without "
                             "running a client")
    parser.add_argument("--live", action="store_true",
                        help="call the live model instead, which costs money")
    _cost_limit_argument(parser)
    args = parser.parse_args()
    if args.live and args.max_cost_usd is None:
        parser.error("--live needs --max-cost-usd")

    club, clubs, snapshot, pool = _club_inputs(args.club)
    targets = select_eval_targets(snapshot, club, pool)

    if args.list_only:
        print(f"Eval hitters for {club.abbreviation} ({len(targets)} targets):")
        for idx, target in enumerate(targets, start=1):
            print(f"  {idx:2d}. {target.name} ({target.position}, {target.mlbam_id}) — {target.reason}")
        return

    other_club_names = names_of_other_clubs(club, clubs)
    if args.live:
        budget = Budget(args.max_cost_usd, claude_api.PRICES)
        report = run_eval(snapshot, club, pool, _live_client(),
                          other_club_names=other_club_names, targets=targets, budget=budget,
                          progress=_print_now)
        print(format_eval_report(report))
        print(f"Cost: ${budget.spent:.2f}{UNCOUNTED if report.stopped else ''}")
        return

    recorded_path = args.recorded or (
        DATA / "fixtures" / f"eval-recorded-{club.abbreviation.lower()}.json"
    )
    if not recorded_path.exists():
        sys.exit(f"Recorded responses file not found: {recorded_path}")
    client = RecordedModelClient.from_file(recorded_path)
    report = run_eval(snapshot, club, pool, client, other_club_names=other_club_names,
                      targets=targets)
    print(format_eval_report(report))


def generate_briefs_command() -> None:
    parser = argparse.ArgumentParser(
        prog="generate-briefs",
        description="Write data/clubs/<club>/briefs.json with the live model. This costs money. "
                    "A target whose inputs haven't changed keeps the Brief on file.",
    )
    parser.add_argument("--club", required=True,
                        help="club abbreviation whose targets to write Briefs for")
    parser.add_argument("--max-briefs", type=_positive(int),
                        help="write at most this many Briefs (default: every one that's needed)")
    _cost_limit_argument(parser)
    parser.add_argument("--dry-run", action="store_true",
                        help="print how many Briefs are needed and what they'd cost, and stop")
    args = parser.parse_args()
    if not args.dry_run and args.max_cost_usd is None:
        parser.error("--max-cost-usd is required, except with --dry-run")

    club, clubs, snapshot, pool = _club_inputs(args.club)
    path = briefs_file(DATA, club.abbreviation)
    plan = plan_briefs(snapshot, club, pool, model_id=claude_api.MODEL_ID, previous=read_briefs(path),
                       max_briefs=args.max_briefs)
    print(f"{club.abbreviation}: {len(plan.pending)} Briefs to write, {len(plan.current)} already "
          f"current, {plan.left_out} left for a later run")
    if args.dry_run:
        print(f"Estimated cost: about ${sum(map(claude_api.PRICES.typical, plan.pending)):.2f} if each passes "
              f"first time, and at most ${sum(map(claude_api.PRICES.worst_case, plan.pending)):.2f}. "
              "No model was called.")
        return

    budget = Budget(args.max_cost_usd, claude_api.PRICES)
    run = generate_briefs(plan, _live_client(), budget=budget,
                          other_club_names=names_of_other_clubs(club, clubs), path=path,
                          progress=_print_now)
    print(f"Wrote {run.generated} Briefs for ${budget.spent:.2f}. {path} now has "
          f"{run.stats.published} published ({run.stats.retried} on the retry) and "
          f"{run.stats.blocked} blocked")
    if run.stopped:
        sys.exit(f"The run stopped early. {run.stopped} The finished Briefs are saved, and running "
                 f"this again carries on.{UNCOUNTED}")


def eval_connector() -> None:
    parser = argparse.ArgumentParser(
        prog="eval-connector",
        description="The question check: what an AI assistant should answer from a club's "
                    "connector, and what it must refuse.",
    )
    parser.add_argument("--club", required=True,
                        help="club abbreviation whose connector to check")
    doing = parser.add_mutually_exclusive_group(required=True)
    doing.add_argument("--list", action="store_true", dest="list_only",
                       help="list the questions and what's expected of each, without a model")
    doing.add_argument("--regrade", action="store_true",
                       help="grade a recorded run from its file, without a model")
    parser.add_argument("--run", type=Path,
                        help="the recorded run to grade (default: "
                             "data/fixtures/question-check-<club>.json)")
    parser.add_argument("--url",
                        help="the site whose connector to compare with the one the run asked. "
                             "Without it, the run can't approve a release")
    args = parser.parse_args()

    club, clubs, snapshot, pool = _club_inputs(args.club)
    others = [ClubData(other, read_pool(DATA, other.abbreviation), _briefs_of(other))
              for other in clubs if other.abbreviation != club.abbreviation]
    made = generate_questions(snapshot, ClubData(club, pool, _briefs_of(club)), others)
    if args.list_only:
        print(format_questions(made, snapshot))
        return

    path = args.run or run_file(DATA, club.abbreviation)
    if not path.exists():
        sys.exit(f"There's no recorded run at {path}")
    run = read_run(path)
    if run.club != club.abbreviation:
        sys.exit(f"{path} is a run for {run.club}, not {club.abbreviation}")
    graded = grade_run(run)
    print(format_run(run, graded, _unfit(run, made, club, args.url)))
    if graded.result != "pass":
        sys.exit(1)


def _unfit(run: RecordedRun, made: QuestionSet, club: ClubProfile, url: str | None) -> list[str]:
    """Why `run` no longer counts for a release, whatever its grades."""
    connector = None
    if url is not None:
        try:
            connector = marks_of(ConnectorClient(url, club))
        except ConnectorError as error:
            sys.exit(str(error))
    stale = whats_stale(run, made, data_mark(DATA, club.abbreviation), connector)
    return stale if connector else [*stale, "the connector wasn't compared, which takes --url"]


def _briefs_of(club: ClubProfile) -> Briefs | None:
    return read_briefs(briefs_file(DATA, club.abbreviation))


def _print_now(line: str) -> None:
    """Prints a line of a live run's progress at once, even into a pipe."""
    print(line, flush=True)


def _positive(kind: type) -> Callable[[str], float]:
    """An argparse type for a finite number above 0."""
    def parse(text: str) -> float:
        try:
            value = kind(text)
        except ValueError:
            value = 0
        if not 0 < value < float("inf"):
            raise argparse.ArgumentTypeError(f"{text!r} isn't a number above 0")
        return value
    return parse


def _club_inputs(abbreviation: str) -> tuple[ClubProfile, list[ClubProfile], Snapshot, Pool]:
    """The club with this abbreviation, every club, the committed snapshot and the club's pool."""
    clubs = read_clubs(CLUBS_DIR)
    club = next((c for c in clubs if c.abbreviation == abbreviation), None)
    if club is None:
        known = ", ".join(c.abbreviation for c in clubs) or "none"
        sys.exit(f"Unknown club {abbreviation!r}. Known clubs: {known}")
    snapshot = Snapshot.model_validate_json((DATA / SNAPSHOT_FILE).read_text())
    return club, clubs, snapshot, read_pool(DATA, club.abbreviation)


def _cost_limit_argument(parser: argparse.ArgumentParser) -> None:
    parser.add_argument("--max-cost-usd", type=_run_limit,
                        help="stop before the run could cost more than this. Required for a live "
                             f"run, and at most {MAX_RUN_USD:.0f}")


def _run_limit(text: str) -> float:
    """An argparse type for what a run may spend."""
    limit = _positive(float)(text)
    if limit > MAX_RUN_USD:
        raise argparse.ArgumentTypeError(f"${limit:.2f} is above the most a run may be given, "
                                         f"${MAX_RUN_USD:.2f}")
    return limit


def _live_client() -> BriefModelClient:
    """The client for a run that costs money, which a person has to start and sign in to."""
    if os.environ.get("CI"):
        sys.exit("Live model calls never run in CI.")
    try:
        return claude_api.connect()
    except ModelUnavailable as error:
        sys.exit(f"Couldn't sign in. {error}")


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
