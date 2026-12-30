"""Pydantic models and JSON Schema for a club's offline-verified Acquisition Plans
(`data/clubs/<ABBR>/plans.json`, ADR-0010, ADR-0014).

These models are the single source of truth for `data/plans.schema.json` and the app's generated
TypeScript types."""

from collections.abc import Sequence
from typing import Annotated, Literal

from pydantic import AwareDatetime, ConfigDict, Field, model_validator

from roster_pipeline.models import MLBAM, StrictModel
from roster_pipeline.trace import PlanFailureCode, Trace

# Bump on every breaking change to the plans file's shape.
PLAN_SCHEMA_VERSION: Literal[1] = 1
# Bump whenever the Acquisition Plan instructions or draft contract change.
PLAN_PROMPT_VERSION = "v1"

PlanKind = Literal["need-first-fit", "upside-led-fit"]
PLAN_KINDS: tuple[PlanKind, ...] = ("need-first-fit", "upside-led-fit")

CbaScenarioName = Literal["low", "base", "high"]
# Named CBA scenarios in millions of dollars per Projected WAR (approx.).
CBA_SCENARIOS: tuple[tuple[CbaScenarioName, Literal[8, 10, 12]], ...] = (
    ("low", 8),
    ("base", 10),
    ("high", 12),
)

MIN_PLAN_TARGETS = 2
MAX_PLAN_TARGETS = 4


class PlanTargetDraft(StrictModel):
    """One real non-club target included in an Acquisition Plan."""

    mlbam_id: int = Field(description="Target MLBAM ID matching the club's pool.")
    name: str = Field(min_length=1, description="Target name as the snapshot gives it.")
    position: str = Field(min_length=1, description="Target primary position.")
    team: str | None = Field(
        default=None,
        description="Target team abbreviation as of the lockout, or null for a free agent.",
    )
    contract_kind: Literal["under_contract", "free_agent"] = Field(
        description="Whether the target is under contract/team control or a free agent."
    )
    projected_war_approx: float = Field(
        description="2027 Projected WAR (approx.) from the snapshot."
    )
    salary_2027_dollars: int = Field(
        ge=0,
        description="2027 payroll-fit cost in whole dollars at default assumptions.",
    )
    salary_2027_display: str = Field(
        min_length=1,
        description="Formatted 2027 salary display matching the board.",
    )
    salary_basis: Literal["sourced", "estimated", "break-even"] = Field(
        description="Whether the 2027 cost is sourced, estimated, or a free-agent break-even salary."
    )
    valuation_measure: Literal["surplus value", "break-even salary"] = Field(
        description="Board valuation measure; surplus value for under-contract hitters, "
                    "break-even salary for free agents."
    )
    valuation_display: str = Field(
        min_length=1,
        description="Formatted default valuation display matching the board.",
    )
    rationale: str = Field(
        min_length=1,
        max_length=320,
        description="Short plain-text rationale grounded in tool results.",
    )


class ScenarioTargetValue(StrictModel):
    """One target's valuation and 2027 payroll cost under a single named CBA scenario."""

    mlbam_id: int
    name: str = Field(min_length=1)
    valuation_measure: Literal["surplus value", "break-even salary"]
    valuation_dollars: int | None = Field(
        default=None,
        description="Scenario valuation in whole dollars (surplus value for under-contract hitters; "
                    "break-even salary for free agents, or null when below the minimum salary).",
    )
    valuation_display: str = Field(min_length=1)
    salary_2027_dollars: int | None = Field(
        default=None,
        ge=0,
        description="Target 2027 payroll-fit cost in whole dollars under this CBA scenario, or "
                    "null if a declined option or opt-out leaves no 2027 salary.",
    )


class ScenarioRow(StrictModel):
    """One named CBA scenario ($8M, $10M, or $12M per Projected WAR (approx.))."""

    scenario: CbaScenarioName
    dollars_per_war_millions: Literal[8, 10, 12]
    target_valuations: list[ScenarioTargetValue] = Field(
        min_length=MIN_PLAN_TARGETS,
        max_length=MAX_PLAN_TARGETS,
    )
    combined_salary_2027_dollars: int = Field(ge=0)
    remaining_payroll_room_dollars: int = Field(
        description="Club payroll room minus combined 2027 salary under this scenario (negative if over)."
    )
    fits_payroll_room: bool
    note: str = Field(min_length=1, max_length=280)


