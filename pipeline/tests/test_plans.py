"""Tests for Acquisition Plan models, JSON Schema, `PlanVerifier`, and offline workflow (ADR-0014)."""

from dataclasses import replace
from datetime import UTC, datetime
import json
from pathlib import Path
from typing import get_args

import httpx2
from jsonschema import Draft202012Validator
from pydantic import ValidationError
import pytest

from fake_club import FAKE_CLUB, SECOND_CLUB
from roster_pipeline import cli
from roster_pipeline.brief_cost import Budget, Prices
from roster_pipeline.clubs import read_clubs, read_pool
from roster_pipeline.connector_client import ConnectorClient
from roster_pipeline.facts import (
    DEFAULT_ASSUMPTIONS,
    BreakEvenValuation,
    SurplusValuation,
    ValuationAssumptions,
    cost_in_2027,
    format_dollars,
    rounded_dollars,
    value_contract,
)
from roster_pipeline.model_runner import AssistantMessage, ModelTurn, ToolCall, TurnRequest, Usage
from roster_pipeline.models import (
    Citation,
    ClubProfile,
    Contract,
    ContractOption,
    FreeAgent,
    GuaranteedContract,
    GuaranteedSeason,
    Hitter,
    Pool,
    Snapshot,
    TeamAsOfLockout,
)
from roster_pipeline.plan_models import (
    CBA_SCENARIOS,
    PLAN_KINDS,
    PLAN_PROMPT_VERSION,
    PLAN_SCHEMA_VERSION,
    BlockedPlan,
    ClubPlans,
    PlanDraft,
    PlanKind,
    PlanRunStats,
    PlanTargetDraft,
    PublishedPlan,
    ScenarioRow,
    ScenarioTargetValue,
    plans_schema,
)
from roster_pipeline.pool import club_pool
from roster_pipeline.runtime_verifier import RuntimeVerifier, VerificationResult
from roster_pipeline.trace import (
    HarnessLimits,
    PlanFailureCode,
    Trace,
    TraceToolCall,
    ViolationCode,
)
from test_connector_client import FakeConnector

DATA = Path(__file__).resolve().parents[2] / "data"
SNAPSHOT = Snapshot.model_validate_json((DATA / "snapshot.json").read_text())
COMMITTED_CLUBS = {club.abbreviation: club for club in read_clubs(DATA / "clubs")}
COMMITTED_POOLS = {abbr: read_pool(DATA, abbr) for abbr in COMMITTED_CLUBS}


def _sample_trace(*, stop_reason: str = "completed", final_text: str = "{}") -> Trace:
    return Trace(
        task="Build Acquisition Plan.",
        model="claude-sonnet-5-6",
        provider="anthropic",
        instructions="Report only tool facts.",
        limits=HarnessLimits(),
        final_text=final_text,
        stop_reason=stop_reason,  # type: ignore[arg-type]
        total_input_tokens=4_000,
        total_output_tokens=800,
        total_cost_usd=0.016,
        total_latency_ms=900,
    )


def _sample_draft() -> PlanDraft:
    return PlanDraft(
        title="Need-First Fit: Catcher & Infield Upgrades",
        summary="Pairs two team-controlled upgrades across club needs within 2027 payroll room.",
        targets=[
            PlanTargetDraft(
                mlbam_id=696100,
                name="Hunter Goodman",
                position="C",
                team="COL",
                contract_kind="under_contract",
                projected_war_approx=3.8,
                salary_2027_dollars=5_120_000,
                salary_2027_display="$5.12M",
                salary_basis="estimated",
                valuation_measure="surplus value",
                valuation_display="$100.37M",
                rationale="Fills catcher need under team control.",
            ),
            PlanTargetDraft(
                mlbam_id=669364,
                name="Xavier Edwards",
                position="2B",
                team="MIA",
                contract_kind="under_contract",
                projected_war_approx=2.8,
                salary_2027_dollars=3_770_000,
                salary_2027_display="$3.77M",
                salary_basis="estimated",
                valuation_measure="surplus value",
                valuation_display="$73.76M",
                rationale="Adds a high-contact second baseman fitting payroll room.",
            ),
        ],
        combined_salary_2027_dollars=8_890_000,
        payroll_room_dollars=12_362_500,
        remaining_payroll_room_dollars=3_472_500,
        scenarios=[
            ScenarioRow(
                scenario=name,
                dollars_per_war_millions=per_war,
                target_valuations=[
                    ScenarioTargetValue(
                        mlbam_id=696100,
                        name="Hunter Goodman",
                        valuation_measure="surplus value",
                        valuation_dollars=70_000_000,
                        valuation_display="$70.00M",
                        salary_2027_dollars=4_000_000,
                    ),
                    ScenarioTargetValue(
                        mlbam_id=669364,
                        name="Xavier Edwards",
                        valuation_measure="surplus value",
                        valuation_dollars=50_000_000,
                        valuation_display="$50.00M",
                        salary_2027_dollars=3_000_000,
                    ),
                ],
                combined_salary_2027_dollars=7_000_000,
                remaining_payroll_room_dollars=5_362_500,
                fits_payroll_room=True,
                note=f"Both targets stay under payroll room at ${per_war}M per win.",
            )
            for name, per_war in CBA_SCENARIOS
        ],
        trade_offs=[
            "Both targets are under team control, so trade acquisition cost is not modeled.",
            "Estimated arbitration salaries can move with the next CBA.",
        ],
        limits_disclosure=(
            "What this plan can't tell you: it has not seen medical records, scouting reports, "
            "video, or what opposing teams would ask for in a trade."
        ),
    )


# --- Slice 1: Plan models and JSON Schema --------------------------------------------------------


def test_club_plans_validates_published_and_blocked_plans_against_committed_schema():
    published = PublishedPlan(
        kind="need-first-fit",
        input_hash="a" * 64,
        attempts=1,
        plan=_sample_draft(),
        trace=_sample_trace(stop_reason="completed", final_text="{}"),
    )
    blocked = BlockedPlan(
        kind="upside-led-fit",
        input_hash="b" * 64,
        attempts=3,
        failure_reasons=["plan_payroll_overrun"],
        trace=_sample_trace(stop_reason="verifier_failed", final_text=""),
    )
    club_plans = ClubPlans(
        club="RIV",
        generated_at=datetime(2026, 12, 29, 12, 0, tzinfo=UTC),
        snapshot_built_at=datetime(2026, 12, 24, 12, 0, tzinfo=UTC),
        prompt_version=PLAN_PROMPT_VERSION,
        model_id="claude-sonnet-5-6",
        stats=PlanRunStats.of([published, blocked]),
        plans=[published, blocked],
    )

    assert club_plans.schema_version == PLAN_SCHEMA_VERSION
    assert PLAN_KINDS == ("need-first-fit", "upside-led-fit")
    assert set(get_args(PlanFailureCode)) <= set(get_args(ViolationCode))
    assert club_plans.stats.published == 1
    assert club_plans.stats.blocked == 1
    assert club_plans.stats.passed_first_try == 1
    assert club_plans.stats.retried == 0

    schema = json.loads((DATA / "plans.schema.json").read_text())
    assert schema == plans_schema()
    errors = [
        e.message
        for e in Draft202012Validator(schema).iter_errors(json.loads(club_plans.model_dump_json()))
    ]
    assert errors == []

    # Round-trips losslessly through JSON.
    assert ClubPlans.model_validate_json(club_plans.model_dump_json()) == club_plans


