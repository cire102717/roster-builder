"""Deterministic plan-level `RuntimeVerifier` for Acquisition Plans inside `AgentHarness`
(ADR-0014).

Verifies every Acquisition Plan draft against:
- the club's committed snapshot, pool, positional needs, and exact payroll room
- the board's exact valuation and 2027 payroll-fit rules (`facts.py`)
- the actual `/mcp` valuation tool calls recorded in the run's `Trace`
- prose number grounding and attribution (`connector_answers.py` + `runtime_verifier.py`)
- strict zero-markup and cross-club isolation (`citation_check.py`)
"""

from collections.abc import Sequence
from dataclasses import dataclass, replace
from decimal import Decimal
import json
import re
from typing import Any, Literal

from pydantic import ValidationError

from roster_pipeline.citation_check import (
    find_markup,
    match_other_club_names,
    names_of_other_clubs,
)
from roster_pipeline.connector_answers import Number, Source, numbers_in, sources_in
from roster_pipeline.facts import (
    DEFAULT_ASSUMPTIONS,
    BreakEvenValuation,
    SurplusValuation,
    Valuation,
    ValuationAssumptions,
    cost_in_2027,
    format_dollars,
    rounded_dollars,
    value_contract,
)
from roster_pipeline.models import ClubProfile, Hitter, Pool, Snapshot
from roster_pipeline.plan_models import (
    CBA_SCENARIOS,
    MAX_PLAN_TARGETS,
    MIN_PLAN_TARGETS,
    PlanDraft,
    PlanKind,
)
from roster_pipeline.runtime_verifier import VerificationResult, trace_calls_to_recorded
from roster_pipeline.trace import TraceToolCall, VerifierViolation, ViolationCode

_BELOW_MIN_LABEL = "Below the minimum salary"
_FENCE_RE = re.compile(r"^\s*```(?:json)?\s*\n(.*?)\n```\s*$", re.S | re.I)
_SENTENCE_SPLIT_RE = re.compile(r"(?<=[.!?])\s+|\n+")
_MIXED_SURPLUS_RE = re.compile(
    r"\b(?:combined|total|sum(?:med)?|aggregate)\s+(?:\w+\s+){0,2}surplus(?:\s+value)?\b"
    r"|\bsurplus(?:\s+value)?\s+(?:of|across)\s+(?:all|both|every|the\s+package|the\s+plan)\b",
    re.I,
)
_MIXED_COMPARISON_RE = re.compile(
    r"\b(?:ranks?\s+(?:ahead|above|higher|below|behind)|higher|greater|more|less|lower|better|"
    r"worse|outvalues?|beats?|versus|vs\.?|compared\s+(?:to|with)|than)\b",
    re.I,
)
_DISCLOSURE_SCOUTING_RE = re.compile(r"\b(?:medical|health|injur|scouting|video)\b", re.I)
_DISCLOSURE_TRADE_RE = re.compile(r"\b(?:trade|asking\s+price|ask|demand|opposing)\b", re.I)


@dataclass(frozen=True)
class _ExpectedValuation:
    contract_kind: Literal["under_contract", "free_agent"]
    measure: Literal["surplus value", "break-even salary"]
    salary_basis: Literal["sourced", "estimated", "break-even"] | None
    valuation_exact: float | None
    valuation_dollars: int | None
    valuation_display: str
    salary_2027: float | None


@dataclass(frozen=True)
class _McpValuationRecord:
    salary_amount: str | None
    value_measure: str
    value_amount: str


def parse_plan_draft(draft: str) -> tuple[PlanDraft | None, list[VerifierViolation]]:
    """Parses raw or fenced JSON into a strict `PlanDraft`, returning structured violations on error."""
    stripped = draft.strip()
    if not stripped:
        return None, [
            VerifierViolation(
                code="empty_or_unfinished",
                message="The draft is empty; return a complete JSON Acquisition Plan.",
            )
        ]
    fence_match = _FENCE_RE.match(stripped)
    body = fence_match.group(1).strip() if fence_match else stripped
    try:
        parsed = json.loads(body, parse_constant=_reject_non_finite)
    except ValueError as error:
        return None, [
            VerifierViolation(
                code="plan_malformed",
                message=f"Draft is not valid JSON: {error}.",
                span=body[:120],
            )
        ]
    if not isinstance(parsed, dict):
        return None, [
            VerifierViolation(
                code="plan_malformed",
                message="Draft JSON must be an object matching the PlanDraft schema.",
            )
        ]
    try:
        return PlanDraft.model_validate(parsed), []
    except ValidationError as error:
        violations: list[VerifierViolation] = []
        for item in error.errors():
            loc = item.get("loc", ())
            err_type = item.get("type", "")
            msg = item.get("msg", "invalid value")
            code: ViolationCode = "plan_malformed"
            if loc == ("targets",) and err_type in ("too_short", "too_long"):
                code = "plan_target_count"
            elif loc == ("scenarios",) and err_type in ("too_short", "too_long"):
                code = "plan_missing_scenario"
            path = ".".join(str(part) for part in loc)
            violations.append(
                VerifierViolation(
                    code=code,
                    message=f"Plan field {path or '<root>'}: {msg}.",
                    span=path or None,
                )
            )
        return None, violations


