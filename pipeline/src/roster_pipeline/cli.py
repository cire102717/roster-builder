"""`build-snapshot` builds the committed snapshot and every club's pool from the raw source files.
`build-pools` builds every club's pool alone, from the committed snapshot.
`refresh-snapshot` rebuilds the snapshot and the pools and opens them as a `data:` PR, once CI
has passed on it.
`eval-briefs` runs the Brief evaluation set, against recorded responses or the live model.
`generate-briefs` writes a club's Briefs with the live model.
`eval-connector` lists the question check's questions for a club's connector, or asks a live model
them and grades its answers.
`generate-plans` writes a club's Acquisition Plans through the verifier-gated agent harness.
`eval-plans` re-verifies a club's Acquisition Plans and saved traces offline with no model."""

import argparse
from collections.abc import Callable, Iterator, Sequence
from contextlib import contextmanager
import subprocess
import os
import sys
from datetime import UTC, datetime
from pathlib import Path

from pydantic import ValidationError

from roster_pipeline.backtest import baselines, format_error, gate
from roster_pipeline import claude_api
from roster_pipeline.brief_client import ModelUnavailable, RecordedModelClient
from roster_pipeline.brief_cost import MAX_RUN_USD, Budget
from roster_pipeline.brief_eval import format_eval_report, run_eval, select_eval_targets
from roster_pipeline.brief_models import Briefs
from roster_pipeline.build import SNAPSHOT_FILE, WRITTEN_FILES, build, build_pools
from roster_pipeline.clubs import (CLUBS_FOLDER, briefs_file, plans_file, pool_file, read_clubs,
                                   read_pool)
from roster_pipeline.citation_check import names_of_other_clubs
from roster_pipeline.connector_asking import Assistant, VerifiedAssistant, ask_all
from roster_pipeline.model_runner import PRICES, ModelRunner, connect_runner
from roster_pipeline.connector_questions import (ClubData, Question, QuestionSet, format_questions,
                                                 generate_questions)
from roster_pipeline.connector_calls import unexpected_results
from roster_pipeline.connector_client import ConnectorClient, ConnectorError
from roster_pipeline.connector_compare import (format_comparison, repeated,
                                               why_not_comparable, why_unlike)
from roster_pipeline.connector_grading import format_run, grade_run
from roster_pipeline.connector_runs import (DEFAULT_MODEL, RecordedAnswer, RecordedRun, data_mark,
                                            marks_of, read_run, run_file, whats_stale, write_run)
from roster_pipeline.connector_review import review
from roster_pipeline.contracts import ROWS_FILE
from roster_pipeline.trade_reports import TRADE_REPORTS_FILE
from roster_pipeline.generate import generate_briefs, plan_briefs, read_briefs
from roster_pipeline.git_repo import GitRepo
from roster_pipeline.models import ClubProfile, Pool, Snapshot
from roster_pipeline.plan_models import ClubPlans
from roster_pipeline.plan_workflow import (build_plan_worklist, eval_plans, generate_plans,
                                           read_plans, sync_cached_plans, worst_case_plan_cost)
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