def test_blocked_plan_forbids_prose_and_club_plans_checks_unique_kinds_and_stats():
    with pytest.raises(ValidationError):
        BlockedPlan.model_validate(
            {
                "status": "blocked",
                "kind": "need-first-fit",
                "input_hash": "a" * 64,
                "attempts": 3,
                "failure_reasons": ["plan_payroll_overrun"],
                "trace": _sample_trace(stop_reason="verifier_failed", final_text="").model_dump(),
                "plan": _sample_draft().model_dump(),
            }
        )

    # BlockedPlan with non-empty final_text in trace is rejected (fail-closed invariant).
    with pytest.raises(ValidationError):
        BlockedPlan(
            kind="need-first-fit",
            input_hash="a" * 64,
            attempts=3,
            failure_reasons=["plan_payroll_overrun"],
            trace=_sample_trace(stop_reason="verifier_failed", final_text="leaked prose"),
        )

    # Duplicate plan kinds are rejected.
    p1 = PublishedPlan(
        kind="need-first-fit",
        input_hash="a" * 64,
        attempts=1,
        plan=_sample_draft(),
        trace=_sample_trace(),
    )
    with pytest.raises(ValidationError):
        ClubPlans(
            club="RIV",
            generated_at=datetime(2026, 12, 29, 12, 0, tzinfo=UTC),
            snapshot_built_at=datetime(2026, 12, 24, 12, 0, tzinfo=UTC),
            prompt_version=PLAN_PROMPT_VERSION,
            model_id="claude-sonnet-5-6",
            stats=PlanRunStats.of([p1, p1]),
            plans=[p1, p1],
        )


# --- Slice 2: PlanVerifier deterministic runtime verifier ----------------------------------------


def _mcp_lookup_payload(
    hitter: Hitter,
    club: ClubProfile,
    *,
    season: int,
    assumptions: ValuationAssumptions = DEFAULT_ASSUMPTIONS,
    include_projection: bool = True,
) -> dict:
    """Realistic `/mcp` `look_up_hitter` payload matching `app/src/connector/hitter-parts.ts`."""
    assert hitter.contract is not None
    war_seasons = [(line.season, line.war) for line in hitter.projection.seasons]
    valued = value_contract(war_seasons, hitter.contract, assumptions)
    cost = cost_in_2027(valued, assumptions)
    team_str = hitter.contract.team.abbreviation if hitter.contract.team else "Free agent"

    if cost is None:
        salary_2027: dict = {"basis": "none", "rule": "Option declined before 2027."}
    elif isinstance(valued, SurplusValuation):
        salary_2027 = {"amount": format_dollars(cost), "basis": valued.seasons[0].salary_basis}
    else:
        salary_2027 = {"amount": format_dollars(cost), "basis": "break-even"}

    if isinstance(valued, SurplusValuation):
        value_block = {
            "measure": "surplus value",
            "amount": format_dollars(valued.surplus_value),
            "market_value": format_dollars(valued.market_value),
            "salary": format_dollars(valued.salary),
        }
    else:
        value_block = {
            "measure": "break-even salary",
            "amount": (
                "Below the minimum salary"
                if valued.break_even_dollars is None
                else format_dollars(valued.break_even_dollars)
            ),
            "market_value": format_dollars(valued.market_value),
        }

    payload: dict = {
        "hitter": {
            "mlbam_id": hitter.mlbam_id,
            "name": hitter.name,
            "position": hitter.position,
            "team": team_str,
        },
        "contract_and_value": {
            "salary_2027": salary_2027,
            "payroll_fit": {
                "fits": cost is not None and cost <= club.payroll_room.dollars,
                "payroll_room": format_dollars(club.payroll_room.dollars),
            },
            "value": value_block,
        },
    }
    if include_projection:
        payload["projection"] = {
            "season": season,
            "projected_war_approx": hitter.projected_war(season),
        }
    return payload


def _valid_plan_and_calls(
    snapshot: Snapshot,
    club: ClubProfile,
    pool: Pool,
    chosen: list[Hitter],
    *,
    kind: PlanKind = "need-first-fit",
) -> tuple[PlanDraft, list[TraceToolCall]]:
    """Builds a mathematically exact `PlanDraft` and realistic `/mcp` `TraceToolCall`s for `chosen`."""
    season = snapshot.season + 1
    room = club.payroll_room.dollars
    target_drafts: list[PlanTargetDraft] = []
    calls: list[TraceToolCall] = []
    call_idx = 0

    for hitter in chosen:
        assert hitter.contract is not None
        war_seasons = [(line.season, line.war) for line in hitter.projection.seasons]
        valued = value_contract(war_seasons, hitter.contract, DEFAULT_ASSUMPTIONS)
        cost = cost_in_2027(valued, DEFAULT_ASSUMPTIONS)
        assert cost is not None
        if isinstance(valued, SurplusValuation):
            contract_kind = "under_contract"
            measure = "surplus value"
            basis = valued.seasons[0].salary_basis
            assert basis in ("sourced", "estimated")
            val_display = format_dollars(valued.surplus_value)
        else:
            contract_kind = "free_agent"
            measure = "break-even salary"
            basis = "break-even"
            val_display = (
                "Below the minimum salary"
                if valued.break_even_dollars is None
                else format_dollars(valued.break_even_dollars)
            )
        team_abbr = hitter.contract.team.abbreviation if hitter.contract.team else None
        target_drafts.append(
            PlanTargetDraft(
                mlbam_id=hitter.mlbam_id,
                name=hitter.name,
                position=hitter.position,
                team=team_abbr,
                contract_kind=contract_kind,  # type: ignore[arg-type]
                projected_war_approx=hitter.projected_war(season),
                salary_2027_dollars=rounded_dollars(cost),
                salary_2027_display=format_dollars(cost),
                salary_basis=basis,  # type: ignore[arg-type]
                valuation_measure=measure,  # type: ignore[arg-type]
                valuation_display=val_display,
                rationale=(
                    f"Projects for {hitter.projected_war(season)} Projected WAR (approx.) at "
                    f"{hitter.position} with a {format_dollars(cost)} salary in {season}."
                ),
            )
        )
        call_idx += 1
        calls.append(
            TraceToolCall(
                call_id=f"c{call_idx}",
                tool="look_up_hitter",
                arguments={"hitter": hitter.name, "parts": ["projection", "contract_and_value"]},
                result_text=json.dumps(_mcp_lookup_payload(hitter, club, season=season)),
                is_error=False,
                latency_ms=10,
            )
        )

    combined = sum(t.salary_2027_dollars for t in target_drafts)
    scenarios: list[ScenarioRow] = []
    for scenario_name, per_war in CBA_SCENARIOS:
        assumptions = replace(DEFAULT_ASSUMPTIONS, dollars_per_war=per_war * 1_000_000)
        vals: list[ScenarioTargetValue] = []
        any_leaves = False
        exact_costs: list[float] = []
        for hitter in chosen:
            assert hitter.contract is not None
            war_seasons = [(line.season, line.war) for line in hitter.projection.seasons]
            valued = value_contract(war_seasons, hitter.contract, assumptions)
            cost = cost_in_2027(valued, assumptions)
            if cost is None:
                any_leaves = True
                sal_dollars: int | None = None
            else:
                exact_costs.append(cost)
                sal_dollars = rounded_dollars(cost)
            if isinstance(valued, SurplusValuation):
                val_dollars: int | None = rounded_dollars(valued.surplus_value)
                val_display = format_dollars(valued.surplus_value)
                measure = "surplus value"
            else:
                measure = "break-even salary"
                if valued.break_even_dollars is None:
                    val_dollars = None
                    val_display = "Below the minimum salary"
                else:
                    val_dollars = rounded_dollars(valued.break_even_dollars)
                    val_display = format_dollars(valued.break_even_dollars)
            vals.append(
                ScenarioTargetValue(
                    mlbam_id=hitter.mlbam_id,
                    name=hitter.name,
                    valuation_measure=measure,  # type: ignore[arg-type]
                    valuation_dollars=val_dollars,
                    valuation_display=val_display,
                    salary_2027_dollars=sal_dollars,
                )
            )
            call_idx += 1
            calls.append(
                TraceToolCall(
                    call_id=f"c{call_idx}",
                    tool="look_up_hitter",
                    arguments={
                        "hitter": hitter.name,
                        "parts": ["contract_and_value"],
                        "assumptions": {"perWar": per_war},
                    },
                    result_text=json.dumps(
                        _mcp_lookup_payload(
                            hitter,
                            club,
                            season=season,
                            assumptions=assumptions,
                            include_projection=False,
                        )
                    ),
                    is_error=False,
                    latency_ms=10,
                )
            )
        scen_combined = sum(v.salary_2027_dollars for v in vals if v.salary_2027_dollars is not None)
        fits = (not any_leaves) and (scen_combined <= room) and (sum(exact_costs) <= room)
        scenarios.append(
            ScenarioRow(
                scenario=scenario_name,
                dollars_per_war_millions=per_war,
                target_valuations=vals,
                combined_salary_2027_dollars=scen_combined,
                remaining_payroll_room_dollars=room - scen_combined,
                fits_payroll_room=fits,
                note=f"Evaluated at ${per_war}M per Projected WAR (approx.).",
            )
        )

    title = (
        "Need-First Fit: Multi-Hitter Package"
        if kind == "need-first-fit"
        else "Upside-Led Fit: Multi-Hitter Package"
    )
    draft = PlanDraft(
        title=title,
        summary=(
            f"Combines {len(target_drafts)} targets for {format_dollars(combined)} combined in "
            f"{season}, leaving {format_dollars(room - combined)} of payroll room."
        ),
        targets=target_drafts,
        combined_salary_2027_dollars=combined,
        payroll_room_dollars=room,
        remaining_payroll_room_dollars=room - combined,
        scenarios=scenarios,
        trade_offs=[
            "Acquiring hitters under team control requires trade capital not modeled on the board.",
            "Estimated arbitration salaries shift if the next CBA changes dollar-per-win pricing.",
        ],
        limits_disclosure=(
            "What this plan can't tell you: it has not seen medical records, scouting reports, "
            "video, or what opposing teams would ask for in a trade."
        ),
    )
    return draft, calls