class PlanVerifier:
    """Plan-level deterministic `RuntimeVerifier` for `AgentHarness`."""

    def __init__(
        self,
        *,
        snapshot: Snapshot,
        club: ClubProfile,
        pool: Pool,
        other_clubs: Sequence[ClubProfile],
        plan_kind: PlanKind,
    ) -> None:
        self._snapshot = snapshot
        self._club = club
        self._pool = pool
        self._plan_kind = plan_kind
        self._season = snapshot.season + 1
        self._hitters_by_id = {hitter.mlbam_id: hitter for hitter in snapshot.hitters}
        self._pool_targets = set(pool.targets)
        self._need_positions = {need.position for need in pool.positional_needs}
        self._other_club_names = names_of_other_clubs(club, [club, *other_clubs])

    def verify(self, draft: str, calls: Sequence[TraceToolCall]) -> VerificationResult:
        plan, parse_violations = parse_plan_draft(draft)
        if plan is None:
            return VerificationResult(violations=tuple(parse_violations))

        violations: list[VerifierViolation] = []
        default_mcp, scenario_mcp = _extract_mcp_valuations(calls)

        # 1. Target count & uniqueness.
        target_ids = [t.mlbam_id for t in plan.targets]
        if not (MIN_PLAN_TARGETS <= len(target_ids) <= MAX_PLAN_TARGETS) or len(target_ids) != len(
            set(target_ids)
        ):
            violations.append(
                VerifierViolation(
                    code="plan_target_count",
                    message=(
                        f"Acquisition Plan must include {MIN_PLAN_TARGETS}–{MAX_PLAN_TARGETS} "
                        "distinct targets."
                    ),
                    span=", ".join(str(pid) for pid in target_ids),
                )
            )

        # 2. Target identity, /mcp default-valuation inspection, valuation measure, and 2027 cost.
        valid_hitters: dict[int, Hitter] = {}
        exact_default_costs: list[float] = []
        has_free_agent = False
        has_under_contract = False

        for target in plan.targets:
            hitter = self._hitters_by_id.get(target.mlbam_id)
            lockout_team = (
                hitter.contract.team.abbreviation
                if hitter is not None and hitter.contract is not None and hitter.contract.team is not None
                else None
            )
            if (
                hitter is None
                or target.mlbam_id not in self._pool_targets
                or hitter.team == self._club.abbreviation
                or hitter.contract is None
                or lockout_team == self._club.abbreviation
            ):
                violations.append(
                    VerifierViolation(
                        code="plan_invalid_target",
                        message=(
                            f"{target.name} ({target.mlbam_id}) is not a valid non-club target in "
                            f"{self._club.abbreviation}'s pool."
                        ),
                        span=f"{target.name} ({target.mlbam_id})",
                    )
                )
                continue

            if hitter.name != target.name or hitter.position != target.position or target.team != lockout_team:
                violations.append(
                    VerifierViolation(
                        code="plan_invalid_target",
                        message=(
                            f"Target {target.mlbam_id} must match snapshot identity "
                            f"({hitter.name}, {hitter.position}, team={lockout_team!r})."
                        ),
                        span=f"{target.name} ({target.position}, {target.team})",
                    )
                )
            expected_war = hitter.projected_war(self._season)
            if round(target.projected_war_approx, 1) != round(expected_war, 1):
                violations.append(
                    VerifierViolation(
                        code="plan_payroll_math",
                        message=(
                            f"{hitter.name}'s Projected WAR (approx.) is {expected_war}, not "
                            f"{target.projected_war_approx}."
                        ),
                        span=f"{hitter.name}: {target.projected_war_approx}",
                    )
                )

            valid_hitters[target.mlbam_id] = hitter

            mcp_default = default_mcp.get(target.mlbam_id)
            if mcp_default is None:
                violations.append(
                    VerifierViolation(
                        code="plan_uninspected_target",
                        message=(
                            f"{hitter.name} ({hitter.mlbam_id}) was not inspected with valuation "
                            "data at default assumptions through /mcp during this run."
                        ),
                        span=hitter.name,
                    )
                )

            war_seasons = [(line.season, line.war) for line in hitter.projection.seasons]
            valued = value_contract(war_seasons, hitter.contract, DEFAULT_ASSUMPTIONS)
            expected = _valuation_expectation(valued, DEFAULT_ASSUMPTIONS)
            if expected.contract_kind == "free_agent":
                has_free_agent = True
            else:
                has_under_contract = True

            if expected.salary_2027 is None:
                violations.append(
                    VerifierViolation(
                        code="plan_payroll_overrun",
                        message=(
                            f"{hitter.name} leaves before {self._season} under the board's option "
                            "rule and has no 2027 payroll cost."
                        ),
                        span=hitter.name,
                    )
                )
            else:
                exact_default_costs.append(expected.salary_2027)
                if not _dollars_match(target.salary_2027_dollars, expected.salary_2027):
                    violations.append(
                        VerifierViolation(
                            code="plan_payroll_math",
                            message=(
                                f"{hitter.name}'s {self._season} salary is "
                                f"{format_dollars(expected.salary_2027)} "
                                f"({rounded_dollars(expected.salary_2027)}), not "
                                f"{target.salary_2027_dollars}."
                            ),
                            span=f"{hitter.name}: {target.salary_2027_display}",
                        )
                    )
                if not _display_matches(target.salary_2027_display, expected.salary_2027):
                    violations.append(
                        VerifierViolation(
                            code="plan_payroll_math",
                            message=(
                                f"{hitter.name}'s {self._season} salary display must match "
                                f"{format_dollars(expected.salary_2027)}, not "
                                f"{target.salary_2027_display!r}."
                            ),
                            span=target.salary_2027_display,
                        )
                    )

            if (
                target.contract_kind != expected.contract_kind
                or target.valuation_measure != expected.measure
                or (expected.salary_basis is not None and target.salary_basis != expected.salary_basis)
            ):
                violations.append(
                    VerifierViolation(
                        code="plan_mixed_valuation",
                        message=(
                            f"{hitter.name} must report contract_kind={expected.contract_kind!r}, "
                            f"valuation_measure={expected.measure!r}, "
                            f"salary_basis={expected.salary_basis!r}."
                        ),
                        span=hitter.name,
                    )
                )
            if not _valuation_display_matches(target.valuation_display, expected):
                violations.append(
                    VerifierViolation(
                        code="plan_payroll_math",
                        message=(
                            f"{hitter.name}'s default {expected.measure} is "
                            f"{expected.valuation_display!r}, not {target.valuation_display!r}."
                        ),
                        span=target.valuation_display,
                    )
                )

            if mcp_default is not None:
                if mcp_default.value_measure != target.valuation_measure or not _text_display_equal(
                    target.valuation_display, mcp_default.value_amount
                ):
                    violations.append(
                        VerifierViolation(
                            code="plan_payroll_math",
                            message=(
                                f"{hitter.name}'s default value {target.valuation_display!r} "
                                f"disagrees with the /mcp tool result {mcp_default.value_amount!r}."
                            ),
                            span=target.valuation_display,
                        )
                    )
                if mcp_default.salary_amount is not None and not _text_display_equal(
                    target.salary_2027_display, mcp_default.salary_amount
                ):
                    violations.append(
                        VerifierViolation(
                            code="plan_payroll_math",
                            message=(
                                f"{hitter.name}'s 2027 salary {target.salary_2027_display!r} "
                                f"disagrees with the /mcp tool result {mcp_default.salary_amount!r}."
                            ),
                            span=target.salary_2027_display,
                        )
                    )

        # 2b. Positional-need & plan-kind alignment.
        violations.extend(self._check_kind_and_needs(valid_hitters))

        # 3. Exact 2027 payroll-room math & overrun check.
        club_room = self._club.payroll_room.dollars
        if plan.payroll_room_dollars != club_room:
            violations.append(
                VerifierViolation(
                    code="plan_payroll_math",
                    message=(
                        f"Club payroll room must equal exact {club_room} "
                        f"({format_dollars(club_room)}), not {plan.payroll_room_dollars}."
                    ),
                    span=str(plan.payroll_room_dollars),
                )
            )
        expected_combined = sum(t.salary_2027_dollars for t in plan.targets)
        if plan.combined_salary_2027_dollars != expected_combined:
            violations.append(
                VerifierViolation(
                    code="plan_payroll_math",
                    message=(
                        f"Combined {self._season} salary must equal {expected_combined}, not "
                        f"{plan.combined_salary_2027_dollars}."
                    ),
                    span=str(plan.combined_salary_2027_dollars),
                )
            )
        expected_remaining = club_room - plan.combined_salary_2027_dollars
        if plan.remaining_payroll_room_dollars != expected_remaining:
            violations.append(
                VerifierViolation(
                    code="plan_payroll_math",
                    message=(
                        f"Remaining payroll room must equal exact {expected_remaining}, not "
                        f"{plan.remaining_payroll_room_dollars}."
                    ),
                    span=str(plan.remaining_payroll_room_dollars),
                )
            )
        if plan.combined_salary_2027_dollars > club_room or (
            len(exact_default_costs) == len(plan.targets) and sum(exact_default_costs) > club_room
        ):
            violations.append(
                VerifierViolation(
                    code="plan_payroll_overrun",
                    message=(
                        f"Combined {self._season} salary ({format_dollars(plan.combined_salary_2027_dollars)}) "
                        f"exceeds the club's {format_dollars(club_room)} payroll room."
                    ),
                    span=str(plan.combined_salary_2027_dollars),
                )
            )

        # 4. CBA scenario coverage ($8M, $10M, $12M), exact tool results, & anti-bleed verification.
        expected_scenarios = dict(CBA_SCENARIOS)
        seen_scenarios: set[str] = set()
        scenario_dollar_sets: dict[int, set[Decimal]] = {}

        for row in plan.scenarios:
            if (
                row.scenario in seen_scenarios
                or expected_scenarios.get(row.scenario) != row.dollars_per_war_millions
            ):
                violations.append(
                    VerifierViolation(
                        code="plan_missing_scenario",
                        message=(
                            f"Scenario {row.scenario!r} with ${row.dollars_per_war_millions}M per "
                            "Projected WAR (approx.) does not match required CBA scenarios "
                            "(low=$8M, base=$10M, high=$12M)."
                        ),
                        span=f"{row.scenario}=${row.dollars_per_war_millions}M",
                    )
                )
                continue
            seen_scenarios.add(row.scenario)
            per_war = row.dollars_per_war_millions
            assumptions = replace(DEFAULT_ASSUMPTIONS, dollars_per_war=per_war * 1_000_000)
            scen_mcp_by_id = scenario_mcp.get(per_war, {})
            scen_dollars: set[Decimal] = set()

            for pid in valid_hitters:
                if pid not in scen_mcp_by_id:
                    hitter = valid_hitters[pid]
                    violations.append(
                        VerifierViolation(
                            code="plan_missing_scenario",
                            message=(
                                f"{hitter.name} ({pid}) was not queried with valuation data "
                                f"through /mcp under exact assumptions={{'perWar': {per_war}}}."
                            ),
                            span=f"{hitter.name} @ ${per_war}M",
                        )
                    )

            row_by_id = {item.mlbam_id: item for item in row.target_valuations}
            if set(row_by_id) != set(target_ids) or len(row.target_valuations) != len(target_ids):
                violations.append(
                    VerifierViolation(
                        code="plan_scenario_bleed",
                        message=(
                            f"Scenario {row.scenario!r} target_valuations must cover every chosen "
                            "target exactly once."
                        ),
                        span=row.scenario,
                    )
                )

            any_leaves_2027 = False
            exact_scen_costs: list[float] = []

            for pid, hitter in valid_hitters.items():
                entry = row_by_id.get(pid)
                if entry is None or hitter.contract is None:
                    continue
                war_seasons = [(line.season, line.war) for line in hitter.projection.seasons]
                valued = value_contract(war_seasons, hitter.contract, assumptions)
                expected = _valuation_expectation(valued, assumptions)

                if expected.valuation_dollars is not None:
                    scen_dollars.add(Decimal(expected.valuation_dollars))
                if expected.valuation_exact is not None:
                    scen_dollars.add(Decimal(round(expected.valuation_exact)))
                if expected.salary_2027 is not None:
                    scen_dollars.add(Decimal(rounded_dollars(expected.salary_2027)))
                    scen_dollars.add(Decimal(round(expected.salary_2027)))

                if entry.valuation_measure != expected.measure:
                    violations.append(
                        VerifierViolation(
                            code="plan_mixed_valuation",
                            message=(
                                f"Scenario {row.scenario!r} for {hitter.name} must use "
                                f"{expected.measure!r}, not {entry.valuation_measure!r}."
                            ),
                            span=f"{row.scenario}:{hitter.name}",
                        )
                    )
                val_num_ok = (
                    entry.valuation_dollars is None
                    if expected.valuation_exact is None
                    else (
                        entry.valuation_dollars is not None
                        and _dollars_match(entry.valuation_dollars, expected.valuation_exact)
                    )
                )
                if not val_num_ok or not _valuation_display_matches(entry.valuation_display, expected):
                    violations.append(
                        VerifierViolation(
                            code="plan_scenario_bleed",
                            message=(
                                f"Scenario {row.scenario!r} (${per_war}M) value for {hitter.name} "
                                f"is {expected.valuation_display!r} ({expected.valuation_dollars}), "
                                f"not {entry.valuation_display!r} ({entry.valuation_dollars})."
                            ),
                            span=f"{row.scenario}:{hitter.name}={entry.valuation_display}",
                        )
                    )

                if expected.salary_2027 is None:
                    any_leaves_2027 = True
                    if entry.salary_2027_dollars is not None:
                        violations.append(
                            VerifierViolation(
                                code="plan_payroll_math",
                                message=(
                                    f"Scenario {row.scenario!r}: {hitter.name} leaves before "
                                    f"{self._season} under the option rule, so salary_2027_dollars "
                                    f"must be null, not {entry.salary_2027_dollars}."
                                ),
                                span=f"{row.scenario}:{hitter.name}",
                            )
                        )
                else:
                    exact_scen_costs.append(expected.salary_2027)
                    if entry.salary_2027_dollars is None or not _dollars_match(
                        entry.salary_2027_dollars, expected.salary_2027
                    ):
                        violations.append(
                            VerifierViolation(
                                code="plan_payroll_math",
                                message=(
                                    f"Scenario {row.scenario!r} {self._season} salary for "
                                    f"{hitter.name} is {rounded_dollars(expected.salary_2027)}, "
                                    f"not {entry.salary_2027_dollars}."
                                ),
                                span=f"{row.scenario}:{hitter.name}",
                            )
                        )

                mcp_scen = scen_mcp_by_id.get(pid)
                if mcp_scen is not None:
                    if not _text_display_equal(entry.valuation_display, mcp_scen.value_amount):
                        violations.append(
                            VerifierViolation(
                                code="plan_scenario_bleed",
                                message=(
                                    f"Scenario {row.scenario!r} value {entry.valuation_display!r} "
                                    f"for {hitter.name} disagrees with /mcp result "
                                    f"{mcp_scen.value_amount!r}."
                                ),
                                span=f"{row.scenario}:{hitter.name}",
                            )
                        )
                    if expected.salary_2027 is None and mcp_scen.salary_amount is not None:
                        violations.append(
                            VerifierViolation(
                                code="plan_payroll_math",
                                message=(
                                    f"Scenario {row.scenario!r} /mcp result returned a 2027 salary "
                                    f"for {hitter.name} who leaves before {self._season}."
                                ),
                                span=f"{row.scenario}:{hitter.name}",
                            )
                        )
                    elif (
                        expected.salary_2027 is not None
                        and mcp_scen.salary_amount is not None
                        and entry.salary_2027_dollars is not None
                        and not _text_display_equal(
                            format_dollars(entry.salary_2027_dollars), mcp_scen.salary_amount
                        )
                    ):
                        violations.append(
                            VerifierViolation(
                                code="plan_payroll_math",
                                message=(
                                    f"Scenario {row.scenario!r} salary for {hitter.name} disagrees "
                                    f"with /mcp result {mcp_scen.salary_amount!r}."
                                ),
                                span=f"{row.scenario}:{hitter.name}",
                            )
                        )

            scen_combined = sum(
                item.salary_2027_dollars
                for item in row.target_valuations
                if item.salary_2027_dollars is not None
            )
            scen_remaining = club_room - scen_combined
            expected_fits = (
                (not any_leaves_2027)
                and (scen_combined <= club_room)
                and (sum(exact_scen_costs) <= club_room)
            )
            scen_dollars.update(
                {
                    Decimal(scen_combined),
                    Decimal(rounded_dollars(scen_combined)),
                    Decimal(scen_remaining),
                    Decimal(rounded_dollars(scen_remaining)),
                }
            )
            scenario_dollar_sets[per_war] = scen_dollars

            if (
                row.combined_salary_2027_dollars != scen_combined
                or row.remaining_payroll_room_dollars != scen_remaining
                or row.fits_payroll_room != expected_fits
            ):
                violations.append(
                    VerifierViolation(
                        code="plan_payroll_math",
                        message=(
                            f"Scenario {row.scenario!r} payroll totals must equal combined="
                            f"{scen_combined}, remaining={scen_remaining}, fits={expected_fits}."
                        ),
                        span=row.scenario,
                    )
                )

        if seen_scenarios != set(expected_scenarios):
            missing = sorted(set(expected_scenarios) - seen_scenarios)
            violations.append(
                VerifierViolation(
                    code="plan_missing_scenario",
                    message=f"Missing required CBA scenarios: {', '.join(missing)}.",
                    span=", ".join(missing),
                )
            )

        # 5. Prose checks: mixed valuations, prose numbers, disclosure, zero markup, other clubs.
        prose_fields: list[tuple[str, str]] = [
            ("title", plan.title),
            ("summary", plan.summary),
            ("limits_disclosure", plan.limits_disclosure),
            *((f"targets[{i}].rationale", t.rationale) for i, t in enumerate(plan.targets)),
            *((f"scenarios[{i}].note", s.note) for i, s in enumerate(plan.scenarios)),
            *((f"trade_offs[{i}]", item) for i, item in enumerate(plan.trade_offs)),
        ]

        if has_free_agent:
            violations.extend(
                _check_mixed_valuation_prose(prose_fields, has_under_contract=has_under_contract)
            )

        violations.extend(
            self._check_prose_numbers(plan, calls, prose_fields, scenario_dollar_sets)
        )

        if not (
            _DISCLOSURE_SCOUTING_RE.search(plan.limits_disclosure)
            and _DISCLOSURE_TRADE_RE.search(plan.limits_disclosure)
        ):
            violations.append(
                VerifierViolation(
                    code="plan_missing_disclosure",
                    message=(
                        "limits_disclosure must state what this plan can't tell you (no medical "
                        "records, scouting reports, or video, and no opposing trade asking prices)."
                    ),
                    span=plan.limits_disclosure[:120],
                )
            )

        for field_name, text in prose_fields:
            if markup := find_markup(text):
                violations.append(
                    VerifierViolation(
                        code="raw_markup",
                        message=f"{field_name} contains disallowed markup ({markup[0]}).",
                        span=text[:120],
                    )
                )
            for matched_token in match_other_club_names(text, self._other_club_names):
                violations.append(
                    VerifierViolation(
                        code="other_club_leak",
                        message=f"{field_name} names another committed club ({matched_token}).",
                        span=matched_token,
                    )
                )
                break

        return VerificationResult(violations=_dedup_violations(violations))

    def _check_kind_and_needs(self, valid_hitters: dict[int, Hitter]) -> list[VerifierViolation]:
        if not valid_hitters:
            return []
        violations: list[VerifierViolation] = []
        fitting_need = 0
        fitting_upside = 0
        club_room = self._club.payroll_room.dollars
        for pid in self._pool_targets:
            hitter = self._hitters_by_id.get(pid)
            if hitter is None or hitter.contract is None:
                continue
            war_seasons = [(line.season, line.war) for line in hitter.projection.seasons]
            cost = cost_in_2027(value_contract(war_seasons, hitter.contract, DEFAULT_ASSUMPTIONS))
            if cost is None or cost > club_room:
                continue
            if hitter.position in self._need_positions:
                fitting_need += 1
            if hitter.upside_flags:
                fitting_upside += 1

        chosen_need = sum(h.position in self._need_positions for h in valid_hitters.values())
        chosen_upside = sum(bool(h.upside_flags) for h in valid_hitters.values())

        if self._plan_kind == "need-first-fit":
            required_needs = min(2, fitting_need) if self._need_positions else 0
            if chosen_need < required_needs:
                needs_list = ", ".join(sorted(self._need_positions))
                violations.append(
                    VerifierViolation(
                        code="plan_invalid_target",
                        message=(
                            f"Need-First Fit plan must include at least {required_needs} target(s) "
                            f"at the club's positional needs ({needs_list})."
                        ),
                        span=f"{chosen_need} at positional needs",
                    )
                )
        else:
            if self._need_positions and fitting_need >= 1 and chosen_need < 1:
                needs_list = ", ".join(sorted(self._need_positions))
                violations.append(
                    VerifierViolation(
                        code="plan_invalid_target",
                        message=(
                            "Upside-Led Fit plan must cover at least one club positional need "
                            f"({needs_list})."
                        ),
                        span="0 at positional needs",
                    )
                )
            if fitting_upside >= 1 and chosen_upside < 1:
                violations.append(
                    VerifierViolation(
                        code="plan_invalid_target",
                        message="Upside-Led Fit plan must include at least one upside-flagged target.",
                        span="0 upside-flagged targets",
                    )
                )
        return violations

    def _check_prose_numbers(
        self,
        plan: PlanDraft,
        calls: Sequence[TraceToolCall],
        prose_fields: Sequence[tuple[str, str]],
        scenario_dollar_sets: dict[int, set[Decimal]],
    ) -> list[VerifierViolation]:
        violations: list[VerifierViolation] = []
        recorded_sources = sources_in(trace_calls_to_recorded(calls))
        club_room = self._club.payroll_room.dollars
        universal_dollars: set[Decimal] = {
            Decimal(club_room),
            Decimal(rounded_dollars(club_room)),
            Decimal(DEFAULT_ASSUMPTIONS.minimum_salary),
            *(Decimal(per_war * 1_000_000) for _, per_war in CBA_SCENARIOS),
        }
        plan_allowed: list[Number] = [
            *[Number("", "dollars", d) for d in universal_dollars],
            Number("", "dollars", Decimal(plan.combined_salary_2027_dollars)),
            Number("", "dollars", Decimal(rounded_dollars(plan.combined_salary_2027_dollars))),
            Number("", "dollars", Decimal(plan.remaining_payroll_room_dollars)),
            Number("", "dollars", Decimal(rounded_dollars(plan.remaining_payroll_room_dollars))),
            Number("", "plain", Decimal(self._season)),
            Number("", "plain", Decimal(self._snapshot.season)),
            Number("", "plain", Decimal(len(plan.targets))),
            Number("", "plain", Decimal(len(CBA_SCENARIOS))),
        ]
        for row in plan.scenarios:
            for val in (
                row.combined_salary_2027_dollars,
                rounded_dollars(row.combined_salary_2027_dollars),
                row.remaining_payroll_room_dollars,
                rounded_dollars(row.remaining_payroll_room_dollars),
            ):
                plan_allowed.append(Number("", "dollars", Decimal(val)))

        target_by_field = {
            f"targets[{i}].rationale": (str(target.mlbam_id), target.name)
            for i, target in enumerate(plan.targets)
        }
        scenario_per_war_by_field = {
            f"scenarios[{i}].note": row.dollars_per_war_millions
            for i, row in enumerate(plan.scenarios)
        }

        for field_name, text in prose_fields:
            numbers, unreadable = numbers_in(text)
            for raw in unreadable:
                violations.append(
                    VerifierViolation(
                        code="invented_number",
                        message=f"{field_name} contains an unreadable number ({raw!r}).",
                        span=raw,
                    )
                )

            per_war = scenario_per_war_by_field.get(field_name)
            target_info = target_by_field.get(field_name)

            for num in numbers:
                if per_war is not None and num.unit == "dollars" and per_war in scenario_dollar_sets:
                    own_dollars = scenario_dollar_sets[per_war]
                    other_dollars = set().union(
                        *(vals for pw, vals in scenario_dollar_sets.items() if pw != per_war)
                    )
                    if (
                        num.value not in own_dollars
                        and num.value not in universal_dollars
                        and num.value in other_dollars
                    ):
                        violations.append(
                            VerifierViolation(
                                code="plan_scenario_bleed",
                                message=(
                                    f"{field_name} (${per_war}M scenario) quotes {num.raw!r} from "
                                    "another CBA scenario."
                                ),
                                span=num.raw,
                            )
                        )
                        continue

                if target_info is not None:
                    target_id, target_name = target_info
                    own_match = _matches_any_number(num, plan_allowed) or _matches_sources(
                        num, recorded_sources, allowed_hitter=target_id
                    )
                    if own_match:
                        continue
                    if _matches_other_hitter_source(num, recorded_sources, target_id):
                        violations.append(
                            VerifierViolation(
                                code="wrong_hitter_number",
                                message=(
                                    f"{field_name} ({target_name}) quotes {num.raw!r}, which "
                                    "belongs to another hitter."
                                ),
                                span=num.raw,
                            )
                        )
                        continue
                    violations.append(
                        VerifierViolation(
                            code="invented_number",
                            message=(
                                f"{field_name} quotes {num.raw!r}, which matches no /mcp tool "
                                "result or verified plan total."
                            ),
                            span=num.raw,
                        )
                    )
                    continue

                if not (
                    _matches_any_number(num, plan_allowed)
                    or _matches_sources(num, recorded_sources, allowed_hitter=None)
                ):
                    violations.append(
                        VerifierViolation(
                            code="invented_number",
                            message=(
                                f"{field_name} quotes {num.raw!r}, which matches no /mcp tool "
                                "result or verified plan total."
                            ),
                            span=num.raw,
                        )
                    )
        return violations


