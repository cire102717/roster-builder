"""Provider-agnostic `AgentHarness` loop driving a club's connector (`/mcp`) through `ModelRunner`,
with explicit `pre_tool_use` / `post_tool_use` hooks, bounded limits, deterministic context
compaction, and atomic step-by-step `Trace` capture (ADR-0014)."""

from collections.abc import Sequence
from dataclasses import dataclass, replace
import json
from pathlib import Path
import time
from typing import Any
import unicodedata

from roster_pipeline.brief_client import ModelUnavailable
from roster_pipeline.brief_cost import OVERHEAD_TOKENS, Budget
from roster_pipeline.connector_client import ConnectorClient, ConnectorError
from roster_pipeline.model_runner import (
    AssistantMessage,
    BudgetExceeded,
    Message,
    ModelRunner,
    ModelTurn,
    ToolCall,
    ToolOutput,
    ToolResultsMessage,
    ToolSpec,
    TurnRequest,
    UserMessage,
)
from roster_pipeline.runtime_verifier import RuntimeVerifier, VerificationResult
from roster_pipeline.trace import (
    BlockedReason,
    CompactionEvent,
    HarnessLimits,
    Trace,
    TraceStopReason,
    TraceToolCall,
    TraceTurn,
    VerifierEvent,
    write_trace,
)

# Top-level boilerplate keys repeated verbatim on every connector response.
_TOP_LEVEL_BOILERPLATE = frozenset({"sources", "notice"})
# Fields preserved when compacting verbose report citation arrays.
_COMPACT_REPORT_KEYS = frozenset({"published", "publisher"})
_MAX_PROSE_BYTES = 120
_PROSE_EXCERPT_CHARS = 80


@dataclass(frozen=True)
class ToolOutcome:
    """Raw outcome of one attempted tool call passed into `post_tool_use`."""

    call: ToolCall
    result_text: str
    is_error: bool
    latency_ms: int
    blocked_reason: BlockedReason | None = None