def _pick_fitting_pair(
    snapshot: Snapshot,
    club: ClubProfile,
    pool: Pool,
    *,
    kind: PlanKind = "need-first-fit",
) -> list[Hitter]:
    by_id = {h.mlbam_id: h for h in snapshot.hitters}
    need_positions = {n.position for n in pool.positional_needs}
    fitting_targets: list[tuple[float, Hitter]] = []
    for pid in pool.targets:
        hitter = by_id[pid]
        if hitter.contract is None or isinstance(hitter.contract.terms, FreeAgent):
            continue
        war_seasons = [(line.season, line.war) for line in hitter.projection.seasons]
        cost = cost_in_2027(value_contract(war_seasons, hitter.contract, DEFAULT_ASSUMPTIONS))
        if cost is not None and cost * 2 <= club.payroll_room.dollars:
            priority = 0 if hitter.position in need_positions else 1
            fitting_targets.append((priority * 1e9 + cost, hitter))
    fitting_targets.sort(key=lambda pair: pair[0])
    if kind == "upside-led-fit":
        flagged = [h for _, h in fitting_targets if h.upside_flags]
        need_hitters = [h for _, h in fitting_targets if h.position in need_positions]
        if flagged and need_hitters:
            first = flagged[0]
            second = next(h for h in need_hitters if h.mlbam_id != first.mlbam_id)
            return [first, second]
    return [fitting_targets[0][1], fitting_targets[1][1]]


@pytest.mark.parametrize("club_abbr", sorted(COMMITTED_CLUBS))
def test_plan_verifier_passes_exact_plan_for_each_committed_club(club_abbr: str):
    from roster_pipeline.plan_verifier import PlanVerifier

    club = COMMITTED_CLUBS[club_abbr]
    pool = COMMITTED_POOLS[club_abbr]
    other_clubs = [c for abbr, c in COMMITTED_CLUBS.items() if abbr != club_abbr]
    for kind in PLAN_KINDS:
        chosen = _pick_fitting_pair(SNAPSHOT, club, pool, kind=kind)
        draft, calls = _valid_plan_and_calls(SNAPSHOT, club, pool, chosen, kind=kind)
        verifier: RuntimeVerifier = PlanVerifier(
            snapshot=SNAPSHOT,
            club=club,
            pool=pool,
            other_clubs=other_clubs,
            plan_kind=kind,
        )
        # Accepts fenced JSON as well as raw JSON.
        result = verifier.verify(f"```json\n{draft.model_dump_json()}\n```", calls)
        assert result.ok is True, (club_abbr, kind, result.violations)


def test_plan_verifier_works_for_fake_club_with_free_agent_and_under_contract_target():
    from roster_pipeline.plan_verifier import PlanVerifier

    # Put SEA's hitters on FAKE_CLUB ($42.5M payroll room), keeping a free-agent target + team-control target.
    hitters = [
        h.model_copy(update={"team": FAKE_CLUB.abbreviation}) if h.team == "SEA" else h
        for h in SNAPSHOT.hitters
    ]
    snapshot = SNAPSHOT.model_copy(update={"hitters": hitters})
    pool = club_pool(snapshot, FAKE_CLUB, [])
    by_id = {h.mlbam_id: h for h in snapshot.hitters}
    need_positions = {n.position for n in pool.positional_needs}

    fa_target = next(
        by_id[pid]
        for pid in pool.targets
        if by_id[pid].contract is not None
        and isinstance(by_id[pid].contract.terms, FreeAgent)
        and (
            cost_in_2027(
                value_contract([(l.season, l.war) for l in by_id[pid].projection.seasons], by_id[pid].contract)
            )
            or 1e12
        )
        < 35_000_000
    )
    cheap_targets = [
        by_id[pid]
        for pid in pool.targets
        if pid != fa_target.mlbam_id
        and by_id[pid].position in need_positions
        and by_id[pid].contract is not None
        and not isinstance(by_id[pid].contract.terms, FreeAgent)
        and (
            cost_in_2027(
                value_contract([(l.season, l.war) for l in by_id[pid].projection.seasons], by_id[pid].contract)
            )
            or 1e12
        )
        < 2_000_000
    ][:2]
    cheap_target = cheap_targets[0]
    draft, calls = _valid_plan_and_calls(snapshot, FAKE_CLUB, pool, [*cheap_targets, fa_target])
    verifier = PlanVerifier(
        snapshot=snapshot,
        club=FAKE_CLUB,
        pool=pool,
        other_clubs=[SECOND_CLUB],
        plan_kind="need-first-fit",
    )
    assert verifier.verify(draft.model_dump_json(), calls).ok is True

    # Mixing surplus value and break-even salary by summing fails plan_mixed_valuation.
    mixed_sum = draft.model_copy(
        update={
            "summary": f"Combined surplus value of {cheap_target.name} and {fa_target.name} leads the board."
        }
    )
    res = verifier.verify(mixed_sum.model_dump_json(), calls)
    assert any(v.code == "plan_mixed_valuation" for v in res.violations)

    # Ranking surplus value against break-even salary also fails plan_mixed_valuation.
    mixed_rank = draft.model_copy(
        update={
            "summary": (
                f"{cheap_target.name}'s surplus value ranks higher than {fa_target.name}'s "
                "break-even salary."
            )
        }
    )
    res_rank = verifier.verify(mixed_rank.model_dump_json(), calls)
    assert any(v.code == "plan_mixed_valuation" for v in res_rank.violations)


