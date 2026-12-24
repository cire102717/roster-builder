"""Offline evaluation harness for Acquisition & Development Briefs (ADR-0007).

Selects ~15 representative targets from a club's pool (with an explicit reason for each),
runs them through any `BriefModelClient` (`RecordedModelClient` in T7, `BedrockConverseClient`
in T8), and reports passed, retried, blocked and token totals."""

from collections.abc import Callable, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime

from roster_pipeline.brief_client import BriefModelClient, PROMPT_VERSION, produce_brief
from roster_pipeline.brief_models import (
    BRIEF_SCHEMA_VERSION,
    BlockedBrief,
    BriefRunStats,
    Briefs,
    PublishedBrief,
)
from roster_pipeline.facts import (
    DEFAULT_ASSUMPTIONS,
    SurplusValuation,
    build_fact_sheet,
    fits_payroll_room,
    value_contract,
)
from roster_pipeline.models import (
    ClubProfile,
    FreeAgent,
    GuaranteedContract,
    Hitter,
    Pool,
    Snapshot,
    TeamControl,
    TeamControlEstimate,
)

DEFAULT_EVAL_COUNT = 15
LOW_RELIABILITY_THRESHOLD = 0.70


@dataclass(frozen=True)
class EvalTarget:
    """One target chosen for the Brief eval harness, with the reason it is included."""

    mlbam_id: int
    name: str
    position: str
    reason: str


@dataclass(frozen=True)
class EvalOutcome:
    """Outcome of running one eval target through `produce_brief`."""

    target: EvalTarget
    brief: PublishedBrief | BlockedBrief

    @property
    def outcome(self) -> str:
        if isinstance(self.brief, BlockedBrief):
            return "blocked"
        return "passed" if self.brief.attempts == 1 else "retried"


@dataclass(frozen=True)
class EvalReport:
    """Full result of an offline Brief evaluation run."""

    club: str
    model_id: str
    prompt_version: str
    outcomes: tuple[EvalOutcome, ...]
    stats: BriefRunStats

    def to_briefs_file(self, *, snapshot_built_at: datetime, generated_at: datetime | None = None) -> Briefs:
        """Wraps the eval outcomes into a schema-valid `Briefs` container."""
        ordered = sorted((o.brief for o in self.outcomes), key=lambda b: b.mlbam_id)
        return Briefs(
            club=self.club,
            generated_at=generated_at or datetime.now(UTC).replace(microsecond=0),
            snapshot_built_at=snapshot_built_at,
            prompt_version=self.prompt_version,
            model_id=self.model_id,
            stats=self.stats,
            briefs=ordered,
        )