class AgentHarness:
    """Bounded multi-step loop over any `ModelRunner` and `ConnectorClient`."""

    def __init__(
        self,
        runner: ModelRunner,
        connector: ConnectorClient,
        *,
        instructions: str,
        limits: HarnessLimits | None = None,
        verifier: RuntimeVerifier | None = None,
        tools: Sequence[ToolSpec] | None = None,
    ) -> None:
        self._runner = runner
        self._connector = connector
        self._instructions = instructions
        self._limits = limits or HarnessLimits()
        self._verifier = verifier
        self._tool_specs = (
            tuple(tools)
            if tools is not None
            else tuple(
                ToolSpec(
                    name=tool["name"],
                    description=tool["description"],
                    input_schema=tool["inputSchema"],
                )
                for tool in connector.list_tools()
            )
        )
        self._tool_names = {tool.name for tool in self._tool_specs}

    def run(
        self,
        task: str,
        *,
        budget: Budget,
        trace_path: Path | None = None,
    ) -> Trace:
        """Runs `task` through the model and connector until completion or a hard limit."""
        messages: list[Message] = [UserMessage(task)]
        draft_texts: list[str] = []
        verified_text = ""
        turns: list[TraceTurn] = []
        # Every connector response is deterministic against a static snapshot (transient HTTP
        # errors raise ConnectorError, not ToolResult(is_error=True)), so caching all connector
        # call keys stops both successful and deterministic-refusal loops.
        seen_calls: set[tuple[str, str]] = set()
        call_tools: dict[str, str] = {}
        inspected_calls: set[str] = set()
        attempted_calls = 0
        verifier_attempts = 0

        def snapshot(stop_reason: TraceStopReason, stop_detail: str | None = None) -> Trace:
            final_text = verified_text if self._verifier is not None else "\n\n".join(draft_texts)
            trace = Trace(
                task=task,
                model=self._runner.model,
                provider=self._runner.provider,
                instructions=self._instructions,
                limits=self._limits,
                turns=list(turns),
                final_text=final_text,
                stop_reason=stop_reason,
                stop_detail=stop_detail,
                total_input_tokens=sum(turn.input_tokens for turn in turns),
                total_output_tokens=sum(turn.output_tokens for turn in turns),
                total_cost_usd=sum(turn.cost_usd for turn in turns),
                total_latency_ms=sum(
                    turn.latency_ms + sum(call.latency_ms for call in turn.tool_calls)
                    for turn in turns
                ),
            )
            if trace_path is not None:
                write_trace(trace, trace_path)
            return trace

        try:
            for turn_index in range(1, self._limits.max_turns + 1):
                request = TurnRequest(
                    instructions=self._instructions,
                    messages=tuple(messages),
                    tools=self._tool_specs,
                    max_output_tokens=self._limits.max_output_tokens,
                )
                try:
                    _check_request_budget(request, budget)
                    reply = self._runner.run(request, budget=budget)
                except BudgetExceeded as error:
                    return snapshot("cost_limit", str(error))
                except ModelUnavailable as error:
                    return snapshot("model_error", str(error))

                turn_cost = budget.prices.cost(reply.usage.input_tokens, reply.usage.output_tokens)
                if reply.text:
                    draft_texts.append(reply.text)

                if reply.stop_reason != "tool_use" or not reply.tool_calls:
                    cut_detail = _why_cut_short(reply)
                    if cut_detail is not None:
                        turns.append(_record_turn(turn_index, reply, turn_cost, tool_calls=[]))
                        return snapshot("cut_short", cut_detail)
                    if self._verifier is None:
                        turns.append(_record_turn(turn_index, reply, turn_cost, tool_calls=[]))
                        return snapshot("completed")
                    verifier_attempts += 1
                    candidate = "\n\n".join(draft_texts)
                    collected = [call for turn in turns for call in turn.tool_calls]
                    verification, event = self.post_draft(
                        draft=candidate,
                        calls=collected,
                        attempt=verifier_attempts,
                    )
                    turns.append(
                        _record_turn(
                            turn_index,
                            reply,
                            turn_cost,
                            tool_calls=[],
                            verifier_event=event,
                        )
                    )
                    if verification.ok:
                        verified_text = candidate
                        return snapshot("completed")
                    draft_texts.clear()
                    if verifier_attempts > self._limits.max_verifier_retries:
                        codes = ", ".join(dict.fromkeys(v.code for v in verification.violations))
                        return snapshot(
                            "verifier_failed",
                            f"Runtime verifier rejected the draft after {verifier_attempts} "
                            f"attempts ({codes}).",
                        )
                    if turn_index == self._limits.max_turns:
                        return snapshot(
                            "max_turns",
                            f"Reached the limit of {self._limits.max_turns} turns before passing "
                            "the runtime verifier.",
                        )
                    messages.append(reply.assistant_message)
                    messages.append(UserMessage(verification.format_feedback()))
                    if trace_path is not None:
                        snapshot("interrupted", "Run in progress.")
                    continue

                if turn_index == self._limits.max_turns:
                    turns.append(_record_turn(turn_index, reply, turn_cost, tool_calls=[]))
                    return snapshot(
                        "max_turns", f"Reached the limit of {self._limits.max_turns} turns."
                    )

                raw_outcomes: list[ToolOutcome] = []
                for call in reply.tool_calls:
                    blocked = self.pre_tool_use(
                        call, seen_calls=seen_calls, attempted_calls=attempted_calls
                    )
                    if blocked is not None:
                        raw_outcomes.append(blocked)
                        if blocked.blocked_reason == "tool_call_limit":
                            recorded, _ = self.post_tool_use(
                                turn_index=turn_index,
                                outcomes=raw_outcomes,
                                messages=None,
                                call_tools=call_tools,
                                inspected_calls=inspected_calls,
                            )
                            turns.append(
                                _record_turn(turn_index, reply, turn_cost, tool_calls=recorded)
                            )
                            return snapshot("max_tool_calls", blocked.result_text)
                        attempted_calls += 1
                        continue

                    started = time.monotonic_ns()
                    try:
                        result = self._connector.call_tool(call.name, call.arguments)
                    except ConnectorError as error:
                        elapsed_ms = max(0, round((time.monotonic_ns() - started) / 1_000_000))
                        raw_outcomes.append(
                            ToolOutcome(
                                call=call,
                                result_text=str(error),
                                is_error=True,
                                latency_ms=elapsed_ms,
                            )
                        )
                        recorded, _ = self.post_tool_use(
                            turn_index=turn_index,
                            outcomes=raw_outcomes,
                            messages=None,
                            call_tools=call_tools,
                            inspected_calls=inspected_calls,
                        )
                        turns.append(
                            _record_turn(turn_index, reply, turn_cost, tool_calls=recorded)
                        )
                        return snapshot("connector_error", str(error))

                    elapsed_ms = max(0, round((time.monotonic_ns() - started) / 1_000_000))
                    seen_calls.add(_call_key(call))
                    call_tools[call.id] = call.name
                    attempted_calls += 1
                    raw_outcomes.append(
                        ToolOutcome(
                            call=call,
                            result_text=result.text,
                            is_error=result.is_error,
                            latency_ms=elapsed_ms,
                        )
                    )

                messages.append(reply.assistant_message)
                recorded, compactions = self.post_tool_use(
                    turn_index=turn_index,
                    outcomes=raw_outcomes,
                    messages=messages,
                    call_tools=call_tools,
                    inspected_calls=inspected_calls,
                )
                turns.append(
                    _record_turn(
                        turn_index,
                        reply,
                        turn_cost,
                        tool_calls=recorded,
                        compactions=compactions,
                    )
                )
                if trace_path is not None:
                    snapshot("interrupted", "Run in progress.")
        except KeyboardInterrupt:
            return snapshot("interrupted", "Run was interrupted.")

        return snapshot("max_turns", f"Reached the limit of {self._limits.max_turns} turns.")

    def pre_tool_use(
        self,
        call: ToolCall,
        *,
        seen_calls: set[tuple[str, str]],
        attempted_calls: int,
    ) -> ToolOutcome | None:
        """Enforces per-run tool-call limit, tool allowlist, and duplicate identical-call guard."""
        if attempted_calls >= self._limits.max_tool_calls:
            return ToolOutcome(
                call=call,
                result_text=f"Reached the limit of {self._limits.max_tool_calls} tool calls.",
                is_error=True,
                latency_ms=0,
                blocked_reason="tool_call_limit",
            )
        if call.name not in self._tool_names:
            return ToolOutcome(
                call=call,
                result_text=f"There's no tool named {call.name}.",
                is_error=True,
                latency_ms=0,
                blocked_reason="unknown_tool",
            )
        if _call_key(call) in seen_calls:
            return ToolOutcome(
                call=call,
                result_text=(
                    f"Duplicate tool call blocked: {call.name} was already called with identical "
                    "arguments in this run. Use the earlier result or choose different arguments."
                ),
                is_error=True,
                latency_ms=0,
                blocked_reason="duplicate_call",
            )
        return None

    def post_tool_use(
        self,
        *,
        turn_index: int,
        outcomes: Sequence[ToolOutcome],
        messages: list[Message] | None,
        call_tools: dict[str, str],
        inspected_calls: set[str],
    ) -> tuple[list[TraceToolCall], list[CompactionEvent]]:
        """Records tool latency into `TraceToolCall`s and deterministically compacts oversized tool
        payloads oldest-first once cumulative tool context bytes pass `limits.max_context_bytes`."""
        recorded = [
            TraceToolCall(
                call_id=outcome.call.id,
                tool=outcome.call.name,
                arguments=dict(outcome.call.arguments),
                result_text=outcome.result_text,
                is_error=outcome.is_error,
                latency_ms=outcome.latency_ms,
                blocked_reason=outcome.blocked_reason,
            )
            for outcome in outcomes
        ]
        if messages is None:
            return recorded, []

        messages.append(
            ToolResultsMessage(
                outputs=tuple(
                    ToolOutput(
                        call_id=item.call_id,
                        content=item.result_text,
                        is_error=item.is_error,
                    )
                    for item in recorded
                )
            )
        )
        total_bytes = _tool_context_bytes(messages)
        if total_bytes <= self._limits.max_context_bytes:
            return recorded, []

        events: list[CompactionEvent] = []
        earliest_compacted: int | None = None
        for idx, message in enumerate(messages):
            if total_bytes <= self._limits.max_context_bytes:
                break
            if not isinstance(message, ToolResultsMessage):
                continue
            updated_outputs: list[ToolOutput] = []
            changed = False
            for out in message.outputs:
                if (
                    total_bytes <= self._limits.max_context_bytes
                    or out.is_error
                    or out.call_id in inspected_calls
                ):
                    updated_outputs.append(out)
                    continue
                inspected_calls.add(out.call_id)
                compacted, preserved_keys = compact_tool_payload(out.content)
                bytes_before = len(out.content.encode("utf-8"))
                bytes_after = len(compacted.encode("utf-8"))
                if bytes_after < bytes_before:
                    updated_outputs.append(
                        ToolOutput(call_id=out.call_id, content=compacted, is_error=out.is_error)
                    )
                    total_bytes -= bytes_before - bytes_after
                    changed = True
                    events.append(
                        CompactionEvent(
                            turn_index=turn_index,
                            call_id=out.call_id,
                            tool=call_tools.get(out.call_id, "unknown"),
                            bytes_before=bytes_before,
                            bytes_after=bytes_after,
                            preserved_keys=preserved_keys,
                        )
                    )
                else:
                    updated_outputs.append(out)
            if changed:
                messages[idx] = ToolResultsMessage(outputs=tuple(updated_outputs))
                if earliest_compacted is None:
                    earliest_compacted = idx
        # Mutating an earlier tool result invalidates prefix-bound provider payloads (such as
        # Anthropic thinking block signatures or OpenAI encrypted reasoning) on any assistant
        # turn that followed it. Clearing `provider_payload` lets adapters synthesize clean wire
        # items from `text` and `tool_calls`.
        if earliest_compacted is not None:
            for later_idx in range(earliest_compacted + 1, len(messages)):
                later = messages[later_idx]
                if isinstance(later, AssistantMessage) and later.provider_payload is not None:
                    messages[later_idx] = replace(later, provider_payload=None)
        return recorded, events

    def post_draft(
        self,
        *,
        draft: str,
        calls: Sequence[TraceToolCall],
        attempt: int,
    ) -> tuple[VerificationResult, VerifierEvent]:
        """Runs the configured `RuntimeVerifier` on a candidate final draft and packages the
        `VerifierEvent` for the trace."""
        assert self._verifier is not None
        result = self._verifier.verify(draft, calls)
        return result, VerifierEvent(
            attempt=attempt,
            passed=result.ok,
            violations=list(result.violations),
        )