def _valuation_expectation(
    valued: Valuation, assumptions: ValuationAssumptions
) -> _ExpectedValuation:
    cost = cost_in_2027(valued, assumptions)
    if isinstance(valued, SurplusValuation):
        basis = valued.seasons[0].salary_basis if cost is not None else None
        assert basis in (None, "sourced", "estimated")
        return _ExpectedValuation(
            contract_kind="under_contract",
            measure="surplus value",
            salary_basis=basis,
            valuation_exact=valued.surplus_value,
            valuation_dollars=rounded_dollars(valued.surplus_value),
            valuation_display=format_dollars(valued.surplus_value),
            salary_2027=cost,
        )
    assert isinstance(valued, BreakEvenValuation)
    if valued.break_even_dollars is None:
        return _ExpectedValuation(
            contract_kind="free_agent",
            measure="break-even salary",
            salary_basis="break-even",
            valuation_exact=None,
            valuation_dollars=None,
            valuation_display=_BELOW_MIN_LABEL,
            salary_2027=cost,
        )
    return _ExpectedValuation(
        contract_kind="free_agent",
        measure="break-even salary",
        salary_basis="break-even",
        valuation_exact=valued.break_even_dollars,
        valuation_dollars=rounded_dollars(valued.break_even_dollars),
        valuation_display=format_dollars(valued.break_even_dollars),
        salary_2027=cost,
    )