def select_eval_targets(
    snapshot: Snapshot,
    club: ClubProfile,
    pool: Pool,
    *,
    count: int = DEFAULT_EVAL_COUNT,
) -> list[EvalTarget]:
    """Deterministically picks up to `count` diverse targets from `club`'s pool, with a plain
    reason for each selection covering contracts, options, free agents, upside flags, trade
    reports, reliability, payroll fit and positional extremes."""
    hitters_by_id = {h.mlbam_id: h for h in snapshot.hitters}
    pool_hitters = [hitters_by_id[tid] for tid in pool.targets if tid in hitters_by_id]
    needs = {n.position for n in pool.positional_needs}

    valuations = {
        h.mlbam_id: value_contract(
            [(s.season, s.war) for s in h.projection.seasons],
            h.contract,
            DEFAULT_ASSUMPTIONS,
        )
        for h in pool_hitters
        if h.contract is not None
    }

    def has_flag(h: Hitter, rule: str) -> bool:
        return any(f.rule == rule for f in h.upside_flags)

    def has_option(h: Hitter, kind: str) -> bool:
        return (
            h.contract is not None
            and isinstance(h.contract.terms, GuaranteedContract)
            and any(o.kind == kind for o in h.contract.terms.options)
        )

    def surplus_of(h: Hitter) -> float:
        v = valuations[h.mlbam_id]
        return v.surplus_value if isinstance(v, SurplusValuation) else 0.0

    def fits_room(h: Hitter) -> bool:
        return fits_payroll_room(valuations[h.mlbam_id], club.payroll_room.dollars, DEFAULT_ASSUMPTIONS)

    # Ordered archetype slots; each slot picks the first matching unselected target.
    slots: list[tuple[str, Callable[[Hitter], bool], Callable[[Hitter], tuple] | None]] = [
        (
            "Guaranteed contract with a current-offseason trade report",
            lambda h: (
                h.trade_report is not None
                and h.contract is not None
                and isinstance(h.contract.terms, GuaranteedContract)
            ),
            lambda h: (-h.projected_war(2027), h.mlbam_id),
        ),
        (
            "Team control with a current-offseason trade report",
            lambda h: (
                h.trade_report is not None
                and h.contract is not None
                and isinstance(h.contract.terms, TeamControl)
            ),
            lambda h: (-h.projected_war(2027), h.mlbam_id),
        ),
        (
            "Estimated team control with a current-offseason trade report",
            lambda h: (
                h.trade_report is not None
                and h.contract is not None
                and isinstance(h.contract.terms, TeamControlEstimate)
            ),
            lambda h: (-h.projected_war(2027), h.mlbam_id),
        ),
        (
            "Free agent filling a positional need (break-even salary valuation)",
            lambda h: (
                h.contract is not None
                and isinstance(h.contract.terms, FreeAgent)
                and h.position in needs
            ),
            lambda h: (-h.projected_war(2027), h.mlbam_id),
        ),
        (
            "Free agent carrying an upside flag at a non-need position",
            lambda h: (
                h.contract is not None
                and isinstance(h.contract.terms, FreeAgent)
                and bool(h.upside_flags)
            ),
            lambda h: (h.mlbam_id,),
        ),
        (
            "Guaranteed contract with a club option (option rule check)",
            lambda h: has_option(h, "club"),
            lambda h: (-h.projected_war(2027), h.mlbam_id),
        ),
        (
            "Guaranteed contract with a player option (option rule check)",
            lambda h: has_option(h, "player") and h.position in needs,
            lambda h: (-h.projected_war(2027), h.mlbam_id),
        ),
        (
            "Guaranteed contract with negative Projected WAR (approx.) and xwOBA upside flag",
            lambda h: (
                h.contract is not None
                and isinstance(h.contract.terms, GuaranteedContract)
                and h.projected_war(2027) < 0
            ),
            lambda h: (h.projected_war(2027), h.mlbam_id),
        ),
        (
            "High-salary guaranteed contract exceeding default payroll room (DH extreme)",
            lambda h: (
                h.contract is not None
                and isinstance(h.contract.terms, GuaranteedContract)
                and not fits_room(h)
                and h.position == "DH"
            ),
            lambda h: (-h.projected_war(2027), h.mlbam_id),
        ),
        (
            "Catcher carrying the xwOBA ahead of wOBA upside flag",
            lambda h: has_flag(h, "xwoba_ahead_of_woba") and h.position == "C",
            lambda h: (-surplus_of(h), h.mlbam_id),
        ),
        (
            "Non-need regular carrying the xwOBA ahead of wOBA upside flag",
            lambda h: has_flag(h, "xwoba_ahead_of_woba") and h.position not in needs,
            lambda h: (-h.projected_war(2027), h.mlbam_id),
        ),
        (
            "Positional-need regular carrying the hard contact on the ground upside flag",
            lambda h: has_flag(h, "hard_contact_on_the_ground") and h.position in needs,
            lambda h: (-h.projected_war(2027), h.mlbam_id),
        ),
        (
            "Non-need regular carrying the hard contact on the ground upside flag",
            lambda h: has_flag(h, "hard_contact_on_the_ground") and h.position not in needs,
            lambda h: (-h.projected_war(2027), h.mlbam_id),
        ),
        (
            "Low-reliability projection (< 0.70) with team control",
            lambda h: (
                h.projection.reliability < LOW_RELIABILITY_THRESHOLD
                and h.contract is not None
                and isinstance(h.contract.terms, TeamControl)
            ),
            lambda h: (h.projection.reliability, h.mlbam_id),
        ),
        (
            "Low-reliability projection (< 0.70) with estimated team control",
            lambda h: (
                h.projection.reliability < LOW_RELIABILITY_THRESHOLD
                and h.contract is not None
                and isinstance(h.contract.terms, TeamControlEstimate)
            ),
            lambda h: (h.projection.reliability, h.mlbam_id),
        ),
    ]

    chosen: list[EvalTarget] = []
    chosen_ids: set[int] = set()

    for reason, predicate, sort_key in slots:
        if len(chosen) >= count:
            break
        candidates = [h for h in pool_hitters if h.mlbam_id not in chosen_ids and predicate(h)]
        if not candidates:
            continue
        if sort_key is not None:
            candidates.sort(key=sort_key)
        pick = candidates[0]
        chosen_ids.add(pick.mlbam_id)
        chosen.append(
            EvalTarget(
                mlbam_id=pick.mlbam_id,
                name=pick.name,
                position=pick.position,
                reason=reason,
            )
        )

    # Fallback slots for clubs whose pool lacks a specific archetype (e.g., no free agents).
    fallback_slots: list[tuple[str, Callable[[Hitter], bool], Callable[[Hitter], tuple]]] = [
        (
            "Guaranteed contract exceeding default payroll room",
            lambda h: (
                h.contract is not None
                and isinstance(h.contract.terms, GuaranteedContract)
                and not fits_room(h)
            ),
            lambda h: (-h.projected_war(2027), h.mlbam_id),
        ),
        (
            "Highest-surplus team-control target fitting default payroll room",
            lambda h: (
                h.contract is not None
                and isinstance(h.contract.terms, TeamControl)
                and fits_room(h)
            ),
            lambda h: (-surplus_of(h), h.mlbam_id),
        ),
        (
            "Estimated team-control target fitting default payroll room",
            lambda h: (
                h.contract is not None
                and isinstance(h.contract.terms, TeamControlEstimate)
                and fits_room(h)
            ),
            lambda h: (-surplus_of(h), h.mlbam_id),
        ),
        (
            "Additional pool target for eval coverage",
            lambda h: True,
            lambda h: (-h.projected_war(2027), h.mlbam_id),
        ),
    ]

    while len(chosen) < min(count, len(pool_hitters)):
        added = False
        for reason, predicate, sort_key in fallback_slots:
            if len(chosen) >= count:
                break
            candidates = [h for h in pool_hitters if h.mlbam_id not in chosen_ids and predicate(h)]
            if not candidates:
                continue
            candidates.sort(key=sort_key)
            pick = candidates[0]
            chosen_ids.add(pick.mlbam_id)
            chosen.append(
                EvalTarget(
                    mlbam_id=pick.mlbam_id,
                    name=pick.name,
                    position=pick.position,
                    reason=reason,
                )
            )
            added = True
        if not added:
            break

    return chosen