def compact_tool_payload(raw_text: str) -> tuple[str, tuple[str, ...]]:
    """Deterministically trims top-level boilerplate (`sources`, `notice`), verbose report metadata
    (preserving `published` and `publisher`), and long non-numeric prose while preserving every
    numeric figure, rule, and identifier verbatim."""
    try:
        parsed = json.loads(raw_text)
    except ValueError:
        return raw_text, ()
    compacted = _compact_json(parsed, depth=0)
    preserved = _preserved_keys(compacted)
    return json.dumps(compacted, ensure_ascii=False, separators=(",", ":"), allow_nan=False), preserved


def _compact_json(value: Any, *, depth: int) -> Any:
    if isinstance(value, dict):
        result: dict[str, Any] = {}
        for key, item in value.items():
            if depth == 0 and key in _TOP_LEVEL_BOILERPLATE:
                continue
            if key == "reports" and isinstance(item, list):
                result[key] = [_compact_report(entry) for entry in item]
                continue
            result[key] = _compact_json(item, depth=depth + 1)
        return result
    if isinstance(value, list):
        return [_compact_json(item, depth=depth + 1) for item in value]
    if isinstance(value, str):
        if len(value.encode("utf-8")) > _MAX_PROSE_BYTES and not any(ch.isdigit() for ch in value):
            return f"{_safe_excerpt(value, _PROSE_EXCERPT_CHARS)}... [compacted]"
        return value
    return value