def _extract_mcp_valuations(
    calls: Sequence[TraceToolCall],
) -> tuple[dict[int, _McpValuationRecord], dict[int, dict[int, _McpValuationRecord]]]:
    """Extracts verified valuation records returned by `/mcp` under exact default assumptions
    and exact single-assumption CBA scenarios (`perWar` in {8, 10, 12} with no other overrides)."""
    default_records: dict[int, _McpValuationRecord] = {}
    scenario_records: dict[int, dict[int, _McpValuationRecord]] = {}

    for call in calls:
        if call.blocked_reason is not None or call.is_error:
            continue
        bucket = _assumption_bucket(call.arguments.get("assumptions"))
        if bucket == "other":
            continue
        try:
            payload = json.loads(call.result_text)
        except ValueError:
            continue
        if not isinstance(payload, dict):
            continue
        records = _records_from_payload(payload)
        if not records:
            continue
        if bucket == "default":
            default_records.update(records)
        else:
            scenario_records.setdefault(bucket, {}).update(records)
    return default_records, scenario_records


def _assumption_bucket(assumptions: Any) -> Literal["default", "other"] | int:
    if assumptions is None:
        return "default"
    if not isinstance(assumptions, dict):
        return "other"
    active = {key: val for key, val in assumptions.items() if val is not None}
    if not active:
        return "default"
    if set(active) == {"perWar"}:
        per_war = active["perWar"]
        if isinstance(per_war, (int, float)) and not isinstance(per_war, bool):
            rounded = round(per_war)
            if rounded in (8, 10, 12) and float(per_war) == float(rounded):
                return rounded
    return "other"