def generate_plans_command() -> None:
    parser = argparse.ArgumentParser(
        prog="generate-plans",
        description="Write data/clubs/<club>/plans.json through the verifier-gated agent harness. "
                    "This costs money. An Acquisition Plan whose inputs haven't changed keeps the "
                    "plan on file.",
    )
    parser.add_argument("--club", required=True,
                        help="club abbreviation whose Acquisition Plans to write")
    parser.add_argument("--url",
                        help="the site whose connector (/mcp) the agent harness queries. "
                             "Required except with --dry-run")
    parser.add_argument("--model", choices=list(PRICES), default=claude_api.MODEL_ID,
                        help=f"the model the agent harness calls (default: {claude_api.MODEL_ID})")
    parser.add_argument("--out", type=Path, default=None,
                        help="where to write the club's plans JSON (default: "
                             "data/clubs/<club>/plans.json)")
    _cost_limit_argument(parser)
    parser.add_argument("--dry-run", action="store_true",
                        help="print which Acquisition Plans are needed and what they could cost "
                             "at most, and stop")
    args = parser.parse_args()
    if not args.dry_run and (args.url is None or args.max_cost_usd is None):
        parser.error("--url and --max-cost-usd are required, except with --dry-run")

    club, clubs, snapshot, pool = _club_inputs(args.club)
    path = args.out or plans_file(DATA, club.abbreviation)
    worklist = build_plan_worklist(snapshot, club, pool, model_id=args.model, previous=read_plans(path))
    pending_detail = f" ({', '.join(kind for kind, _ in worklist.pending)})" if worklist.pending else ""
    print(f"{club.abbreviation}: {len(worklist.pending)} Acquisition Plans to write{pending_detail}, "
          f"{len(worklist.current)} already current")
    if args.dry_run:
        ceiling = len(worklist.pending) * worst_case_plan_cost(PRICES[args.model])
        print(f"Model: {args.model}. Worst-case cost ceiling: at most ${ceiling:.2f}. "
              "No model was called.")
        return

    _refuse_in_ci()
    other_clubs = [other for other in clubs if other.abbreviation != club.abbreviation]
    if not worklist.pending:
        sync_cached_plans(worklist, path)
        print(f"All Acquisition Plans in {path} are already current. No model was called.")
        return

    try:
        connector = ConnectorClient(args.url, club)
        connector.list_tools()
    except ConnectorError as error:
        sys.exit(str(error))

    budget = Budget(args.max_cost_usd, PRICES[args.model])
    run = generate_plans(
        worklist,
        runner=_live_runner(args.model),
        connector=connector,
        snapshot=snapshot,
        club=club,
        pool=pool,
        other_clubs=other_clubs,
        budget=budget,
        path=path,
        progress=_print_now,
    )
    print(f"Wrote {run.generated} Acquisition Plans for ${budget.spent:.2f}. {path} now has "
          f"{run.stats.published} published ({run.stats.retried} after repair) and "
          f"{run.stats.blocked} blocked (verifier catches: {run.stats.verifier_catches}, "
          f"recoveries: {run.stats.verifier_recoveries})")
    if run.stopped:
        sys.exit(f"The run stopped early. {run.stopped} Finished Acquisition Plans are saved, and "
                 f"running this again carries on.{UNCOUNTED}")