def _compact_report(entry: Any) -> Any:
    if not isinstance(entry, dict):
        return entry
    compact: dict[str, Any] = {}
    for key, value in entry.items():
        if key in _COMPACT_REPORT_KEYS or isinstance(value, (int, float)) and not isinstance(value, bool):
            compact[key] = value
    return compact or entry


def _safe_excerpt(text: str, max_chars: int) -> str:
    """Truncates `text` to at most `max_chars` characters without splitting a combining sequence."""
    cut = min(len(text), max_chars)
    while cut > 0 and cut < len(text) and unicodedata.combining(text[cut]):
        cut -= 1
    return text[:cut].rstrip()


def _preserved_keys(value: Any) -> tuple[str, ...]:
    if isinstance(value, dict):
        return tuple(sorted(str(k) for k in value))
    if isinstance(value, list):
        keys: set[str] = set()
        for item in value:
            if isinstance(item, dict):
                keys.update(str(k) for k in item)
        return tuple(sorted(keys))
    return ()


def _check_request_budget(request: TurnRequest, budget: Budget) -> None:
    """Upfront worst-case cost check independent of any specific `ModelRunner` implementation."""
    sent = _estimate_request_bytes(request) + OVERHEAD_TOKENS
    most = budget.prices.cost(sent, request.max_output_tokens)
    if not budget.covers(most):
        raise BudgetExceeded(
            f"The next reply could cost up to ${most:.2f}, which could pass the "
            f"cost limit of ${budget.max_usd:.2f}."
        )