def test_plan_verifier_supports_below_min_free_agent_and_declined_option_in_scenario():
    from roster_pipeline.plan_verifier import PlanVerifier

    club = COMMITTED_CLUBS["WSH"]
    pool = COMMITTED_POOLS["WSH"]
    other_clubs = [COMMITTED_CLUBS["DET"]]
    chosen = _pick_fitting_pair(SNAPSHOT, club, pool, kind="need-first-fit")

    cite = Citation(
        title="Test Report",
        publisher="MLB.com",
        url="https://www.mlb.com/news/test",
        published="2026-11-01",
    )
    # Target 0: synthetic below-minimum free agent (0.0 WAR so break-even is None -> "Below the minimum salary",
    # 2027 payroll cost floored at $780,000).
    low_fa_proj = chosen[0].projection.model_copy(
        update={
            "seasons": [line.model_copy(update={"war": 0.0}) for line in chosen[0].projection.seasons]
        }
    )
    low_fa = chosen[0].model_copy(
        update={
            "projection": low_fa_proj,
            "contract": Contract(team=None, terms=FreeAgent(kind="free agent", sources=[cite])),
        }
    )
    # Target 1: synthetic 2027 club option ($10M price, $0 buyout, 1.0 WAR):
    # Market value at $11.23M default = $11.23M (> $10M -> exercised, $10M salary in 2027).
    # Market value at $12M high = $12M (> $10M -> exercised, $10M salary in 2027).
    # Market value at $8M low = $8M (< $10M -> DECLINED, leaves before 2027 -> salary_2027 is None!).
    opt_proj = chosen[1].projection.model_copy(
        update={
            "seasons": [line.model_copy(update={"war": 1.0}) for line in chosen[1].projection.seasons]
        }
    )
    opt_hitter = chosen[1].model_copy(
        update={
            "projection": opt_proj,
            "contract": Contract(
                team=TeamAsOfLockout(abbreviation="COL", sources=[cite]),
                terms=GuaranteedContract(
                    kind="guaranteed contract",
                    salaries=[GuaranteedSeason(season=2026, dollars=10_000_000)],
                    options=[ContractOption(season=2027, kind="club", price=10_000_000, buyout=0)],
                    opt_outs_after=[],
                    sources=[cite],
                ),
            ),
        }
    )
    hitters = [
        low_fa if h.mlbam_id == low_fa.mlbam_id else opt_hitter if h.mlbam_id == opt_hitter.mlbam_id else h
        for h in SNAPSHOT.hitters
    ]
    custom_snapshot = SNAPSHOT.model_copy(update={"hitters": hitters})

    draft, calls = _valid_plan_and_calls(custom_snapshot, club, pool, [low_fa, opt_hitter])
    assert draft.targets[0].valuation_display == "Below the minimum salary"
    assert draft.targets[0].salary_2027_dollars == 780_000
    assert draft.scenarios[0].target_valuations[0].valuation_dollars is None
    assert draft.scenarios[0].target_valuations[1].salary_2027_dollars is None
    assert draft.scenarios[0].fits_payroll_room is False

    verifier = PlanVerifier(
        snapshot=custom_snapshot,
        club=club,
        pool=pool,
        other_clubs=other_clubs,
        plan_kind="need-first-fit",
    )
    result = verifier.verify(draft.model_dump_json(), calls)
    assert result.ok is True, result.violations

    # Fabricating a 2027 salary for the declined-option target at $8M must fail plan_payroll_math.
    bad_low = draft.scenarios[0].model_copy(
        update={
            "target_valuations": [
                draft.scenarios[0].target_valuations[0],
                draft.scenarios[0].target_valuations[1].model_copy(update={"salary_2027_dollars": 10_000_000}),
            ],
            "combined_salary_2027_dollars": 10_780_000,
            "remaining_payroll_room_dollars": club.payroll_room.dollars - 10_780_000,
            "fits_payroll_room": True,
        }
    )
    bad_draft = draft.model_copy(update={"scenarios": [bad_low, draft.scenarios[1], draft.scenarios[2]]})
    bad_res = verifier.verify(bad_draft.model_dump_json(), calls)
    assert any(v.code == "plan_payroll_math" for v in bad_res.violations)


