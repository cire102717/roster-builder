"""Offline Acquisition Plan workflow (`generate-plans` and `eval-plans`, ADR-0014).

Drives `AgentHarness` + `PlanVerifier` against a club's connector (`/mcp`) to build two
contrasting Acquisition Plans (`need-first-fit` and `upside-led-fit`) per club, with
deterministic `input_hash` caching, atomic saves, fail-closed `BlockedPlan` commits, and
offline trace re-verification in CI."""

from collections.abc import Callable, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
import hashlib
import json
from pathlib import Path
from typing import get_args

from jsonschema import Draft202012Validator

from roster_pipeline.agent_harness import AgentHarness
from roster_pipeline.brief_cost import OVERHEAD_TOKENS, Budget, Prices
from roster_pipeline.connector_client import ConnectorClient, ConnectorError
from roster_pipeline.model_runner import ModelRunner, ToolSpec
from roster_pipeline.models import ClubProfile, Pool, Snapshot
from roster_pipeline.plan_models import (
    CBA_SCENARIOS,
    MAX_PLAN_TARGETS,
    MIN_PLAN_TARGETS,
    PLAN_KINDS,
    PLAN_PROMPT_VERSION,
    PLAN_SCHEMA_VERSION,
    BlockedPlan,
    ClubPlans,
    PlanDraft,
    PlanEntry,
    PlanKind,
    PlanRunStats,
    PublishedPlan,
    plans_schema,
)
from roster_pipeline.plan_verifier import PlanVerifier, parse_plan_draft
from roster_pipeline.trace import HarnessLimits, PlanFailureCode, Trace, write_text_atomic

# Execution limits for one Acquisition Plan run inside AgentHarness.
PLAN_LIMITS = HarnessLimits(
    max_turns=12,
    max_tool_calls=24,
    max_output_tokens=8_000,
    max_context_bytes=32_000,
    max_verifier_retries=2,
)

_PLAN_FAILURE_CODES: frozenset[str] = frozenset(get_args(PlanFailureCode))


@dataclass(frozen=True)
class PlanWorklist:
    """Which Acquisition Plans for a club are already current and which need to run."""

    club: str
    snapshot_built_at: datetime
    model_id: str
    previous: ClubPlans | None
    current: list[PlanEntry]
    pending: list[tuple[PlanKind, str]]


@dataclass(frozen=True)
class PlanGenerationRun:
    """Summary of one `generate_plans` execution."""

    generated: int
    stats: PlanRunStats
    stopped: str | None


def plan_input_hash(
    snapshot: Snapshot,
    club: ClubProfile,
    pool: Pool,
    *,
    kind: PlanKind,
    model_id: str,
) -> str:
    """Deterministic SHA-256 of everything one club's Acquisition Plan rests on. Excludes
    `snapshot.built_at` so unchanged target facts keep cached plans."""
    target_ids = set(pool.targets)
    relevant_hitters = [
        hitter.model_dump(mode="json")
        for hitter in snapshot.hitters
        if hitter.mlbam_id in target_ids or hitter.team == club.abbreviation
    ]
    payload = {
        "club": club.model_dump(mode="json"),
        "pool": pool.model_dump(mode="json"),
        "hitters": relevant_hitters,
        "kind": kind,
        "model_id": model_id,
        "prompt_version": PLAN_PROMPT_VERSION,
        "schema_version": PLAN_SCHEMA_VERSION,
    }
    canonical = json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def worst_case_plan_cost(prices: Prices, *, limits: HarnessLimits = PLAN_LIMITS) -> float:
    """Conservative worst-case dollar ceiling for generating one Acquisition Plan."""
    per_turn = prices.cost(limits.max_context_bytes + OVERHEAD_TOKENS, limits.max_output_tokens)
    return limits.max_turns * per_turn