def _records_from_payload(payload: dict[str, Any]) -> dict[int, _McpValuationRecord]:
    records: dict[int, _McpValuationRecord] = {}

    # look_up_hitter shape: {"hitter": {...}, "contract_and_value": {"salary_2027": ..., "value": ...}}
    if isinstance(payload.get("hitter"), dict) and isinstance(
        payload.get("contract_and_value"), dict
    ):
        pid = payload["hitter"].get("mlbam_id")
        rec = _record_from_contract_and_value(payload["contract_and_value"])
        if type(pid) is int and rec is not None:
            records[pid] = rec

    # compare_hitters / find_hitters shape: {"hitters": [...]}
    if isinstance(payload.get("hitters"), list):
        for item in payload["hitters"]:
            if not isinstance(item, dict):
                continue
            if isinstance(item.get("hitter"), dict) and isinstance(
                item.get("contract_and_value"), dict
            ):
                pid = item["hitter"].get("mlbam_id")
                rec = _record_from_contract_and_value(item["contract_and_value"])
            else:
                pid = item.get("mlbam_id")
                rec = _record_from_contract_and_value(item)
            if type(pid) is int and rec is not None:
                records[pid] = rec

    return records


def _record_from_contract_and_value(node: dict[str, Any]) -> _McpValuationRecord | None:
    salary_node = node.get("salary_2027")
    value_node = node.get("value")
    if not isinstance(salary_node, dict) or not isinstance(value_node, dict):
        return None
    measure = value_node.get("measure")
    amount = value_node.get("amount")
    if not isinstance(measure, str) or not isinstance(amount, str):
        return None
    salary_amount = salary_node.get("amount")
    if salary_amount is not None and not isinstance(salary_amount, str):
        return None
    return _McpValuationRecord(
        salary_amount=salary_amount,
        value_measure=measure,
        value_amount=amount,
    )