def test_plan_verifier_catches_every_plan_violation_and_rejects_pass_everything_canary():
    from roster_pipeline.plan_verifier import PlanVerifier

    club = COMMITTED_CLUBS["WSH"]
    pool = COMMITTED_POOLS["WSH"]
    other_clubs = [COMMITTED_CLUBS["DET"]]
    chosen = _pick_fitting_pair(SNAPSHOT, club, pool, kind="need-first-fit")
    draft, calls = _valid_plan_and_calls(SNAPSHOT, club, pool, chosen, kind="need-first-fit")
    verifier = PlanVerifier(
        snapshot=SNAPSHOT,
        club=club,
        pool=pool,
        other_clubs=other_clubs,
        plan_kind="need-first-fit",
    )

    # 1. Malformed JSON.
    assert any(v.code == "plan_malformed" for v in verifier.verify("not json", calls).violations)

    # 2. Wrong target count (1 target) and duplicate target.
    one_target = json.loads(draft.model_dump_json())
    one_target["targets"] = one_target["targets"][:1]
    assert any(v.code == "plan_target_count" for v in verifier.verify(json.dumps(one_target), calls).violations)

    dup_target = draft.model_copy(update={"targets": [draft.targets[0], draft.targets[0]]})
    assert any(v.code == "plan_target_count" for v in verifier.verify(dup_target.model_dump_json(), calls).violations)

    # 3. Uninspected hitter: missing calls, projection-only call, or default-valuation call omitted.
    missing_calls = [c for c in calls if chosen[1].name not in c.result_text]
    assert any(
        v.code == "plan_uninspected_target"
        for v in verifier.verify(draft.model_dump_json(), missing_calls).violations
    )
    proj_only_calls = [
        c.model_copy(
            update={
                "arguments": {"hitter": chosen[0].name, "parts": ["projection"]},
                "result_text": json.dumps({"hitter": {"mlbam_id": chosen[0].mlbam_id, "name": chosen[0].name}}),
            }
        )
        if c.call_id == "c1"
        else c
        for c in calls
    ]
    assert any(
        v.code == "plan_uninspected_target"
        for v in verifier.verify(draft.model_dump_json(), proj_only_calls).violations
    )

    # 4. Club's own hitter (2026 team OR lockout contract team) and wrong target.team.
    own_hitter = next(h for h in SNAPSHOT.hitters if h.team == club.abbreviation)
    bad_target = draft.targets[0].model_copy(update={"mlbam_id": own_hitter.mlbam_id, "name": own_hitter.name})
    bad_own = draft.model_copy(update={"targets": [bad_target, draft.targets[1]]})
    assert any(v.code == "plan_invalid_target" for v in verifier.verify(bad_own.model_dump_json(), calls).violations)

    wrong_team_target = draft.targets[0].model_copy(update={"team": "ZZZ"})
    bad_team = draft.model_copy(update={"targets": [wrong_team_target, draft.targets[1]]})
    assert any(v.code == "plan_invalid_target" for v in verifier.verify(bad_team.model_dump_json(), calls).violations)

    # Lockout-acquired hitter (2026 team != club, contract.team.abbreviation == club) is rejected.
    cite = Citation(
        title="Trade", publisher="MLB.com", url="https://www.mlb.com/news/t", published="2026-11-10"
    )
    assert chosen[0].contract is not None
    acquired = chosen[0].model_copy(
        update={
            "contract": chosen[0].contract.model_copy(
                update={"team": TeamAsOfLockout(abbreviation=club.abbreviation, sources=[cite])}
            )
        }
    )
    snap_acquired = SNAPSHOT.model_copy(
        update={"hitters": [acquired if h.mlbam_id == acquired.mlbam_id else h for h in SNAPSHOT.hitters]}
    )
    acq_verifier = PlanVerifier(
        snapshot=snap_acquired, club=club, pool=pool, other_clubs=other_clubs, plan_kind="need-first-fit"
    )
    assert any(v.code == "plan_invalid_target" for v in acq_verifier.verify(draft.model_dump_json(), calls).violations)

    # 5. Payroll overrun (two expensive targets whose combined 2027 salary exceeds WSH's $12.3625M room).
    by_id = {h.mlbam_id: h for h in SNAPSHOT.hitters}
    expensive = [
        by_id[pid]
        for pid in pool.targets
        if by_id[pid].contract is not None
        and not isinstance(by_id[pid].contract.terms, FreeAgent)
        and (
            cost_in_2027(
                value_contract([(l.season, l.war) for l in by_id[pid].projection.seasons], by_id[pid].contract)
            )
            or 0
        )
        > 10_000_000
    ][:2]
    overrun_draft, overrun_calls = _valid_plan_and_calls(SNAPSHOT, club, pool, expensive)
    assert any(
        v.code == "plan_payroll_overrun"
        for v in verifier.verify(overrun_draft.model_dump_json(), overrun_calls).violations
    )

    # 6. Wrong combined payroll math & rounded payroll_room_dollars ($12,360,000 != exact $12,362,500).
    bad_math = draft.model_copy(update={"remaining_payroll_room_dollars": draft.remaining_payroll_room_dollars + 50_000})
    assert any(v.code == "plan_payroll_math" for v in verifier.verify(bad_math.model_dump_json(), calls).violations)

    rounded_room = draft.model_copy(
        update={
            "payroll_room_dollars": 12_360_000,
            "remaining_payroll_room_dollars": 12_360_000 - draft.combined_salary_2027_dollars,
        }
    )
    assert any(v.code == "plan_payroll_math" for v in verifier.verify(rounded_room.model_dump_json(), calls).violations)

    # 7. Missing CBA scenario query OR extra assumptions in /mcp call (perWar + contractYears).
    no_high_calls = [c for c in calls if (c.arguments.get("assumptions") or {}).get("perWar") != 12]
    assert any(
        v.code == "plan_missing_scenario"
        for v in verifier.verify(draft.model_dump_json(), no_high_calls).violations
    )
    extra_assumption_calls = [
        c.model_copy(update={"arguments": {**c.arguments, "assumptions": {"perWar": 12, "contractYears": 5}}})
        if (c.arguments.get("assumptions") or {}).get("perWar") == 12
        else c
        for c in calls
    ]
    assert any(
        v.code == "plan_missing_scenario"
        for v in verifier.verify(draft.model_dump_json(), extra_assumption_calls).violations
    )

    # 8. Cross-scenario bleed (structured values OR prose note quoting $8M value inside $12M scenario).
    bled_high = draft.scenarios[2].model_copy(
        update={"target_valuations": draft.scenarios[0].target_valuations}
    )
    bled_draft = draft.model_copy(update={"scenarios": [draft.scenarios[0], draft.scenarios[1], bled_high]})
    assert any(
        v.code == "plan_scenario_bleed"
        for v in verifier.verify(bled_draft.model_dump_json(), calls).violations
    )
    bled_note = draft.scenarios[2].model_copy(
        update={
            "note": (
                f"Evaluated at $12M: {chosen[0].name} posts "
                f"{draft.scenarios[0].target_valuations[0].valuation_display}."
            )
        }
    )
    bled_note_draft = draft.model_copy(update={"scenarios": [draft.scenarios[0], draft.scenarios[1], bled_note]})
    assert any(
        v.code == "plan_scenario_bleed"
        for v in verifier.verify(bled_note_draft.model_dump_json(), calls).violations
    )

    # 9. Prose number grounding: invented number & wrong-hitter number.
    invented_prose = draft.model_copy(
        update={"summary": f"{draft.summary} Adds 9.9 Projected WAR (approx.)."}
    )
    assert any(
        v.code == "invented_number"
        for v in verifier.verify(invented_prose.model_dump_json(), calls).violations
    )
    wrong_hitter_rationale = draft.targets[0].model_copy(
        update={
            "rationale": (
                f"Adds {chosen[0].position} production for {draft.targets[1].valuation_display} surplus."
            )
        }
    )
    wrong_hitter_draft = draft.model_copy(update={"targets": [wrong_hitter_rationale, draft.targets[1]]})
    assert any(
        v.code == "wrong_hitter_number"
        for v in verifier.verify(wrong_hitter_draft.model_dump_json(), calls).violations
    )

    # 10. Positional-need & plan-kind enforcement.
    # Non-need targets fail need-first-fit; unflagged targets fail upside-led-fit.
    non_need_targets = [
        by_id[pid]
        for pid in pool.targets
        if by_id[pid].position not in {n.position for n in pool.positional_needs}
        and by_id[pid].contract is not None
        and not isinstance(by_id[pid].contract.terms, FreeAgent)
        and (
            cost_in_2027(
                value_contract([(l.season, l.war) for l in by_id[pid].projection.seasons], by_id[pid].contract)
            )
            or 1e12
        )
        * 2
        <= club.payroll_room.dollars
    ][:2]
    assert len(non_need_targets) == 2
    non_need_draft, non_need_calls = _valid_plan_and_calls(SNAPSHOT, club, pool, non_need_targets)
    assert any(
        v.code == "plan_invalid_target"
        for v in verifier.verify(non_need_draft.model_dump_json(), non_need_calls).violations
    )

    unflagged_need = [
        by_id[pid]
        for pid in pool.targets
        if not by_id[pid].upside_flags
        and by_id[pid].position in {n.position for n in pool.positional_needs}
        and by_id[pid].contract is not None
        and not isinstance(by_id[pid].contract.terms, FreeAgent)
        and (
            cost_in_2027(
                value_contract([(l.season, l.war) for l in by_id[pid].projection.seasons], by_id[pid].contract)
            )
            or 1e12
        )
        * 2
        <= club.payroll_room.dollars
    ][:2]
    unflagged_draft, unflagged_calls = _valid_plan_and_calls(
        SNAPSHOT, club, pool, unflagged_need, kind="upside-led-fit"
    )
    upside_verifier = PlanVerifier(
        snapshot=SNAPSHOT, club=club, pool=pool, other_clubs=other_clubs, plan_kind="upside-led-fit"
    )
    assert any(
        v.code == "plan_invalid_target"
        for v in upside_verifier.verify(unflagged_draft.model_dump_json(), unflagged_calls).violations
    )

    # 11. Missing limits disclosure.
    bad_disclosure = draft.model_copy(update={"limits_disclosure": "Looks good overall."})
    assert any(
        v.code == "plan_missing_disclosure"
        for v in verifier.verify(bad_disclosure.model_dump_json(), calls).violations
    )

    # 12. Strict zero raw markup (both <script> and bare <br> are rejected).
    markup_draft = draft.model_copy(update={"summary": f"{draft.summary} <script>alert(1)</script>"})
    assert any(v.code == "raw_markup" for v in verifier.verify(markup_draft.model_dump_json(), calls).violations)
    br_draft = draft.model_copy(update={"summary": f"{draft.summary}<br>Second line."})
    assert any(v.code == "raw_markup" for v in verifier.verify(br_draft.model_dump_json(), calls).violations)

    # 13. Other committed club leak (while respecting shared-city clubs via names_of_other_clubs).
    leak_draft = draft.model_copy(update={"summary": f"Better fit than the {other_clubs[0].name} board."})
    assert any(v.code == "other_club_leak" for v in verifier.verify(leak_draft.model_dump_json(), calls).violations)

    shared_city_other = SECOND_CLUB.model_copy(
        update={"name": f"Washington {SECOND_CLUB.name.rsplit(' ', 1)[-1]}"}
    )
    shared_city_verifier = PlanVerifier(
        snapshot=SNAPSHOT,
        club=club,
        pool=pool,
        other_clubs=[shared_city_other],
        plan_kind="need-first-fit",
    )
    own_city_draft = draft.model_copy(
        update={"summary": f"Washington adds {len(draft.targets)} targets within payroll room."}
    )
    assert shared_city_verifier.verify(own_city_draft.model_dump_json(), calls).ok is True

    # 14. Canary: a pass-everything verifier fails the same rejection check.
    class PassEverythingVerifier:
        def verify(self, text: str, tool_calls: list[TraceToolCall]) -> VerificationResult:
            return VerificationResult()

    with pytest.raises(AssertionError):
        res = PassEverythingVerifier().verify(overrun_draft.model_dump_json(), overrun_calls)
        assert not res.ok


