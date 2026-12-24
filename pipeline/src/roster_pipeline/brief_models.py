"""The shapes of a club's Acquisition & Development Briefs (ADR-0007): the facts a Brief cites,
published and blocked Briefs, run telemetry and the club's committed `briefs.json` file.

These models are the single source of truth for `data/briefs.schema.json` and the app's
generated `app/src/briefs.gen.ts`."""

from typing import Annotated, Literal

from pydantic import AwareDatetime, ConfigDict, Field, HttpUrl, model_validator

from roster_pipeline.models import MLBAM, StrictModel

# Bump on every breaking change to the Briefs file's shape.
BRIEF_SCHEMA_VERSION: Literal[1] = 1

# One-page upright print ceilings enforced in both the schema and the citation check.
CLAIM_MAX_CHARS = 200
FOCUS_AREA_TITLE_MAX_CHARS = 60
MIN_SECTION_ITEMS = 2
MAX_SECTION_ITEMS = 3
MAX_BRIEF_PROSE_CHARS = 1800
MAX_CITED_FACTS = 24

# Unit of a Fact's underlying value, which selects its citation-check rounding rule.
FactUnit = Literal[
    "count",
    "rate",
    "war",
    "runs",
    "percent",
    "mph",
    "degrees",
    "dollars",
    "season",
    "years",
    "text",
    "boolean",
]

# Structured citation-check failure codes recorded on a Blocked Brief. Never model prose.
BriefFailureCode = Literal[
    "malformed_response",
    "missing_section",
    "missing_citations",
    "unknown_fact_id",
    "ungrounded_number",
    "markup_detected",
    "other_club_name",
    "overlong_brief",
]


class Fact(StrictModel):
    """A single value from the snapshot, default valuation or club profile, with a deterministic
    ID, that a Brief may cite."""

    id: str = Field(min_length=1, description="Deterministic fact ID cited by claims.")
    label: str = Field(min_length=1,
                       description="Short plain-English description shown in citation popovers "
                                   "and the print index.")
    value: bool | int | float | str = Field(
        description="Underlying typed value checked by the citation check.")
    unit: FactUnit = Field(description="Unit of the value, which sets the citation check's "
                                       "rounding rule.")
    display: str = Field(min_length=1, description="Formatted display value shown to the reader.")
    source: str = Field(min_length=1, description="Where the fact comes from.")
    source_url: HttpUrl | None = Field(
        default=None,
        description="URL of the cited public report when the fact rests on one.")


class Claim(StrictModel):
    """A statement in a Brief, together with the facts it cites."""

    text: str = Field(min_length=1, max_length=CLAIM_MAX_CHARS,
                      description="Plain-text statement.")
    fact_ids: list[str] = Field(min_length=1,
                                description="Fact IDs backing every number and claim in text.")


class DevelopmentFocusArea(StrictModel):
    """One of two or three specific, cited parts of a target's game that the club's player
    development staff could improve."""

    area: str = Field(min_length=1, max_length=FOCUS_AREA_TITLE_MAX_CHARS,
                      description="Short plain-text title for the development focus area.")
    text: str = Field(min_length=1, max_length=CLAIM_MAX_CHARS,
                      description="Plain-text explanation grounded in snapshot facts.")
    fact_ids: list[str] = Field(min_length=1,
                                description="Fact IDs backing every number and claim in this "
                                            "development focus area.")


class PublishedBrief(StrictModel):
    """A Brief for one target that passed the citation check."""

    status: Literal["published"] = "published"
    mlbam_id: int = Field(description="The target's MLBAM ID, matching the club's pool.")
    name: str = Field(min_length=1, description="The target's name as the snapshot gives it.")
    input_hash: str = Field(pattern=r"^[0-9a-f]{64}$",
                            description="SHA-256 of the canonical fact sheet and version inputs.")
    attempts: Literal[1, 2] = Field(description="Which attempt passed the citation check: 1 on the "
                                                "first try, 2 after one retry.")
    input_tokens: int = Field(ge=0, description="Total model input tokens across attempts.")
    output_tokens: int = Field(ge=0, description="Total model output tokens across attempts.")
    # Headline recommendation tailored to the club.
    summary: Claim
    case_for: list[Claim] = Field(
        min_length=MIN_SECTION_ITEMS, max_length=MAX_SECTION_ITEMS,
        description="Two or three cited claims making the case to acquire the target.")
    case_against: list[Claim] = Field(
        min_length=MIN_SECTION_ITEMS, max_length=MAX_SECTION_ITEMS,
        description="Two or three cited claims making the case against acquiring the target.")
    development_focus_areas: list[DevelopmentFocusArea] = Field(
        min_length=MIN_SECTION_ITEMS, max_length=MAX_SECTION_ITEMS,
        description="Two or three specific, cited development focus areas.")
    facts: list[Fact] = Field(
        min_length=1, max_length=MAX_CITED_FACTS,
        description="Facts cited by this Brief, sorted by fact ID.")

    @model_validator(mode="after")
    def _cited_facts_present_and_sorted(self) -> "PublishedBrief":
        ids = [fact.id for fact in self.facts]
        if ids != sorted(set(ids)):
            raise ValueError("facts must have unique IDs sorted in ascending order")
        available = set(ids)
        cited: set[str] = set()
        for claim in (self.summary, *self.case_for, *self.case_against,
                      *self.development_focus_areas):
            for fact_id in claim.fact_ids:
                if fact_id not in available:
                    raise ValueError(f"cited fact ID {fact_id!r} is missing from facts")
                cited.add(fact_id)
        if cited != available:
            extra = sorted(available - cited)
            raise ValueError(f"facts contains uncited entries: {', '.join(extra)}")
        return self


