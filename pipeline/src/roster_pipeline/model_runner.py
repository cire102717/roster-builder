"""Provider-agnostic `ModelRunner` interface, normalized turn types, model catalog and adapters
(ADR-0015). Callers such as `Assistant` and the agent harness depend only on `ModelRunner` and
normalized turns, never on provider-specific SDK responses."""

from collections.abc import Sequence
from dataclasses import dataclass
import json
import os
import time
from typing import Any, Literal, Protocol

from roster_pipeline import claude_api, openai_api
from roster_pipeline.brief_client import ModelUnavailable
from roster_pipeline.brief_cost import OVERHEAD_TOKENS, Budget, Prices
from roster_pipeline.claude_api import ClaudeApiClient
from roster_pipeline.connector_runs import DEFAULT_MODEL
from roster_pipeline.openai_api import OpenAiApiClient

Provider = Literal["anthropic", "openai"]
StopReason = Literal["end_turn", "tool_use", "max_tokens", "refusal", "other"]


@dataclass(frozen=True)
class ModelSpec:
    """A supported model's identifier, provider and token prices."""

    model: str
    provider: Provider
    prices: Prices


@dataclass(frozen=True)
class ToolSpec:
    """A read-only tool declaration exposed to a model."""

    name: str
    description: str
    input_schema: dict[str, Any]


@dataclass(frozen=True)
class ToolCall:
    """One tool invocation requested by the model."""

    id: str
    name: str
    arguments: dict[str, Any]


@dataclass(frozen=True)
class ToolOutput:
    """The result returned to the model for one `ToolCall`."""

    call_id: str
    content: str
    is_error: bool = False


@dataclass(frozen=True)
class UserMessage:
    """A user message in a normalized conversation."""

    text: str


@dataclass(frozen=True)
class AssistantMessage:
    """An assistant message in a normalized conversation.

    `provider_payload` holds opaque raw items from the provider (such as Anthropic thinking blocks
    or OpenAI reasoning/output items) so multi-turn calls preserve exact provider state without
    leaking provider types into callers. When `None`, adapters synthesize wire items from `text`
    and `tool_calls`.
    """

    text: str
    tool_calls: tuple[ToolCall, ...] = ()
    provider_payload: tuple[dict[str, Any], ...] | None = None


@dataclass(frozen=True)
class ToolResultsMessage:
    """One or more tool results returned after an assistant turn requested tool calls."""

    outputs: tuple[ToolOutput, ...]


Message = UserMessage | AssistantMessage | ToolResultsMessage


@dataclass(frozen=True)
class TurnRequest:
    """One provider-neutral model turn request."""

    instructions: str
    messages: tuple[Message, ...]
    tools: tuple[ToolSpec, ...] = ()
    max_output_tokens: int = 16_000


@dataclass(frozen=True)
class Usage:
    """Billed input and output tokens for one turn."""

    input_tokens: int
    output_tokens: int


@dataclass(frozen=True)
class ModelTurn:
    """One provider-neutral model reply."""

    text: str
    tool_calls: tuple[ToolCall, ...]
    stop_reason: StopReason
    raw_stop_reason: str
    usage: Usage
    latency_ms: int
    model_echo: str
    assistant_message: AssistantMessage


class BudgetExceeded(Exception):
    """The next turn's worst-case cost would exceed the run's cost limit."""


class ModelRunner(Protocol):
    """Narrow model-call seam satisfied by Anthropic and OpenAI adapters."""

    @property
    def model(self) -> str: ...

    @property
    def provider(self) -> Provider: ...

    def run(self, request: TurnRequest, *, budget: Budget) -> ModelTurn: ...


# Supported models and standard per-million-token prices.
# Anthropic prices (global routing; Haiku 5.5 for prompts <= 100K tokens) from
# platform.claude.com/docs/en/about-claude/pricing, read 2026-12-29.
# OpenAI prices (standard tier, short context) from openai.com/api/pricing, read 2026-12-29.
MODELS: dict[str, ModelSpec] = {
    DEFAULT_MODEL: ModelSpec(DEFAULT_MODEL, "anthropic", Prices(input=4.00, output=20.00)),
    claude_api.MODEL_ID: ModelSpec(claude_api.MODEL_ID, "anthropic", claude_api.PRICES),
    "claude-haiku-5-5": ModelSpec("claude-haiku-5-5", "anthropic", Prices(input=0.10, output=0.50)),
    "gpt-6.2-sol": ModelSpec("gpt-6.2-sol", "openai", Prices(input=2.00, output=10.00)),
    "gpt-6-luna": ModelSpec("gpt-6-luna", "openai", Prices(input=0.10, output=0.50)),
}
PRICES: dict[str, Prices] = {model: spec.prices for model, spec in MODELS.items()}