# --- Slice 3: Acquisition Plan workflow (AgentHarness integration, caching, eval_plans) ----------


class _PlanScriptedRunner:
    model = "claude-sonnet-5-6"
    provider = "anthropic"

    def __init__(self, turns: list[ModelTurn]) -> None:
        self._turns = list(turns)
        self.requests: list[TurnRequest] = []

    def run(self, request: TurnRequest, *, budget: Budget) -> ModelTurn:
        self.requests.append(request)
        reply = self._turns.pop(0)
        budget.record(reply.usage.input_tokens, reply.usage.output_tokens)
        return reply


def _model_turn(text: str = "", *, tool_calls: tuple[ToolCall, ...] = ()) -> ModelTurn:
    stop = "tool_use" if tool_calls else "end_turn"
    return ModelTurn(
        text=text,
        tool_calls=tool_calls,
        stop_reason=stop,
        raw_stop_reason=stop,
        usage=Usage(1_000, 200),
        latency_ms=40,
        model_echo="claude-sonnet-5-6",
        assistant_message=AssistantMessage(text=text, tool_calls=tool_calls),
    )


def _plan_connector(club: ClubProfile, chosen: list[Hitter], *, season: int = SNAPSHOT.season + 1) -> ConnectorClient:
    by_name = {h.name: h for h in chosen}
    schema = {"type": "object", "properties": {"hitter": {"type": "string"}}}
    fake = FakeConnector(
        club.abbreviation,
        **{
            "tools/list": {
                "tools": [
                    {"name": "look_up_hitter", "description": "Look up one hitter.", "inputSchema": schema}
                ]
            }
        },
    )

    def dispatch(request: httpx2.Request) -> httpx2.Response:
        body = json.loads(request.content)
        if body["method"] == "tools/call":
            args = body["params"]["arguments"]
            hitter = by_name[args["hitter"]]
            assumptions_arg = args.get("assumptions") or {}
            per_war = assumptions_arg.get("perWar")
            assumptions = (
                replace(DEFAULT_ASSUMPTIONS, dollars_per_war=per_war * 1_000_000)
                if per_war is not None
                else DEFAULT_ASSUMPTIONS
            )
            payload = _mcp_lookup_payload(
                hitter,
                club,
                season=season,
                assumptions=assumptions,
                include_projection="projection" in args.get("parts", []),
            )
            return httpx2.Response(
                200,
                text=(
                    "event: message\ndata: "
                    + json.dumps(
                        {
                            "jsonrpc": "2.0",
                            "id": body["id"],
                            "result": {
                                "content": [{"type": "text", "text": json.dumps(payload)}],
                                "structuredContent": payload,
                            },
                        }
                    )
                    + "\n\n"
                ),
            )
        return fake(request)

    return ConnectorClient("http://localhost:3000", club, transport=httpx2.MockTransport(dispatch))


def _scenario_tool_calls(chosen: list[Hitter]) -> tuple[ToolCall, ...]:
    calls: list[ToolCall] = []
    idx = 0
    for hitter in chosen:
        idx += 1
        calls.append(
            ToolCall(
                id=f"c{idx}",
                name="look_up_hitter",
                arguments={"hitter": hitter.name, "parts": ["projection", "contract_and_value"]},
            )
        )
        for _, per_war in CBA_SCENARIOS:
            idx += 1
            calls.append(
                ToolCall(
                    id=f"c{idx}",
                    name="look_up_hitter",
                    arguments={
                        "hitter": hitter.name,
                        "parts": ["contract_and_value"],
                        "assumptions": {"perWar": per_war},
                    },
                )
            )
    return tuple(calls)


def test_plan_task_text_includes_plan_draft_json_schema():
    from roster_pipeline.plan_workflow import plan_task_text

    task = plan_task_text(COMMITTED_CLUBS["WSH"], kind="need-first-fit", season=2027)
    for key in (
        "combined_salary_2027_dollars",
        "remaining_payroll_room_dollars",
        "target_valuations",
        "limits_disclosure",
        "12362500",
    ):
        assert key in task