def plan_task_text(club: ClubProfile, *, kind: PlanKind, season: int) -> str:
    """Task instructions and exact `PlanDraft` JSON Schema passed into `AgentHarness.run`."""
    focus = (
        "Build a Need-First Fit Acquisition Plan prioritizing at least two targets at the club's "
        "positional needs with high-certainty upgrades."
        if kind == "need-first-fit"
        else "Build an Upside-Led Fit Acquisition Plan emphasizing at least one upside-flagged "
        "target while covering at least one club positional need."
    )
    scenarios = ", ".join(f"{name}=${per_war}M" for name, per_war in CBA_SCENARIOS)
    draft_schema = json.dumps(PlanDraft.model_json_schema(), indent=2)
    return (
        f"{focus}\n"
        f"Club: {club.name} ({club.abbreviation}). Target season: {season}. "
        f"Exact default payroll room: {club.payroll_room.dollars} dollars.\n"
        f"Requirements:\n"
        f"1. Use the connector tools to inspect club positional needs and "
        f"{MIN_PLAN_TARGETS}–{MAX_PLAN_TARGETS} distinct real non-club pool targets with "
        "parts=['projection', 'contract_and_value'] at default assumptions (no assumptions "
        "override) whose combined 2027 salary fits the club's exact payroll room.\n"
        f"2. Stress-test every chosen target through the connector under all three named CBA "
        f"scenarios ({scenarios} per Projected WAR (approx.)), passing ONLY "
        "assumptions={'perWar': 8}, {'perWar': 10}, and {'perWar': 12} with no other overrides.\n"
        "3. Report exact payroll_room_dollars, exact remaining_payroll_room_dollars, lockout team "
        "abbreviation (or null for a free agent), 'Below the minimum salary' with "
        "valuation_dollars=null for a below-minimum free agent, and salary_2027_dollars=null "
        "(fits_payroll_room=false) if a target leaves before 2027 under a scenario's option rule.\n"
        "4. Never rank, compare, or sum a contract hitter's surplus value against a free agent's "
        "break-even salary, and ground every number in prose in the /mcp tool results or verified "
        "plan totals.\n"
        "5. Include a clear limits_disclosure explaining what this plan can't tell you (no medical "
        "records, scouting reports, or video, and no opposing teams' trade asking prices).\n"
        "6. Return ONLY a valid JSON object matching this exact PlanDraft JSON Schema (zero raw "
        "HTML/Markdown markup and zero other committed club names):\n"
        f"{draft_schema}"
    )


def read_plans(path: Path) -> ClubPlans | None:
    """Reads `plans.json` at `path`, returning None if absent or on a different schema version."""
    if not path.exists():
        return None
    raw = path.read_text(encoding="utf-8")
    if json.loads(raw).get("schema_version") != PLAN_SCHEMA_VERSION:
        return None
    return ClubPlans.model_validate_json(raw)


def write_plans(plans: ClubPlans, path: Path) -> None:
    """Writes `ClubPlans` atomically via temp file + `fsync` + `0o644` + `os.replace`."""
    write_text_atomic(path, plans.model_dump_json(indent=2) + "\n")


def build_plan_worklist(
    snapshot: Snapshot,
    club: ClubProfile,
    pool: Pool,
    *,
    model_id: str,
    previous: ClubPlans | None,
) -> PlanWorklist:
    """Splits a club's two Acquisition Plan kinds into cached current entries and pending work."""
    on_file: dict[tuple[PlanKind, str], PlanEntry] = (
        {(entry.kind, entry.input_hash): entry for entry in previous.plans} if previous else {}
    )
    current: list[PlanEntry] = []
    pending: list[tuple[PlanKind, str]] = []
    for kind in PLAN_KINDS:
        digest = plan_input_hash(snapshot, club, pool, kind=kind, model_id=model_id)
        if cached := on_file.get((kind, digest)):
            current.append(cached)
        else:
            pending.append((kind, digest))
    return PlanWorklist(
        club=club.abbreviation,
        snapshot_built_at=snapshot.built_at,
        model_id=model_id,
        previous=previous,
        current=current,
        pending=pending,
    )