def _check_mixed_valuation_prose(
    prose_fields: Sequence[tuple[str, str]],
    *,
    has_under_contract: bool,
) -> list[VerifierViolation]:
    violations: list[VerifierViolation] = []
    for field_name, text in prose_fields:
        if match := _MIXED_SURPLUS_RE.search(text):
            violations.append(
                VerifierViolation(
                    code="plan_mixed_valuation",
                    message=(
                        f"{field_name} combines or sums surplus value across a plan that includes "
                        "a free agent (break-even salary cannot be combined with surplus value)."
                    ),
                    span=match.group(0),
                )
            )
            continue
        if has_under_contract:
            for sentence in _SENTENCE_SPLIT_RE.split(text):
                lower = sentence.lower()
                if (
                    "surplus" in lower
                    and ("break-even" in lower or "breakeven" in lower)
                    and _MIXED_COMPARISON_RE.search(sentence)
                ):
                    violations.append(
                        VerifierViolation(
                            code="plan_mixed_valuation",
                            message=(
                                f"{field_name} ranks or compares a contract hitter's surplus value "
                                "against a free agent's break-even salary."
                            ),
                            span=sentence.strip()[:120],
                        )
                    )
                    break
    return violations


def _matches_any_number(num: Number, allowed: Sequence[Number]) -> bool:
    return any(num.unit == other.unit and num.value == other.value for other in allowed)