def test_generate_plans_repairs_mid_flight_blocks_unrecoverable_caches_and_eval_plans_verifies(
    tmp_path: Path,
):
    from roster_pipeline.plan_workflow import (
        build_plan_worklist,
        eval_plans,
        generate_plans,
        read_plans,
    )

    club = COMMITTED_CLUBS["WSH"]
    pool = COMMITTED_POOLS["WSH"]
    other_clubs = [COMMITTED_CLUBS["DET"]]
    chosen_need = _pick_fitting_pair(SNAPSHOT, club, pool, kind="need-first-fit")
    chosen_upside = _pick_fitting_pair(SNAPSHOT, club, pool, kind="upside-led-fit")
    good_need, _ = _valid_plan_and_calls(SNAPSHOT, club, pool, chosen_need, kind="need-first-fit")
    bad_math_need = good_need.model_copy(
        update={"remaining_payroll_room_dollars": good_need.remaining_payroll_room_dollars + 10_000}
    )
    good_upside, _ = _valid_plan_and_calls(SNAPSHOT, club, pool, chosen_upside, kind="upside-led-fit")
    bad_disclosure_upside = good_upside.model_copy(update={"limits_disclosure": "Looks solid."})

    connector = _plan_connector(club, list({h.mlbam_id: h for h in [*chosen_need, *chosen_upside]}.values()))
    runner = _PlanScriptedRunner(
        [
            _model_turn(tool_calls=_scenario_tool_calls(chosen_need)),
            _model_turn(bad_math_need.model_dump_json()),
            _model_turn(good_need.model_dump_json()),
            _model_turn(tool_calls=_scenario_tool_calls(chosen_upside)),
            _model_turn(bad_disclosure_upside.model_dump_json()),
            _model_turn(bad_disclosure_upside.model_dump_json()),
            _model_turn(bad_disclosure_upside.model_dump_json()),
        ]
    )

    out_path = tmp_path / "plans.json"
    worklist = build_plan_worklist(SNAPSHOT, club, pool, model_id=runner.model, previous=None)
    assert [kind for kind, _ in worklist.pending] == list(PLAN_KINDS)

    result = generate_plans(
        worklist,
        runner=runner,
        connector=connector,
        snapshot=SNAPSHOT,
        club=club,
        pool=pool,
        other_clubs=other_clubs,
        budget=Budget(10.0, Prices(2.0, 10.0)),
        path=out_path,
    )

    assert result.stopped is None
    assert result.generated == 2
    assert result.stats.published == 1
    assert result.stats.retried == 1
    assert result.stats.blocked == 1
    assert result.stats.verifier_catches == 4
    assert result.stats.verifier_recoveries == 1

    saved = read_plans(out_path)
    assert saved is not None
    pub, blocked = saved.plans
    assert isinstance(pub, PublishedPlan) and pub.kind == "need-first-fit" and pub.attempts == 2
    assert isinstance(blocked, BlockedPlan) and blocked.kind == "upside-led-fit"
    assert "plan_missing_disclosure" in blocked.failure_reasons
    assert blocked.trace.final_text == ""

    # Offline eval_plans passes with zero model calls.
    assert eval_plans(saved, snapshot=SNAPSHOT, club=club, pool=pool, other_clubs=other_clubs) == []

    # Empty or incomplete plans file fails offline eval_plans.
    empty_file = saved.model_copy(update={"plans": [], "stats": PlanRunStats.of([])})
    assert any("missing" in p.lower() for p in eval_plans(empty_file, snapshot=SNAPSHOT, club=club, pool=pool, other_clubs=other_clubs))

    # Second run with unchanged inputs skips both cached plans (zero model calls!).
    cached_worklist = build_plan_worklist(SNAPSHOT, club, pool, model_id=runner.model, previous=saved)
    assert cached_worklist.pending == []
    assert len(cached_worklist.current) == 2

    # Tampering with a published plan fails offline eval_plans.
    tampered_pub = pub.model_copy(
        update={
            "plan": pub.plan.model_copy(
                update={"remaining_payroll_room_dollars": pub.plan.remaining_payroll_room_dollars + 99}
            )
        }
    )
    tampered = saved.model_copy(update={"plans": [tampered_pub, blocked]})
    problems = eval_plans(tampered, snapshot=SNAPSHOT, club=club, pool=pool, other_clubs=other_clubs)
    assert any("plan_payroll_math" in problem for problem in problems)


def test_generate_plans_commits_blocked_plan_when_cost_limit_hits_mid_run(tmp_path: Path):
    from roster_pipeline.plan_workflow import build_plan_worklist, generate_plans, read_plans

    club = COMMITTED_CLUBS["WSH"]
    pool = COMMITTED_POOLS["WSH"]
    other_clubs = [COMMITTED_CLUBS["DET"]]
    chosen_need = _pick_fitting_pair(SNAPSHOT, club, pool, kind="need-first-fit")
    expensive_turn = replace(
        _model_turn(tool_calls=_scenario_tool_calls(chosen_need)),
        usage=Usage(50_000, 10_000),
    )
    # Turn 1 spends $0.20, leaving $0.05 — not enough for Turn 2's worst-case cost.
    runner = _PlanScriptedRunner([expensive_turn])
    out_path = tmp_path / "cost-limit-plans.json"
    worklist = build_plan_worklist(SNAPSHOT, club, pool, model_id=runner.model, previous=None)

    result = generate_plans(
        worklist,
        runner=runner,
        connector=_plan_connector(club, chosen_need),
        snapshot=SNAPSHOT,
        club=club,
        pool=pool,
        other_clubs=other_clubs,
        budget=Budget(0.25, Prices(2.0, 10.0)),
        path=out_path,
    )

    assert result.stopped is not None
    assert result.stats.blocked == 1
    saved = read_plans(out_path)
    assert saved is not None and len(saved.plans) == 1
    assert isinstance(saved.plans[0], BlockedPlan)
    assert saved.plans[0].trace.stop_reason == "cost_limit"
    assert saved.plans[0].trace.final_text == ""


def test_generate_plans_works_for_fake_club_with_no_hardcoded_club_names(tmp_path: Path):
    from roster_pipeline.plan_workflow import (
        build_plan_worklist,
        eval_plans,
        generate_plans,
        read_plans,
    )

    hitters = [
        h.model_copy(update={"team": FAKE_CLUB.abbreviation}) if h.team == "SEA" else h
        for h in SNAPSHOT.hitters
    ]
    snapshot = SNAPSHOT.model_copy(update={"hitters": hitters})
    pool = club_pool(snapshot, FAKE_CLUB, [])
    chosen_need = _pick_fitting_pair(snapshot, FAKE_CLUB, pool, kind="need-first-fit")
    chosen_upside = _pick_fitting_pair(snapshot, FAKE_CLUB, pool, kind="upside-led-fit")
    draft_need, _ = _valid_plan_and_calls(snapshot, FAKE_CLUB, pool, chosen_need, kind="need-first-fit")
    draft_upside, _ = _valid_plan_and_calls(snapshot, FAKE_CLUB, pool, chosen_upside, kind="upside-led-fit")

    runner = _PlanScriptedRunner(
        [
            _model_turn(tool_calls=_scenario_tool_calls(chosen_need)),
            _model_turn(draft_need.model_dump_json()),
            _model_turn(tool_calls=_scenario_tool_calls(chosen_upside)),
            _model_turn(draft_upside.model_dump_json()),
        ]
    )
    out_path = tmp_path / "fake-plans.json"
    worklist = build_plan_worklist(snapshot, FAKE_CLUB, pool, model_id=runner.model, previous=None)
    result = generate_plans(
        worklist,
        runner=runner,
        connector=_plan_connector(
            FAKE_CLUB,
            list({h.mlbam_id: h for h in [*chosen_need, *chosen_upside]}.values()),
        ),
        snapshot=snapshot,
        club=FAKE_CLUB,
        pool=pool,
        other_clubs=[SECOND_CLUB],
        budget=Budget(10.0, Prices(2.0, 10.0)),
        path=out_path,
    )

    assert result.stats.published == 2
    assert result.stats.passed_first_try == 2
    saved = read_plans(out_path)
    assert saved is not None and saved.club == FAKE_CLUB.abbreviation
    assert eval_plans(saved, snapshot=snapshot, club=FAKE_CLUB, pool=pool, other_clubs=[SECOND_CLUB]) == []