def eval_plans_command() -> None:
    parser = argparse.ArgumentParser(
        prog="eval-plans",
        description="Re-verify a club's Acquisition Plans and saved traces offline, with zero "
                    "live model calls.",
    )
    parser.add_argument("--club", required=True,
                        help="club abbreviation whose Acquisition Plans to verify")
    parser.add_argument("--plans", type=Path, default=None,
                        help="path to a plans JSON file (default: data/clubs/<club>/plans.json)")
    args = parser.parse_args()

    club, clubs, snapshot, pool = _club_inputs(args.club)
    path = args.plans or plans_file(DATA, club.abbreviation)
    if not path.exists():
        sys.exit(f"No plans file at {path}")
    try:
        plans = ClubPlans.model_validate_json(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, ValidationError, ValueError) as error:
        sys.exit(f"Couldn't read {path}: {error}")

    other_clubs = [other for other in clubs if other.abbreviation != club.abbreviation]
    problems = eval_plans(plans, snapshot=snapshot, club=club, pool=pool, other_clubs=other_clubs)
    status = "PASS" if not problems else "FAIL"
    print(f"{club.abbreviation}: {status} ({plans.model_id}, prompt {plans.prompt_version}) — "
          f"{plans.stats.published} published ({plans.stats.retried} after repair), "
          f"{plans.stats.blocked} blocked, {plans.stats.verifier_catches} verifier catches, "
          f"{plans.stats.verifier_recoveries} recoveries")
    for problem in problems:
        print(f"  - {problem}")
    if problems:
        sys.exit(1)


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
    doing.add_argument("--live", action="store_true",
                       help="ask the model each question once, which costs money, then grade the "
                            "answers and save the run")
    doing.add_argument("--regrade", action="store_true",
                       help="grade a recorded run from its file, without a model")
    doing.add_argument("--review", action="store_true",
                       help="rule on each answer in a recorded run that needs review")
    doing.add_argument("--compare", type=Path, nargs="*", metavar="RUN",
                       help="ask each question three times, which costs money, and set the run "
                            "beside the earlier one given, if any. Given two, compare them "
                            "without a model")
    parser.add_argument("--run", type=Path,
                        help="the recorded run's file. A live run needs a new one to save "
                             "to. Otherwise the default is data/fixtures/question-check-<club>.json")
    parser.add_argument("--url",
                        help="the site whose connector to ask, or to compare with the one a "
                             "recorded run asked. Without it, a recorded run can't approve a "
                             "release")
    parser.add_argument("--model", choices=list(PRICES),
                        help=f"the model a live run asks (default: {DEFAULT_MODEL}, the only one "
                             "that can approve a release)")
    parser.add_argument("--instructions-override", type=Path, metavar="FILE",
                        help="give the model the instructions in this file in a live run, in "
                             "place of the connector's. The run never counts for a release")
    parser.add_argument("--verified", action="store_true",
                        help="run each question through the verifier-gated agent harness in a "
                             "live or comparison run (ADR-0014). Never counts for a connector "
                             "release")
    _cost_limit_argument(parser)
    args = parser.parse_args()
    if args.compare is not None and len(args.compare) > 2:
        parser.error("--compare takes at most two runs")
    asking = args.live or (args.compare is not None and len(args.compare) < 2)
    if not asking and (args.model or args.instructions_override or args.verified):
        parser.error("--model, --instructions-override and --verified are for a live run")
    if asking and None in (args.url, args.run, args.max_cost_usd):
        parser.error("a live run needs --url, --run and --max-cost-usd")

    club, clubs, snapshot, pool = _club_inputs(args.club)
    others = [ClubData(other, read_pool(DATA, other.abbreviation), _briefs_of(other))
              for other in clubs if other.abbreviation != club.abbreviation]
    made = generate_questions(snapshot, ClubData(club, pool, _briefs_of(club)), others)
    if args.list_only:
        print(format_questions(made, snapshot))
        return
    earlier = [(path.name, _recorded_run(path, club)) for path in args.compare or ()]
    for name, run in earlier:
        if why := why_not_comparable(run):
            sys.exit(f"{name} can't be compared: {why}.")
    if len(earlier) == 2:
        _compare_saved(earlier)
        return
    if args.review and not sys.stdin.isatty():
        sys.exit("Run --review in a terminal window: it asks for your rulings.")
    if asking:
        questions = made.questions if args.live else repeated(made.questions)
        for name, run in earlier:
            if why := why_unlike(run, data_mark(DATA, club.abbreviation), questions):
                sys.exit(f"{name} can't be compared: {why}.")
        with _reserved(args.run):
            run = _ask_live(args, made, questions, snapshot)
    else:
        path = args.run or run_file(DATA, club.abbreviation)
        run = _recorded_run(path, club)
        if args.review:
            run = review(run, save=lambda run: write_run(run, path))
    graded = grade_run(run)
    print(format_run(run, graded, _unfit(run, made, club, args.url)))
    if args.compare is not None and not run.stopped:
        if earlier:
            print("\n" + format_comparison([*earlier, (args.run.name, run)]))
        # A comparison is there to be read. It has no result to pass or fail.
        return
    if graded.result != "pass" or run.stopped:
        sys.exit(1)