class PlanDraft(StrictModel):
    """Structured Acquisition Plan draft checked by `PlanVerifier` before publication."""

    title: str = Field(min_length=1, max_length=120)
    summary: str = Field(min_length=1, max_length=400)
    targets: list[PlanTargetDraft] = Field(
        min_length=MIN_PLAN_TARGETS,
        max_length=MAX_PLAN_TARGETS,
    )
    combined_salary_2027_dollars: int = Field(ge=0)
    payroll_room_dollars: int = Field(ge=0)
    remaining_payroll_room_dollars: int
    scenarios: list[ScenarioRow] = Field(min_length=3, max_length=3)
    trade_offs: list[str] = Field(min_length=2, max_length=4)
    limits_disclosure: str = Field(
        min_length=1,
        max_length=400,
        description="Standard 'what this plan can't tell you' disclosure.",
    )


class PublishedPlan(StrictModel):
    """An Acquisition Plan that passed the plan-level runtime verifier."""

    status: Literal["published"] = "published"
    kind: PlanKind
    input_hash: str = Field(pattern=r"^[0-9a-f]{64}$")
    attempts: int = Field(ge=1)
    plan: PlanDraft
    trace: Trace


class BlockedPlan(StrictModel):
    """An Acquisition Plan whose final draft still failed the runtime verifier after exhausting
    its repair or cost limit (ADR-0014). Carries its trace and failure codes with no plan prose."""

    status: Literal["blocked"] = "blocked"
    kind: PlanKind
    input_hash: str = Field(pattern=r"^[0-9a-f]{64}$")
    attempts: int = Field(ge=1)
    failure_reasons: list[PlanFailureCode] = Field(min_length=1)
    trace: Trace

    @model_validator(mode="after")
    def _fail_closed_trace_has_no_final_prose(self) -> "BlockedPlan":
        if self.trace.final_text:
            raise ValueError("BlockedPlan trace must fail closed with empty final_text")
        return self


PlanEntry = Annotated[PublishedPlan | BlockedPlan, Field(discriminator="status")]


class PlanRunStats(StrictModel):
    """Published, blocked, repair, token and cost totals for a club's `plans.json` file."""

    passed_first_try: int = Field(ge=0)
    retried: int = Field(ge=0)
    published: int = Field(ge=0)
    blocked: int = Field(ge=0)
    verifier_catches: int = Field(ge=0)
    verifier_recoveries: int = Field(ge=0)
    input_tokens: int = Field(ge=0)
    output_tokens: int = Field(ge=0)
    total_cost_usd: float = Field(ge=0.0)

    @model_validator(mode="after")
    def _published_matches_passes(self) -> "PlanRunStats":
        if self.published != self.passed_first_try + self.retried:
            raise ValueError("published must equal passed_first_try + retried")
        return self

    @classmethod
    def of(cls, plans: Sequence[PublishedPlan | BlockedPlan]) -> "PlanRunStats":
        published = [entry for entry in plans if isinstance(entry, PublishedPlan)]
        passed_first = sum(1 for entry in published if entry.attempts == 1)
        return cls(
            passed_first_try=passed_first,
            retried=len(published) - passed_first,
            published=len(published),
            blocked=len(plans) - len(published),
            verifier_catches=sum(entry.trace.verifier_catches for entry in plans),
            verifier_recoveries=sum(1 for entry in plans if entry.trace.verifier_recovered),
            input_tokens=sum(entry.trace.total_input_tokens for entry in plans),
            output_tokens=sum(entry.trace.total_output_tokens for entry in plans),
            total_cost_usd=round(sum(entry.trace.total_cost_usd for entry in plans), 6),
        )


class ClubPlans(StrictModel):
    """A club's committed offline Acquisition Plans (`data/clubs/<ABBR>/plans.json`, ADR-0010,
    ADR-0014). Derived from snapshot facts that include MLB Advanced Media's data, so marked
    © MLBAM."""

    model_config = ConfigDict(json_schema_extra=MLBAM)

    schema_version: Literal[1] = PLAN_SCHEMA_VERSION
    club: str = Field(min_length=1)
    generated_at: AwareDatetime
    snapshot_built_at: AwareDatetime
    prompt_version: str = Field(min_length=1)
    model_id: str = Field(min_length=1)
    stats: PlanRunStats
    plans: list[PlanEntry]

    @model_validator(mode="after")
    def _ordered_unique_and_stats_consistent(self) -> "ClubPlans":
        order = {kind: idx for idx, kind in enumerate(PLAN_KINDS)}
        kinds = [entry.kind for entry in self.plans]
        if len(kinds) != len(set(kinds)):
            raise ValueError("plans must not contain duplicate plan kinds")
        if kinds != sorted(kinds, key=order.__getitem__):
            raise ValueError(f"plans must be ordered by {PLAN_KINDS}")
        expected = PlanRunStats.of(self.plans)
        if self.stats != expected:
            raise ValueError(f"stats {self.stats} does not match plans totals {expected}")
        return self


def plans_schema() -> dict:
    """The JSON Schema for a club's plans file (`data/plans.schema.json`)."""
    return ClubPlans.model_json_schema(mode="serialization")