# --- Slice 4: CLI seams (`generate-plans` and `eval-plans`) --------------------------------------


def _cli(monkeypatch: pytest.MonkeyPatch, command, *args: str) -> None:
    monkeypatch.setattr("sys.argv", ["x", *args])
    command()


@pytest.mark.parametrize("club_abbr", sorted(COMMITTED_CLUBS))
def test_generate_plans_dry_run_reports_pending_and_worst_case_cost_without_calling_a_model(
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
    tmp_path: Path,
    club_abbr: str,
):
    monkeypatch.delenv("CI", raising=False)
    monkeypatch.setattr(
        cli, "_live_runner", lambda model: (_ for _ in ()).throw(AssertionError("called model"))
    )
    out_path = tmp_path / f"{club_abbr.lower()}-plans.json"

    _cli(
        monkeypatch,
        cli.generate_plans_command,
        "--club",
        club_abbr,
        "--out",
        str(out_path),
        "--dry-run",
    )
    out = capsys.readouterr().out
    assert f"{club_abbr}:" in out
    assert "2 Acquisition Plans to write" in out
    assert "need-first-fit" in out and "upside-led-fit" in out
    assert "at most $" in out
    assert "No model was called." in out
    assert not out_path.exists()


def test_generate_plans_cli_validates_arguments_and_refuses_ci(
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
    tmp_path: Path,
):
    out_path = tmp_path / "plans.json"
    monkeypatch.delenv("CI", raising=False)
    monkeypatch.setattr(
        cli, "_live_runner", lambda model: (_ for _ in ()).throw(AssertionError("called model"))
    )

    with pytest.raises(SystemExit):
        _cli(monkeypatch, cli.generate_plans_command, "--club", "WSH", "--out", str(out_path))
    assert "--url" in capsys.readouterr().err

    with pytest.raises(SystemExit):
        _cli(
            monkeypatch,
            cli.generate_plans_command,
            "--club",
            "WSH",
            "--url",
            "http://localhost:3000",
            "--max-cost-usd",
            "0",
            "--out",
            str(out_path),
        )
    assert "above 0" in capsys.readouterr().err

    monkeypatch.setenv("CI", "true")
    with pytest.raises(SystemExit, match="CI"):
        _cli(
            monkeypatch,
            cli.generate_plans_command,
            "--club",
            "WSH",
            "--url",
            "http://localhost:3000",
            "--max-cost-usd",
            "5",
            "--out",
            str(out_path),
        )


def test_generate_plans_and_eval_plans_cli_round_trip_and_catch_tampering(
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
    tmp_path: Path,
):
    club = COMMITTED_CLUBS["WSH"]
    pool = COMMITTED_POOLS["WSH"]
    chosen_need = _pick_fitting_pair(SNAPSHOT, club, pool, kind="need-first-fit")
    chosen_upside = _pick_fitting_pair(SNAPSHOT, club, pool, kind="upside-led-fit")
    draft_need, _ = _valid_plan_and_calls(SNAPSHOT, club, pool, chosen_need, kind="need-first-fit")
    draft_upside, _ = _valid_plan_and_calls(SNAPSHOT, club, pool, chosen_upside, kind="upside-led-fit")
    runner = _PlanScriptedRunner(
        [
            _model_turn(tool_calls=_scenario_tool_calls(chosen_need)),
            _model_turn(draft_need.model_dump_json()),
            _model_turn(tool_calls=_scenario_tool_calls(chosen_upside)),
            _model_turn(draft_upside.model_dump_json()),
        ]
    )
    out_path = tmp_path / "plans.json"
    all_chosen = list({h.mlbam_id: h for h in [*chosen_need, *chosen_upside]}.values())

    monkeypatch.delenv("CI", raising=False)
    monkeypatch.setattr(cli, "_live_runner", lambda model: runner)
    monkeypatch.setattr(cli, "ConnectorClient", lambda url, c: _plan_connector(c, all_chosen))

    _cli(
        monkeypatch,
        cli.generate_plans_command,
        "--club",
        "WSH",
        "--url",
        "http://localhost:3000",
        "--max-cost-usd",
        "10",
        "--out",
        str(out_path),
    )
    gen_out = capsys.readouterr().out
    assert "Wrote 2 Acquisition Plans" in gen_out
    assert "2 published" in gen_out
    assert out_path.exists()

    # Re-running with identical inputs skips both plans without calling model or connector.
    monkeypatch.setattr(
        cli, "_live_runner", lambda model: (_ for _ in ()).throw(AssertionError("called model"))
    )
    monkeypatch.setattr(
        cli,
        "ConnectorClient",
        lambda url, c: (_ for _ in ()).throw(AssertionError("called connector")),
    )
    _cli(
        monkeypatch,
        cli.generate_plans_command,
        "--club",
        "WSH",
        "--url",
        "http://localhost:3000",
        "--max-cost-usd",
        "10",
        "--out",
        str(out_path),
    )
    rerun_out = capsys.readouterr().out
    assert "0 Acquisition Plans to write, 2 already current" in rerun_out

    # Offline eval-plans succeeds even inside CI with zero model calls.
    monkeypatch.setenv("CI", "true")
    _cli(monkeypatch, cli.eval_plans_command, "--club", "WSH", "--plans", str(out_path))
    eval_out = capsys.readouterr().out
    assert "WSH:" in eval_out and "PASS" in eval_out

    # Wrong club fails cleanly.
    with pytest.raises(SystemExit) as wrong_club:
        _cli(monkeypatch, cli.eval_plans_command, "--club", "DET", "--plans", str(out_path))
    assert wrong_club.value.code == 1
    assert "not DET" in capsys.readouterr().out

    # Tampering fails cleanly with violation code.
    raw = json.loads(out_path.read_text())
    raw["plans"][0]["plan"]["remaining_payroll_room_dollars"] += 50_000
    tampered_path = tmp_path / "tampered.json"
    tampered_path.write_text(json.dumps(raw))
    with pytest.raises(SystemExit) as tampered_exit:
        _cli(monkeypatch, cli.eval_plans_command, "--club", "WSH", "--plans", str(tampered_path))
    assert tampered_exit.value.code == 1
    assert "plan_payroll_math" in capsys.readouterr().out

    # Missing file exits non-zero.
    with pytest.raises(SystemExit, match="No plans file"):
        _cli(
            monkeypatch,
            cli.eval_plans_command,
            "--club",
            "WSH",
            "--plans",
            str(tmp_path / "missing.json"),
        )