_ANTHROPIC_STOP_REASONS: dict[str, StopReason] = {
    "end_turn": "end_turn",
    "tool_use": "tool_use",
    "max_tokens": "max_tokens",
    "refusal": "refusal",
}


def _check_budget(body: dict[str, Any], max_output_tokens: int, budget: Budget) -> None:
    """Stops before calling the network if the worst-case turn could pass `budget`'s limit."""
    sent = len(json.dumps(body, ensure_ascii=False).encode()) + OVERHEAD_TOKENS
    most = budget.prices.cost(sent, max_output_tokens)
    if not budget.covers(most):
        raise BudgetExceeded(
            f"The next reply could cost up to ${most:.2f}, which could pass the "
            f"cost limit of ${budget.max_usd:.2f}."
        )


def _anthropic_messages(messages: Sequence[Message]) -> list[dict[str, Any]]:
    wire: list[dict[str, Any]] = []
    for message in messages:
        if isinstance(message, UserMessage):
            wire.append({"role": "user", "content": message.text})
        elif isinstance(message, AssistantMessage):
            if message.provider_payload is not None:
                content = [dict(block) for block in message.provider_payload]
            else:
                content = []
                if message.text:
                    content.append({"type": "text", "text": message.text})
                for call in message.tool_calls:
                    content.append(
                        {
                            "type": "tool_use",
                            "id": call.id,
                            "name": call.name,
                            "input": dict(call.arguments),
                        }
                    )
            wire.append({"role": "assistant", "content": content})
        elif isinstance(message, ToolResultsMessage):
            wire.append(
                {
                    "role": "user",
                    "content": [
                        {
                            "type": "tool_result",
                            "tool_use_id": out.call_id,
                            "content": out.content,
                            "is_error": out.is_error,
                        }
                        for out in message.outputs
                    ],
                }
            )
    return wire


class AnthropicRunner:
    """`ModelRunner` adapter over Anthropic's Messages API via `ClaudeApiClient`."""

    provider: Provider = "anthropic"

    def __init__(self, client: ClaudeApiClient, *, model: str) -> None:
        self._client = client
        self._model = model

    @property
    def model(self) -> str:
        return self._model

    def run(self, request: TurnRequest, *, budget: Budget) -> ModelTurn:
        body: dict[str, Any] = {
            "model": self._model,
            "system": request.instructions,
            "messages": _anthropic_messages(request.messages),
            "max_tokens": request.max_output_tokens,
            "inference_geo": "global",
        }
        if request.tools:
            body["tools"] = [
                {
                    "name": tool.name,
                    "description": tool.description,
                    "input_schema": tool.input_schema,
                }
                for tool in request.tools
            ]
        _check_budget(body, request.max_output_tokens, budget)
        started = time.monotonic_ns()
        reply = self._client.send(body)
        latency_ms = max(0, round((time.monotonic_ns() - started) / 1_000_000))
        usage = Usage(
            input_tokens=reply.usage.input_tokens,
            output_tokens=reply.usage.output_tokens,
        )
        budget.record(usage.input_tokens, usage.output_tokens)
        text = "\n\n".join(block.text for block in reply.content if block.type == "text")
        tool_calls = tuple(
            ToolCall(id=block.id, name=block.name, arguments=dict(block.input))
            for block in reply.content
            if block.type == "tool_use"
        )
        raw_stop = reply.stop_reason or "unknown"
        stop_reason = _ANTHROPIC_STOP_REASONS.get(raw_stop, "other")
        payload = tuple(block.to_dict() for block in reply.content)
        return ModelTurn(
            text=text,
            tool_calls=tool_calls,
            stop_reason=stop_reason,
            raw_stop_reason=raw_stop,
            usage=usage,
            latency_ms=latency_ms,
            model_echo=reply.model,
            assistant_message=AssistantMessage(
                text=text,
                tool_calls=tool_calls,
                provider_payload=payload,
            ),
        )


def _openai_input(messages: Sequence[Message]) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    for message in messages:
        if isinstance(message, UserMessage):
            items.append({"role": "user", "content": message.text})
        elif isinstance(message, AssistantMessage):
            if message.provider_payload is not None:
                items.extend(dict(item) for item in message.provider_payload)
            else:
                if message.text:
                    items.append({"role": "assistant", "content": message.text})
                for call in message.tool_calls:
                    items.append(
                        {
                            "type": "function_call",
                            "call_id": call.id,
                            "name": call.name,
                            "arguments": json.dumps(call.arguments, ensure_ascii=False),
                        }
                    )
        elif isinstance(message, ToolResultsMessage):
            for out in message.outputs:
                output = out.content
                if out.is_error and not output.lower().startswith("error"):
                    output = f"Error: {output}"
                items.append(
                    {
                        "type": "function_call_output",
                        "call_id": out.call_id,
                        "output": output,
                    }
                )
    return items