def _estimate_request_bytes(request: TurnRequest) -> int:
    payload = {
        "instructions": request.instructions,
        "tools": [
            {"name": t.name, "description": t.description, "input_schema": t.input_schema}
            for t in request.tools
        ],
        "messages": [_serialize_message(m) for m in request.messages],
    }
    return len(json.dumps(payload, ensure_ascii=False).encode("utf-8"))


def _serialize_message(message: Message) -> dict[str, Any]:
    if isinstance(message, UserMessage):
        return {"role": "user", "content": message.text}
    if isinstance(message, AssistantMessage):
        if message.provider_payload is not None:
            return {"role": "assistant", "payload": list(message.provider_payload)}
        return {
            "role": "assistant",
            "text": message.text,
            "tool_calls": [
                {"id": c.id, "name": c.name, "arguments": c.arguments} for c in message.tool_calls
            ],
        }
    return {
        "role": "tool",
        "outputs": [
            {"call_id": o.call_id, "content": o.content, "is_error": o.is_error}
            for o in message.outputs
        ],
    }


def _tool_context_bytes(messages: Sequence[Message]) -> int:
    return sum(
        len(out.content.encode("utf-8"))
        for message in messages
        if isinstance(message, ToolResultsMessage)
        for out in message.outputs
    )


def _call_key(call: ToolCall) -> tuple[str, str]:
    return (
        call.name,
        json.dumps(call.arguments, sort_keys=True, separators=(",", ":"), ensure_ascii=False),
    )


def _record_turn(
    turn_index: int,
    reply: ModelTurn,
    cost_usd: float,
    *,
    tool_calls: Sequence[TraceToolCall],
    compactions: Sequence[CompactionEvent] = (),
    verifier_event: VerifierEvent | None = None,
) -> TraceTurn:
    return TraceTurn(
        turn_index=turn_index,
        text=reply.text,
        stop_reason=reply.stop_reason,
        raw_stop_reason=reply.raw_stop_reason,
        input_tokens=reply.usage.input_tokens,
        output_tokens=reply.usage.output_tokens,
        cost_usd=cost_usd,
        latency_ms=reply.latency_ms,
        model_echo=reply.model_echo,
        tool_calls=list(tool_calls),
        compactions=list(compactions),
        verifier_event=verifier_event,
    )


def _why_cut_short(last: ModelTurn) -> str | None:
    if last.stop_reason != "end_turn":
        reason = last.raw_stop_reason if last.stop_reason == "other" else last.stop_reason
        return f"The model stopped with {reason}"
    if not last.text.strip():
        return "The model ended without an answer"
    return None
