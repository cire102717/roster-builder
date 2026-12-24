"""Brief model client interface, `RecordedModelClient` and retry/block orchestration (ADR-0007).

T7 defines the `BriefModelClient` protocol and `RecordedModelClient` so citation checks and the
15-hitter eval run deterministically without network calls. T8 (#198) plugs in
`BedrockConverseClient` against the same interface."""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
import json
from pathlib import Path
from typing import Protocol

from roster_pipeline.brief_models import (
    BRIEF_SCHEMA_VERSION,
    BlockedBrief,
    PublishedBrief,
)
from roster_pipeline.brief_validator import BriefDraft, validate_brief, validated_sections
from roster_pipeline.facts import FactSheet

# Current prompt version; bump whenever prompt wording or instructions change.
PROMPT_VERSION = "v1"


@dataclass(frozen=True)
class ModelResponse:
    """One model attempt's structured output and token counts."""

    draft: BriefDraft | None
    model_id: str
    input_tokens: int = 0
    output_tokens: int = 0
    raw_error: str | None = None


class BriefModelClient(Protocol):
    """Interface implemented by `RecordedModelClient` (T7) and `BedrockConverseClient` (T8)."""

    @property
    def model_id(self) -> str: ...

    def generate(
        self,
        fact_sheet: FactSheet,
        *,
        retry_feedback: Sequence[str] | None = None,
    ) -> ModelResponse: ...


@dataclass(frozen=True)
class RecordedCall:
    """Record of one `generate` invocation on `RecordedModelClient`, for test assertions."""

    mlbam_id: int
    attempt: int
    retry_feedback: tuple[str, ...] | None


class RecordedModelClient:
    """Deterministic `BriefModelClient` backed by recorded responses (no network calls).

    Maps each `mlbam_id` to a sequence of `ModelResponse` objects (one for first attempt, an
    optional second for retry). If a target only has one recorded response and retries, the
    last response is replayed."""

    def __init__(
        self,
        responses: Mapping[int, Sequence[ModelResponse]],
        *,
        model_id: str = "recorded-model-v1",
    ) -> None:
        self._responses = {int(k): list(v) for k, v in responses.items()}
        self._model_id = model_id
        self._counts: dict[int, int] = {}
        self.calls: list[RecordedCall] = []

    @property
    def model_id(self) -> str:
        return self._model_id

    @classmethod
    def from_json(cls, raw_json: str) -> "RecordedModelClient":
        """Loads recorded responses from a JSON string."""
        data = json.loads(raw_json)
        model_id = data.get("model_id", "recorded-model-v1")
        parsed: dict[int, list[ModelResponse]] = {}
        for mlbam_str, attempts in data["responses"].items():
            mlbam_id = int(mlbam_str)
            parsed[mlbam_id] = [
                ModelResponse(
                    draft=(
                        BriefDraft.model_validate(item["draft"])
                        if item.get("draft") is not None
                        else None
                    ),
                    model_id=item.get("model_id", model_id),
                    input_tokens=int(item.get("input_tokens", 0)),
                    output_tokens=int(item.get("output_tokens", 0)),
                    raw_error=item.get("raw_error"),
                )
                for item in attempts
            ]
        return cls(parsed, model_id=model_id)

    @classmethod
    def from_file(cls, path: Path) -> "RecordedModelClient":
        """Loads recorded responses from a JSON file on disk."""
        return cls.from_json(path.read_text(encoding="utf-8"))

    def generate(
        self,
        fact_sheet: FactSheet,
        *,
        retry_feedback: Sequence[str] | None = None,
    ) -> ModelResponse:
        pid = fact_sheet.mlbam_id
        if pid not in self._responses or not self._responses[pid]:
            raise KeyError(f"No recorded response for target {pid} ({fact_sheet.player_name})")
        idx = self._counts.get(pid, 0)
        self._counts[pid] = idx + 1
        self.calls.append(
            RecordedCall(
                mlbam_id=pid,
                attempt=idx + 1,
                retry_feedback=tuple(retry_feedback) if retry_feedback is not None else None,
            )
        )
        attempts = self._responses[pid]
        return attempts[idx] if idx < len(attempts) else attempts[-1]


def produce_brief(
    fact_sheet: FactSheet,
    client: BriefModelClient,
    *,
    other_club_names: Sequence[str],
    prompt_version: str = PROMPT_VERSION,
    schema_version: int = BRIEF_SCHEMA_VERSION,
) -> PublishedBrief | BlockedBrief:
    """Runs generation + citation check with at most one retry (ADR-0007).

    Returns a `PublishedBrief` on first-try or retry pass, or a `BlockedBrief` with no prose
    after a second failure."""
    input_hash = fact_sheet.canonical_hash(
        prompt_version=prompt_version,
        schema_version=schema_version,
        model_id=client.model_id,
    )
    total_input_tokens = 0
    total_output_tokens = 0

    # Attempt 1
    first = client.generate(fact_sheet, retry_feedback=None)
    total_input_tokens += first.input_tokens
    total_output_tokens += first.output_tokens
    result = validate_brief(first.draft, fact_sheet, other_club_names=other_club_names)
    if result.ok and first.draft is not None:
        summary, case_for, case_against, focus_areas = validated_sections(first.draft)
        return PublishedBrief(
            mlbam_id=fact_sheet.mlbam_id,
            name=fact_sheet.player_name,
            input_hash=input_hash,
            attempts=1,
            input_tokens=total_input_tokens,
            output_tokens=total_output_tokens,
            summary=summary,
            case_for=case_for,
            case_against=case_against,
            development_focus_areas=focus_areas,
            facts=list(result.cited_facts),
        )

    # Attempt 2 (one retry with concrete validation feedback)
    second = client.generate(fact_sheet, retry_feedback=result.messages)
    total_input_tokens += second.input_tokens
    total_output_tokens += second.output_tokens
    retry_result = validate_brief(second.draft, fact_sheet, other_club_names=other_club_names)
    if retry_result.ok and second.draft is not None:
        summary, case_for, case_against, focus_areas = validated_sections(second.draft)
        return PublishedBrief(
            mlbam_id=fact_sheet.mlbam_id,
            name=fact_sheet.player_name,
            input_hash=input_hash,
            attempts=2,
            input_tokens=total_input_tokens,
            output_tokens=total_output_tokens,
            summary=summary,
            case_for=case_for,
            case_against=case_against,
            development_focus_areas=focus_areas,
            facts=list(retry_result.cited_facts),
        )

    # Second failure -> Blocked Brief with zero prose recorded.
    return BlockedBrief(
        mlbam_id=fact_sheet.mlbam_id,
        name=fact_sheet.player_name,
        input_hash=input_hash,
        attempts=2,
        input_tokens=total_input_tokens,
        output_tokens=total_output_tokens,
        failure_reasons=retry_result.codes,
    )