def _matches_sources(
    num: Number,
    sources: Sequence[Source],
    *,
    allowed_hitter: str | None,
) -> bool:
    for source in sources:
        if source.number.unit != num.unit or source.number.value != num.value:
            continue
        if allowed_hitter is None or source.hitter is None or source.hitter == allowed_hitter:
            return True
    return False


def _matches_other_hitter_source(
    num: Number,
    sources: Sequence[Source],
    target_name: str,
) -> bool:
    return any(
        source.number.unit == num.unit
        and source.number.value == num.value
        and source.hitter is not None
        and source.hitter != target_name
        for source in sources
    )


def _dollars_match(reported: int, exact: float) -> bool:
    return reported in (round(exact), rounded_dollars(exact))


def _valuation_display_matches(reported: str, expected: _ExpectedValuation) -> bool:
    if expected.valuation_exact is None:
        return reported.strip().lower() == _BELOW_MIN_LABEL.lower()
    return _display_matches(reported, expected.valuation_exact)


def _display_matches(reported: str, exact: float) -> bool:
    canonical = format_dollars(exact)
    normalized = reported.strip().replace("-", "−")
    if normalized == canonical:
        return True
    match = re.fullmatch(r"(−?)\$([\d,]+(?:\.\d+)?)M", normalized)
    if match:
        sign = -1 if match.group(1) else 1
        dollars = sign * float(match.group(2).replace(",", "")) * 1_000_000
        return rounded_dollars(dollars) == rounded_dollars(exact)
    return False