def _openai_stop_reason(
    reply: dict[str, Any], *, has_tool_calls: bool, has_refusal: bool
) -> tuple[StopReason, str]:
    status = reply["status"]
    if status == "incomplete":
        details = reply.get("incomplete_details")
        reason = details.get("reason") if isinstance(details, dict) else None
        raw = reason if isinstance(reason, str) and reason else "incomplete"
        if raw == "max_output_tokens":
            return "max_tokens", raw
        if raw == "content_filter":
            return "refusal", raw
        return "other", raw
    if has_refusal and not has_tool_calls:
        return "refusal", "refusal"
    if has_tool_calls:
        return "tool_use", status
    return "end_turn", status


def _stateless_openai_payload(output: Sequence[dict[str, Any]]) -> tuple[dict[str, Any], ...]:
    """Sanitizes OpenAI response output items for stateless replay under `store=False`:
    drops unencrypted reasoning items and strips unpersisted server item IDs."""
    replayed: list[dict[str, Any]] = []
    for item in output:
        if item.get("type") == "reasoning":
            encrypted = item.get("encrypted_content")
            if not isinstance(encrypted, str) or not encrypted:
                continue
        replayed.append({key: value for key, value in item.items() if key != "id"})
    return tuple(replayed)


class OpenAIRunner:
    """`ModelRunner` adapter over OpenAI's Responses API via `OpenAiApiClient`."""

    provider: Provider = "openai"

    def __init__(self, client: OpenAiApiClient, *, model: str) -> None:
        self._client = client
        self._model = model

    @property
    def model(self) -> str:
        return self._model

    def run(self, request: TurnRequest, *, budget: Budget) -> ModelTurn:
        body: dict[str, Any] = {
            "model": self._model,
            "instructions": request.instructions,
            "input": _openai_input(request.messages),
            "max_output_tokens": request.max_output_tokens,
            "store": False,
            "include": ["reasoning.encrypted_content"],
            # Standard tier matches MODELS prices and avoids silent priority-tier uplifts.
            "service_tier": "default",
        }
        if request.tools:
            body["tools"] = [
                {
                    "type": "function",
                    "name": tool.name,
                    "description": tool.description,
                    "parameters": tool.input_schema,
                    # MCP tool schemas carry optional properties and numeric bounds.
                    "strict": False,
                }
                for tool in request.tools
            ]
            body["tool_choice"] = "auto"
        _check_budget(body, request.max_output_tokens, budget)
        started = time.monotonic_ns()
        reply = self._client.send(body)
        latency_ms = max(0, round((time.monotonic_ns() - started) / 1_000_000))
        usage = Usage(
            input_tokens=reply["usage"]["input_tokens"],
            output_tokens=reply["usage"]["output_tokens"],
        )
        budget.record(usage.input_tokens, usage.output_tokens)
        completed = reply["status"] == "completed"
        texts: list[str] = []
        tool_calls: list[ToolCall] = []
        has_refusal = False
        for item in reply["output"]:
            item_type = item.get("type")
            if item_type == "message":
                content = item.get("content")
                if isinstance(content, list):
                    for part in content:
                        if not isinstance(part, dict):
                            continue
                        if part.get("type") == "output_text" and isinstance(part.get("text"), str):
                            texts.append(part["text"])
                        elif part.get("type") == "refusal":
                            has_refusal = True
            elif item_type == "function_call" and completed:
                arguments = openai_api.parse_tool_arguments(item)
                tool_calls.append(
                    ToolCall(
                        id=item["call_id"],
                        name=item["name"],
                        arguments=arguments,
                    )
                )
        text = "\n\n".join(texts)
        calls_tuple = tuple(tool_calls)
        stop_reason, raw_stop = _openai_stop_reason(
            reply, has_tool_calls=bool(calls_tuple), has_refusal=has_refusal
        )
        payload = _stateless_openai_payload(reply["output"])
        return ModelTurn(
            text=text,
            tool_calls=calls_tuple,
            stop_reason=stop_reason,
            raw_stop_reason=raw_stop,
            usage=usage,
            latency_ms=latency_ms,
            model_echo=reply["model"],
            assistant_message=AssistantMessage(
                text=text,
                tool_calls=calls_tuple,
                provider_payload=payload,
            ),
        )


def connect_runner(model: str) -> ModelRunner:
    """Signs in interactively for `model`'s provider and returns a live `ModelRunner`."""
    spec = MODELS.get(model)
    if spec is None:
        known = ", ".join(MODELS)
        raise ModelUnavailable(f"Unknown model {model!r}. Supported models: {known}.")
    if os.environ.get("CI"):
        raise ModelUnavailable("Live model calls never run in CI.")
    if spec.provider == "anthropic":
        return AnthropicRunner(claude_api.connect(), model=spec.model)
    if spec.provider == "openai":
        return OpenAIRunner(openai_api.connect(), model=spec.model)
    raise ModelUnavailable(f"Provider {spec.provider!r} is not supported.")