def sync_cached_plans(worklist: PlanWorklist, path: Path) -> bool:
    """Updates `path` when all plans are already cached but stale entries or `snapshot_built_at`
    need refreshing. Returns True if `path` was rewritten."""
    if worklist.pending or worklist.previous is None:
        return False
    entries = {entry.kind: entry for entry in worklist.current}
    ordered = _ordered_entries(entries)
    if (
        len(ordered) < len(worklist.previous.plans)
        or worklist.previous.snapshot_built_at != worklist.snapshot_built_at
    ):
        _save_entries(worklist, entries, path)
        return True
    return False


def generate_plans(
    worklist: PlanWorklist,
    *,
    runner: ModelRunner,
    connector: ConnectorClient,
    snapshot: Snapshot,
    club: ClubProfile,
    pool: Pool,
    other_clubs: Sequence[ClubProfile],
    budget: Budget,
    path: Path,
    limits: HarnessLimits = PLAN_LIMITS,
    progress: Callable[[str], None] = lambda line: None,
) -> PlanGenerationRun:
    """Generates pending Acquisition Plans through `AgentHarness` + `PlanVerifier`, saving
    atomically after each plan."""
    entries: dict[PlanKind, PlanEntry] = {entry.kind: entry for entry in worklist.current}
    stopped: str | None = None
    generated = 0

    if not worklist.pending:
        sync_cached_plans(worklist, path)
        return PlanGenerationRun(generated=0, stats=PlanRunStats.of(_ordered_entries(entries)), stopped=None)

    try:
        tool_specs = tuple(
            ToolSpec(
                name=tool["name"],
                description=tool["description"],
                input_schema=tool["inputSchema"],
            )
            for tool in connector.list_tools()
        )
    except ConnectorError as error:
        return PlanGenerationRun(
            generated=0,
            stats=PlanRunStats.of(_ordered_entries(entries)),
            stopped=f"The connector stopped answering. {error}",
        )

    for kind, input_hash in worklist.pending:
        verifier = PlanVerifier(
            snapshot=snapshot,
            club=club,
            pool=pool,
            other_clubs=other_clubs,
            plan_kind=kind,
        )
        harness = AgentHarness(
            runner,
            connector,
            instructions=connector.instructions,
            limits=limits,
            verifier=verifier,
            tools=tool_specs,
        )
        task = plan_task_text(club, kind=kind, season=snapshot.season + 1)
        trace = harness.run(task, budget=budget)

        if trace.stop_reason == "completed":
            parsed_draft, parse_errors = parse_plan_draft(trace.final_text)
            if parsed_draft is not None and not parse_errors:
                entry: PlanEntry = PublishedPlan(
                    kind=kind,
                    input_hash=input_hash,
                    attempts=max(1, len(trace.all_verifier_events)),
                    plan=parsed_draft,
                    trace=trace,
                )
            else:
                entry = _blocked_plan(kind, input_hash, trace)
            entries[kind] = entry
            generated += 1
            _save_entries(worklist, entries, path)
            progress(
                f"{kind}: {entry.status} after {entry.attempts} attempt(s) "
                f"(${budget.spent:.2f} so far)"
            )
            continue

        if trace.stop_reason in ("verifier_failed", "max_turns", "max_tool_calls", "cut_short"):
            entry = _blocked_plan(kind, input_hash, trace)
            entries[kind] = entry
            generated += 1
            _save_entries(worklist, entries, path)
            progress(
                f"{kind}: blocked ({', '.join(entry.failure_reasons)}) "
                f"(${budget.spent:.2f} so far)"
            )
            continue

        # Cost limit after at least one model turn commits a fail-closed BlockedPlan with trace.
        if trace.stop_reason == "cost_limit" and trace.turns:
            entry = _blocked_plan(kind, input_hash, trace)
            entries[kind] = entry
            generated += 1
            _save_entries(worklist, entries, path)
            progress(
                f"{kind}: blocked on cost limit ({', '.join(entry.failure_reasons)}) "
                f"(${budget.spent:.2f} so far)"
            )
        stopped = trace.stop_detail or trace.stop_reason
        break

    return PlanGenerationRun(
        generated=generated,
        stats=PlanRunStats.of(_ordered_entries(entries)),
        stopped=stopped,
    )