def _text_display_equal(left: str, right: str) -> bool:
    l_norm = left.strip().replace("-", "−")
    r_norm = right.strip().replace("-", "−")
    if l_norm.lower() == r_norm.lower():
        return True
    l_num = _parse_display_dollars(l_norm)
    r_num = _parse_display_dollars(r_norm)
    return l_num is not None and r_num is not None and l_num == r_num


def _parse_display_dollars(text: str) -> int | None:
    if match := re.fullmatch(r"(−?)\$([\d,]+(?:\.\d+)?)M", text):
        sign = -1 if match.group(1) else 1
        return sign * rounded_dollars(float(match.group(2).replace(",", "")) * 1_000_000)
    if match := re.fullmatch(r"(−?)\$([\d,]+)", text):
        sign = -1 if match.group(1) else 1
        return sign * int(match.group(2).replace(",", ""))
    return None


def _reject_non_finite(token: str) -> Any:
    raise ValueError(f"non-finite JSON constant {token!r}")


def _dedup_violations(violations: Sequence[VerifierViolation]) -> tuple[VerifierViolation, ...]:
    unique: list[VerifierViolation] = []
    seen: set[tuple[ViolationCode, str]] = set()
    for item in violations:
        key = (item.code, item.message)
        if key not in seen:
            seen.add(key)
            unique.append(item)
    return tuple(unique)