class BlockedBrief(StrictModel):
    """A Brief that failed the citation check after one retry (ADR-0007). Recorded with no
    prose, never shown to the reader, and counted on the methodology page."""

    status: Literal["blocked"] = "blocked"
    mlbam_id: int = Field(description="The target's MLBAM ID, matching the club's pool.")
    name: str = Field(min_length=1, description="The target's name as the snapshot gives it.")
    input_hash: str = Field(pattern=r"^[0-9a-f]{64}$",
                            description="SHA-256 of the canonical fact sheet and version inputs.")
    attempts: Literal[2] = 2
    input_tokens: int = Field(ge=0, description="Total model input tokens across both attempts.")
    output_tokens: int = Field(ge=0, description="Total model output tokens across both attempts.")
    failure_reasons: list[BriefFailureCode] = Field(
        min_length=1,
        description="Citation-check failure codes from the final attempt. No model prose is "
                    "recorded.")


class BriefRunStats(StrictModel):
    """Pass, retry, block and token counts for a club's Briefs file, published on the
    methodology page."""

    passed_first_try: int = Field(ge=0, description="Briefs that passed on the first attempt.")
    retried: int = Field(ge=0, description="Briefs that passed on the retry attempt.")
    published: int = Field(ge=0, description="Total published Briefs (passed_first_try + retried).")
    blocked: int = Field(ge=0, description="Briefs blocked after failing the retry.")
    input_tokens: int = Field(ge=0, description="Total model input tokens across all Briefs.")
    output_tokens: int = Field(ge=0, description="Total model output tokens across all Briefs.")

    @model_validator(mode="after")
    def _published_matches_passes(self) -> "BriefRunStats":
        if self.published != self.passed_first_try + self.retried:
            raise ValueError("published must equal passed_first_try + retried")
        return self


BriefEntry = Annotated[PublishedBrief | BlockedBrief, Field(discriminator="status")]


class Briefs(StrictModel):
    """A club's committed Acquisition & Development Briefs (`data/clubs/<ABBR>/briefs.json`,
    ADR-0007, ADR-0010). Derived from snapshot facts that include MLB Advanced Media's data,
    so marked © MLBAM."""

    model_config = ConfigDict(json_schema_extra=MLBAM)

    schema_version: Literal[1] = BRIEF_SCHEMA_VERSION
    club: str = Field(min_length=1, description="The club's abbreviation, matching its folder in "
                                                "data/clubs/.")
    generated_at: AwareDatetime = Field(description="When this Briefs file was generated.")
    snapshot_built_at: AwareDatetime = Field(description="The `built_at` timestamp of the "
                                                         "snapshot these Briefs cite.")
    prompt_version: str = Field(min_length=1, description="Version identifier of the Brief prompt.")
    model_id: str = Field(min_length=1, description="Identifier of the model that wrote the "
                                                    "Briefs.")
    stats: BriefRunStats
    briefs: list[BriefEntry] = Field(description="One entry per generated target, sorted by "
                                                 "MLBAM ID.")

    @model_validator(mode="after")
    def _ordered_and_stats_consistent(self) -> "Briefs":
        ids = [entry.mlbam_id for entry in self.briefs]
        if ids != sorted(set(ids)):
            raise ValueError("briefs must have unique mlbam_id values sorted in ascending order")
        passed_first = sum(1 for b in self.briefs
                           if isinstance(b, PublishedBrief) and b.attempts == 1)
        retried = sum(1 for b in self.briefs
                      if isinstance(b, PublishedBrief) and b.attempts == 2)
        blocked = sum(1 for b in self.briefs if isinstance(b, BlockedBrief))
        input_tokens = sum(b.input_tokens for b in self.briefs)
        output_tokens = sum(b.output_tokens for b in self.briefs)
        expected = BriefRunStats(
            passed_first_try=passed_first,
            retried=retried,
            published=passed_first + retried,
            blocked=blocked,
            input_tokens=input_tokens,
            output_tokens=output_tokens,
        )
        if self.stats != expected:
            raise ValueError(f"stats {self.stats} does not match briefs totals {expected}")
        return self


def briefs_schema() -> dict:
    """The JSON Schema for a club's Briefs file, which the app's types are generated from."""
    return Briefs.model_json_schema(mode="serialization")