def _ask_live(args: argparse.Namespace, made: QuestionSet, questions: Sequence[Question],
              snapshot: Snapshot) -> RecordedRun:
    """Asks the model `questions`, which are `made`'s, and saves the run. All that can be
    checked for free comes first."""
    _refuse_in_ci()
    override = None
    if args.instructions_override is not None:
        try:
            override = args.instructions_override.read_text().strip()
        except (OSError, UnicodeDecodeError) as error:
            sys.exit(f"Couldn't read {args.instructions_override}: {error}")
        if not override:
            sys.exit(f"{args.instructions_override} has no instructions in it.")
    try:
        connector = ConnectorClient(args.url, made.club)
        marks = marks_of(connector)
        if wrong := unexpected_results(connector, made.questions):
            sys.exit("The connector doesn't give what today's data should. Build the site again, "
                     "with Briefs on.\n" + "\n".join(wrong))
    except ConnectorError as error:
        sys.exit(str(error))
    for skip in made.skipped:
        print(f"Skipped {skip.id}: {skip.reason}")
    if made.missing:
        print(f"This run won't be able to approve a release. Missing: {', '.join(made.missing)}.")
    model = args.model or DEFAULT_MODEL
    budget = Budget(args.max_cost_usd, PRICES[model])
    hitters = [hitter.name for hitter in snapshot.hitters]
    instructions = override or connector.instructions
    assistant: Assistant | VerifiedAssistant = (
        VerifiedAssistant(_live_runner(model), connector, instructions=instructions, budget=budget,
                          club_name=made.club.name, hitters=hitters)
        if args.verified
        else Assistant(_live_runner(model), connector, instructions=instructions, budget=budget)
    )
    count = 0

    def ask(question: Question) -> RecordedAnswer:
        nonlocal count
        count += 1
        answer = assistant.ask(question)
        repaired = (f", verifier catches: {answer.verifier_catches}"
                    f"{' (recovered)' if answer.verifier_recovered else ''}"
                    if answer.verifier_catches else "")
        _print_now(f"{count} of {len(questions)} [{question.id}]: tool calls: {len(answer.calls)}"
                   f"{repaired} (${budget.spent:.2f} so far)")
        return answer

    run = ask_all(
        RecordedRun(club=made.club.abbreviation, club_name=made.club.name, model=model,
                    instructions_text=connector.instructions, tools_given=assistant.tools,
                    data=data_mark(DATA, made.club.abbreviation), instructions=marks.instructions,
                    tools=marks.tools, hitters=hitters,
                    local=connector.is_local, verified=args.verified,
                    instructions_override=override, answers=[]),
        questions, ask, save=lambda run: write_run(run, args.run))
    print(f"Saved to {args.run}" if run.answers else "No question was answered, so nothing was saved")
    print(f"Cost: ${budget.spent:.2f}{UNCOUNTED if run.stopped else ''}\n")
    return run


def _compare_saved(runs: Sequence[tuple[str, RecordedRun]]) -> None:
    (_, first), (name, second) = runs
    if why := why_unlike(second, first.data, first.questions):
        sys.exit(f"{name} can't be compared: {why}.")
    print(format_comparison(runs))


@contextmanager
def _reserved(path: Path) -> Iterator[None]:
    """Holds `path` for a run about to be paid for, so it's known that the run can be saved there and
    won't replace another. Lets it go if nothing is saved."""
    try:
        path.touch(exist_ok=False)
    except FileExistsError:
        sys.exit(f"There's already a run at {path}. Give --run a new file.")
    except OSError as error:
        sys.exit(f"Can't save a run at {path}: {error.strerror}.")
    try:
        yield
    finally:
        if path.stat().st_size == 0:
            path.unlink()


def _recorded_run(path: Path, club: ClubProfile) -> RecordedRun:
    if not path.exists():
        sys.exit(f"There's no recorded run at {path}")
    run = read_run(path)
    if run.club != club.abbreviation:
        sys.exit(f"{path} is a run for {run.club}, not {club.abbreviation}")
    return run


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


def _refuse_in_ci() -> None:
    if os.environ.get("CI"):
        sys.exit("Live model calls never run in CI.")


def _live_client() -> claude_api.ClaudeApiClient:
    """The client for a run that costs money, which a person has to start and sign in to."""
    _refuse_in_ci()
    try:
        return claude_api.connect()
    except ModelUnavailable as error:
        sys.exit(f"Couldn't sign in. {error}")


def _live_runner(model: str) -> ModelRunner:
    """The model runner for a run that costs money, signed in interactively for `model`."""
    _refuse_in_ci()
    try:
        return connect_runner(model)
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