def eval_plans(
    plans: ClubPlans,
    *,
    snapshot: Snapshot,
    club: ClubProfile,
    pool: Pool,
    other_clubs: Sequence[ClubProfile],
) -> list[str]:
    """Re-verifies a committed or recorded `ClubPlans` file and its traces offline with zero live
    model calls. Returns a list of problems (empty when all checks pass)."""
    problems: list[str] = []
    if plans.club != club.abbreviation:
        problems.append(f"plans file is for {plans.club}, not {club.abbreviation}")

    schema = plans_schema()
    serialized = json.loads(plans.model_dump_json())
    for error in Draft202012Validator(schema).iter_errors(serialized):
        problems.append(f"schema: {error.message}")

    present_kinds = {entry.kind for entry in plans.plans}
    for required_kind in PLAN_KINDS:
        if required_kind not in present_kinds:
            problems.append(f"missing required Acquisition Plan kind: {required_kind}")

    for entry in plans.plans:
        if isinstance(entry, BlockedPlan):
            if entry.trace.final_text:
                problems.append(f"{entry.kind}: BlockedPlan trace contains non-empty final_text")
            if not entry.failure_reasons:
                problems.append(f"{entry.kind}: BlockedPlan has no failure_reasons")
            continue

        if entry.trace.stop_reason != "completed":
            problems.append(
                f"{entry.kind}: PublishedPlan trace stop_reason is {entry.trace.stop_reason!r}, "
                "not 'completed'"
            )
        verifier = PlanVerifier(
            snapshot=snapshot,
            club=club,
            pool=pool,
            other_clubs=other_clubs,
            plan_kind=entry.kind,
        )
        result = verifier.verify(entry.plan.model_dump_json(), entry.trace.all_tool_calls)
        for violation in result.violations:
            problems.append(f"{entry.kind} [{violation.code}]: {violation.message}")

        parsed_trace_draft, parse_errors = parse_plan_draft(entry.trace.final_text)
        if parse_errors or parsed_trace_draft != entry.plan:
            problems.append(f"{entry.kind}: PublishedPlan does not match its trace final_text")

    return problems


def _blocked_plan(kind: PlanKind, input_hash: str, trace: Trace) -> BlockedPlan:
    safe_trace = trace if not trace.final_text else trace.model_copy(update={"final_text": ""})
    codes: list[PlanFailureCode] = []
    for event in reversed(safe_trace.all_verifier_events):
        if not event.passed:
            for violation in event.violations:
                if violation.code in _PLAN_FAILURE_CODES and violation.code not in codes:
                    codes.append(violation.code)  # type: ignore[arg-type]
            if codes:
                break
    if not codes:
        codes = ["empty_or_unfinished"]
    return BlockedPlan(
        kind=kind,
        input_hash=input_hash,
        attempts=max(1, len(safe_trace.all_verifier_events)),
        failure_reasons=codes,
        trace=safe_trace,
    )


def _ordered_entries(entries: dict[PlanKind, PlanEntry]) -> list[PlanEntry]:
    return [entries[kind] for kind in PLAN_KINDS if kind in entries]


def _save_entries(
    worklist: PlanWorklist,
    entries: dict[PlanKind, PlanEntry],
    path: Path,
) -> None:
    ordered = _ordered_entries(entries)
    contents = ClubPlans(
        club=worklist.club,
        generated_at=datetime.now(UTC).replace(microsecond=0),
        snapshot_built_at=worklist.snapshot_built_at,
        prompt_version=PLAN_PROMPT_VERSION,
        model_id=worklist.model_id,
        stats=PlanRunStats.of(ordered),
        plans=ordered,
    )
    write_plans(contents, path)
