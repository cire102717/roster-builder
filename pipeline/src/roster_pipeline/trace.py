"""Step-by-step `Trace` models and atomic persistence for the agent harness (ADR-0014).

Every turn, tool call, full tool result, blocked call, context compaction event, latency, token
count, dollar cost, and stop reason is recorded so CI and the runtime verifier can replay runs
deterministically without calling a model."""

import os
from pathlib import Path
import tempfile
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

Provider = Literal["anthropic", "openai"]
StopReason = Literal["end_turn", "tool_use", "max_tokens", "refusal", "other"]

BlockedReason = Literal["unknown_tool", "duplicate_call", "tool_call_limit"]
PlanFailureCode = Literal[
    "plan_malformed",
    "plan_target_count",
    "plan_invalid_target",
    "plan_uninspected_target",
    "plan_payroll_overrun",
    "plan_payroll_math",
    "plan_mixed_valuation",
    "plan_missing_scenario",
    "plan_scenario_bleed",
    "plan_missing_disclosure",
    "invented_number",
    "wrong_hitter_number",
    "raw_markup",
    "other_club_leak",
    "empty_or_unfinished",
]
ViolationCode = Literal[
    "invented_number",
    "wrong_hitter_number",
    "other_club_leak",
    "missed_refusal",
    "shared_name_ambiguity",
    "partial_list_complete",
    "tool_limit_exceeded",
    "raw_markup",
    "empty_or_unfinished",
    "plan_malformed",
    "plan_target_count",
    "plan_invalid_target",
    "plan_uninspected_target",
    "plan_payroll_overrun",
    "plan_payroll_math",
    "plan_mixed_valuation",
    "plan_missing_scenario",
    "plan_scenario_bleed",
    "plan_missing_disclosure",
]
TraceStopReason = Literal[
    "completed",
    "max_turns",
    "max_tool_calls",
    "cost_limit",
    "model_error",
    "connector_error",
    "cut_short",
    "verifier_failed",
    "interrupted",
]


class _TraceModel(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class HarnessLimits(_TraceModel):
    """Hard execution limits enforced by `AgentHarness`."""

    max_turns: int = Field(default=8, ge=1)
    max_tool_calls: int = Field(default=20, ge=1)
    max_output_tokens: int = Field(default=16_000, ge=1)
    max_context_bytes: int = Field(default=32_000, ge=1)
    max_verifier_retries: int = Field(default=2, ge=0)


class TraceToolCall(_TraceModel):
    """One tool invocation attempted during a turn, with its full uncompacted result."""

    call_id: str
    tool: str
    arguments: dict[str, Any]
    result_text: str
    is_error: bool
    latency_ms: int = Field(ge=0)
    blocked_reason: BlockedReason | None = None


class CompactionEvent(_TraceModel):
    """One deterministic context compaction applied to an older tool result in conversation memory."""

    turn_index: int = Field(ge=1)
    call_id: str
    tool: str
    bytes_before: int = Field(ge=0)
    bytes_after: int = Field(ge=0)
    preserved_keys: tuple[str, ...] = ()


class VerifierViolation(_TraceModel):
    """One deterministic runtime verifier failure with its code, message and offending span."""

    code: ViolationCode
    message: str
    span: str | None = None


class VerifierEvent(_TraceModel):
    """One `post_draft` runtime verifier check recorded on a candidate answer turn."""

    attempt: int = Field(ge=1)
    passed: bool
    violations: list[VerifierViolation] = Field(default_factory=list)


class TraceTurn(_TraceModel):
    """One model turn and the tool calls / compactions / verifier check executed after it."""

    turn_index: int = Field(ge=1)
    text: str
    stop_reason: StopReason
    raw_stop_reason: str
    input_tokens: int = Field(ge=0)
    output_tokens: int = Field(ge=0)
    cost_usd: float = Field(ge=0.0)
    latency_ms: int = Field(ge=0)
    model_echo: str
    tool_calls: list[TraceToolCall] = Field(default_factory=list)
    compactions: list[CompactionEvent] = Field(default_factory=list)
    verifier_event: VerifierEvent | None = None


class Trace(_TraceModel):
    """Complete, lossless record of one `AgentHarness` run."""

    task: str
    model: str
    provider: Provider
    instructions: str
    limits: HarnessLimits
    turns: list[TraceTurn] = Field(default_factory=list)
    final_text: str = ""
    stop_reason: TraceStopReason
    stop_detail: str | None = None
    total_input_tokens: int = Field(default=0, ge=0)
    total_output_tokens: int = Field(default=0, ge=0)
    total_cost_usd: float = Field(default=0.0, ge=0.0)
    total_latency_ms: int = Field(default=0, ge=0)

    @property
    def all_tool_calls(self) -> list[TraceToolCall]:
        return [call for turn in self.turns for call in turn.tool_calls]

    @property
    def all_compactions(self) -> list[CompactionEvent]:
        return [event for turn in self.turns for event in turn.compactions]

    @property
    def all_verifier_events(self) -> list[VerifierEvent]:
        return [turn.verifier_event for turn in self.turns if turn.verifier_event is not None]

    @property
    def verifier_catches(self) -> int:
        return sum(not event.passed for event in self.all_verifier_events)

    @property
    def verifier_recovered(self) -> bool:
        return self.stop_reason == "completed" and self.verifier_catches > 0


def write_text_atomic(path: Path, text: str) -> None:
    """Writes UTF-8 `text` to `path` atomically via temp file + `fsync` + `0o644` + `os.replace`."""
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}.", suffix=".tmp")
    tmp_path = Path(tmp_name)
    opened = False
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            opened = True
            handle.write(text)
            handle.flush()
            os.fsync(handle.fileno())
        os.chmod(tmp_path, 0o644)
        os.replace(tmp_path, path)
    except BaseException:
        if not opened:
            os.close(fd)
        if tmp_path.exists():
            tmp_path.unlink()
        raise


def write_trace(trace: Trace, path: Path) -> None:
    """Writes `trace` atomically via a temp file + `os.replace`, cleaning up on error."""
    write_text_atomic(path, trace.model_dump_json(indent=2) + "\n")


def read_trace(path: Path) -> Trace:
    """Reloads and validates a saved `Trace` losslessly."""
    return Trace.model_validate_json(path.read_text(encoding="utf-8"))