def run_eval(
    snapshot: Snapshot,
    club: ClubProfile,
    pool: Pool,
    client: BriefModelClient,
    *,
    other_club_names: Sequence[str],
    targets: Sequence[EvalTarget] | None = None,
    prompt_version: str = PROMPT_VERSION,
    schema_version: int = BRIEF_SCHEMA_VERSION,
) -> EvalReport:
    """Runs the selected eval targets through `client` and `produce_brief`, returning per-target
    outcomes and aggregate pass/retry/block/token statistics."""
    selected = list(targets) if targets is not None else select_eval_targets(snapshot, club, pool)
    outcomes: list[EvalOutcome] = []
    for target in selected:
        sheet = build_fact_sheet(snapshot, club, pool, target.mlbam_id)
        brief = produce_brief(
            sheet,
            client,
            other_club_names=other_club_names,
            prompt_version=prompt_version,
            schema_version=schema_version,
        )
        outcomes.append(EvalOutcome(target=target, brief=brief))

    passed_first = sum(
        1 for o in outcomes if isinstance(o.brief, PublishedBrief) and o.brief.attempts == 1
    )
    retried = sum(
        1 for o in outcomes if isinstance(o.brief, PublishedBrief) and o.brief.attempts == 2
    )
    blocked = sum(1 for o in outcomes if isinstance(o.brief, BlockedBrief))
    stats = BriefRunStats(
        passed_first_try=passed_first,
        retried=retried,
        published=passed_first + retried,
        blocked=blocked,
        input_tokens=sum(o.brief.input_tokens for o in outcomes),
        output_tokens=sum(o.brief.output_tokens for o in outcomes),
    )
    return EvalReport(
        club=club.abbreviation,
        model_id=client.model_id,
        prompt_version=prompt_version,
        outcomes=tuple(outcomes),
        stats=stats,
    )


def format_eval_report(report: EvalReport) -> str:
    """Formats an `EvalReport` as a plain-text summary for CLI output."""
    lines = [
        f"Brief eval for {report.club} ({len(report.outcomes)} targets, "
        f"model={report.model_id}, prompt={report.prompt_version}):",
    ]
    for idx, item in enumerate(report.outcomes, start=1):
        suffix = (
            f" [{', '.join(item.brief.failure_reasons)}]"
            if isinstance(item.brief, BlockedBrief)
            else ""
        )
        lines.append(
            f"  {idx:2d}. {item.target.name} ({item.target.position}, {item.target.mlbam_id}) "
            f"-> {item.outcome.upper()}{suffix} | {item.target.reason}"
        )
    s = report.stats
    lines.append(
        f"Summary: {s.passed_first_try} passed, {s.retried} retried, {s.blocked} blocked "
        f"({s.published}/{len(report.outcomes)} published; "
        f"{s.input_tokens:,} input tokens, {s.output_tokens:,} output tokens)."
    )
    return "\n".join(lines)
