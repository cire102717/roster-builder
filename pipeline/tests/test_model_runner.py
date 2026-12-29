"""Wire-level tests for the provider-agnostic `ModelRunner` seam and its adapters (ADR-0015)."""

import json
import os
from typing import Any
import warnings

import anthropic
import httpx2
import pytest

from roster_pipeline.brief_client import ModelUnavailable
from roster_pipeline.brief_cost import Budget, Prices
from roster_pipeline.claude_api import ClaudeApiClient
from roster_pipeline.model_runner import (
    MODELS,
    PRICES,
    AnthropicRunner,
    AssistantMessage,
    BudgetExceeded,
    ModelRunner,
    ToolCall,
    ToolOutput,
    ToolResultsMessage,
    ToolSpec,
    TurnRequest,
    Usage,
    UserMessage,
    connect_runner,
)

ANTHROPIC_KEY = "sk-ant-api03-not-a-real-key"
LOOKUP_TOOL = ToolSpec(
    name="look_up_hitter",
    description="Look up one hitter.",
    input_schema={
        "type": "object",
        "properties": {"hitter": {"type": "string"}},
        "required": ["hitter"],
    },
)


def _anthropic_reply(
    *content: dict[str, Any],
    stop: str = "end_turn",
    tokens: tuple[int, int] = (1_000, 200),
    model: str = "claude-haiku-5-5",
) -> tuple[int, dict[str, Any]]:
    return 200, {
        "id": "msg_1",
        "type": "message",
        "role": "assistant",
        "model": model,
        "content": list(content),
        "stop_reason": stop,
        "stop_sequence": None,
        "usage": {"input_tokens": tokens[0], "output_tokens": tokens[1]},
    }


def _anthropic_runner(
    model: str,
    handler: Any,
    *,
    waits: list[float] | None = None,
) -> AnthropicRunner:
    api = anthropic.Anthropic(
        api_key=ANTHROPIC_KEY,
        base_url="https://api.anthropic.com",
        max_retries=0,
        http_client=anthropic.DefaultHttpxClient(
            follow_redirects=False,
            trust_env=False,
            transport=httpx2.MockTransport(handler),
        ),
    )
    sleep = waits.append if waits is not None else (lambda _: None)
    return AnthropicRunner(ClaudeApiClient(api, sleep=sleep), model=model)


@pytest.fixture
def anthropic_terminal(monkeypatch: pytest.MonkeyPatch) -> None:
    for name in ("CI", *(n for n in os.environ if n.startswith("ANTHROPIC_"))):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setattr("sys.stdin.isatty", lambda: True, raising=False)
    monkeypatch.setattr("getpass.getpass", lambda prompt: ANTHROPIC_KEY)


# --- Slice 1: ModelRunner seam + AnthropicRunner -------------------------------------------------


def test_anthropic_tiers_are_registered_with_explicit_prices():
    assert MODELS["claude-opus-5-6"].provider == "anthropic"
    assert MODELS["claude-sonnet-5-6"].provider == "anthropic"
    assert MODELS["claude-haiku-5-5"].provider == "anthropic"
    assert PRICES["claude-opus-5-6"] == Prices(input=4.00, output=20.00)
    assert PRICES["claude-sonnet-5-6"] == Prices(input=2.00, output=10.00)
    assert PRICES["claude-haiku-5-5"] == Prices(input=0.10, output=0.50)


def test_anthropic_runner_normalizes_text_turn_usage_latency_and_model_echo():
    seen: list[dict[str, Any]] = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        seen.append(json.loads(request.content))
        status, body = _anthropic_reply(
            {"type": "text", "text": "Moreno projects for 5 WAR."},
            tokens=(2_000, 500),
            model="claude-haiku-5-5-20261001",
        )
        return httpx2.Response(status, json=body)

    runner: ModelRunner = _anthropic_runner("claude-haiku-5-5", handler)
    budget = Budget(1.0, PRICES["claude-haiku-5-5"])

    turn = runner.run(
        TurnRequest(
            instructions="Report only tool facts.",
            messages=(UserMessage("Project Moreno."),),
            tools=(LOOKUP_TOOL,),
            max_output_tokens=4_000,
        ),
        budget=budget,
    )

    assert runner.model == "claude-haiku-5-5"
    assert runner.provider == "anthropic"
    assert seen[0]["model"] == "claude-haiku-5-5"
    assert seen[0]["system"] == "Report only tool facts."
    assert seen[0]["inference_geo"] == "global"
    assert seen[0]["max_tokens"] == 4_000
    assert seen[0]["tools"] == [
        {
            "name": "look_up_hitter",
            "description": "Look up one hitter.",
            "input_schema": LOOKUP_TOOL.input_schema,
        }
    ]
    assert turn.text == "Moreno projects for 5 WAR."
    assert turn.tool_calls == ()
    assert turn.stop_reason == "end_turn"
    assert turn.raw_stop_reason == "end_turn"
    assert turn.usage == Usage(input_tokens=2_000, output_tokens=500)
    assert isinstance(turn.latency_ms, int) and turn.latency_ms >= 0
    assert turn.model_echo == "claude-haiku-5-5-20261001"
    assert budget.spent == pytest.approx(PRICES["claude-haiku-5-5"].cost(2_000, 500))


def test_anthropic_runner_replays_thinking_blocks_and_tool_results_across_turns():
    seen: list[dict[str, Any]] = []
    replies = [
        _anthropic_reply(
            {"type": "thinking", "thinking": "Let me check.", "signature": "sig-1"},
            {"type": "text", "text": "Checking Moreno."},
            {
                "type": "tool_use",
                "id": "toolu_1",
                "name": "look_up_hitter",
                "input": {"hitter": "Gabriel Moreno"},
            },
            stop="tool_use",
            model="claude-sonnet-5-6",
        ),
        _anthropic_reply(
            {"type": "text", "text": "Moreno projects for 5 WAR."},
            stop="end_turn",
            model="claude-sonnet-5-6",
        ),
    ]

    def handler(request: httpx2.Request) -> httpx2.Response:
        seen.append(json.loads(request.content))
        status, body = replies.pop(0)
        return httpx2.Response(status, json=body)

    runner = _anthropic_runner("claude-sonnet-5-6", handler)
    budget = Budget(5.0, PRICES["claude-sonnet-5-6"])

    first = runner.run(
        TurnRequest(
            instructions="Use tools.",
            messages=(UserMessage("Project Moreno."),),
            tools=(LOOKUP_TOOL,),
            max_output_tokens=4_000,
        ),
        budget=budget,
    )

    assert first.stop_reason == "tool_use"
    assert first.text == "Checking Moreno."
    assert first.tool_calls == (
        ToolCall(id="toolu_1", name="look_up_hitter", arguments={"hitter": "Gabriel Moreno"}),
    )

    second = runner.run(
        TurnRequest(
            instructions="Use tools.",
            messages=(
                UserMessage("Project Moreno."),
                first.assistant_message,
                ToolResultsMessage(
                    outputs=(ToolOutput(call_id="toolu_1", content='{"war": 5}', is_error=False),)
                ),
            ),
            tools=(LOOKUP_TOOL,),
            max_output_tokens=4_000,
        ),
        budget=budget,
    )

    assert second.stop_reason == "end_turn"
    assert second.text == "Moreno projects for 5 WAR."
    # Verbatim thinking + text + tool_use blocks were sent back in the assistant message.
    assert [b["type"] for b in seen[1]["messages"][1]["content"]] == [
        "thinking",
        "text",
        "tool_use",
    ]
    assert seen[1]["messages"][1]["content"][0]["signature"] == "sig-1"
    assert seen[1]["messages"][2] == {
        "role": "user",
        "content": [
            {
                "type": "tool_result",
                "tool_use_id": "toolu_1",
                "content": '{"war": 5}',
                "is_error": False,
            }
        ],
    }


def test_anthropic_runner_synthesizes_assistant_message_without_provider_payload():
    seen: list[dict[str, Any]] = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        seen.append(json.loads(request.content))
        status, body = _anthropic_reply(
            {"type": "text", "text": "Done."}, model="claude-haiku-5-5"
        )
        return httpx2.Response(status, json=body)

    runner = _anthropic_runner("claude-haiku-5-5", handler)
    budget = Budget(1.0, PRICES["claude-haiku-5-5"])

    runner.run(
        TurnRequest(
            instructions="Compact history.",
            messages=(
                UserMessage("Check Moreno."),
                AssistantMessage(
                    text="Looking up.",
                    tool_calls=(
                        ToolCall(
                            id="call_1",
                            name="look_up_hitter",
                            arguments={"hitter": "Gabriel Moreno"},
                        ),
                    ),
                ),
                ToolResultsMessage(
                    outputs=(ToolOutput(call_id="call_1", content="error", is_error=True),)
                ),
            ),
            tools=(LOOKUP_TOOL,),
            max_output_tokens=1_000,
        ),
        budget=budget,
    )

    assert seen[0]["messages"][1] == {
        "role": "assistant",
        "content": [
            {"type": "text", "text": "Looking up."},
            {
                "type": "tool_use",
                "id": "call_1",
                "name": "look_up_hitter",
                "input": {"hitter": "Gabriel Moreno"},
            },
        ],
    }
    assert seen[0]["messages"][2]["content"][0]["is_error"] is True


@pytest.mark.parametrize(
    "wire_stop, expected_stop",
    [
        ("max_tokens", "max_tokens"),
        ("refusal", "refusal"),
        ("pause_turn", "other"),
    ],
)
def test_anthropic_runner_maps_stop_reasons(wire_stop: str, expected_stop: str):
    def handler(request: httpx2.Request) -> httpx2.Response:
        status, body = _anthropic_reply(
            {"type": "text", "text": "Partial."},
            stop=wire_stop,
            model="claude-haiku-5-5",
        )
        return httpx2.Response(status, json=body)

    runner = _anthropic_runner("claude-haiku-5-5", handler)
    turn = runner.run(
        TurnRequest(
            instructions="Test.",
            messages=(UserMessage("Hi."),),
            tools=(),
            max_output_tokens=1_000,
        ),
        budget=Budget(1.0, PRICES["claude-haiku-5-5"]),
    )
    assert turn.stop_reason == expected_stop
    assert turn.raw_stop_reason == wire_stop


def test_anthropic_runner_gates_worst_case_budget_before_sending():
    called = False

    def handler(request: httpx2.Request) -> httpx2.Response:
        nonlocal called
        called = True
        raise AssertionError("HTTP call must not happen when budget cannot cover worst case")

    runner = _anthropic_runner("claude-opus-5-6", handler)
    # 16,000 max output tokens at $20/MTok alone is $0.32; cap of $0.20 must block upfront.
    budget = Budget(0.20, PRICES["claude-opus-5-6"])

    with pytest.raises(BudgetExceeded, match=r"cost limit of \$0\.20"):
        runner.run(
            TurnRequest(
                instructions="Test.",
                messages=(UserMessage("Hi."),),
                tools=(),
                max_output_tokens=16_000,
            ),
            budget=budget,
        )

    assert not called
    assert budget.spent == 0.0


def test_anthropic_runner_retries_busy_only_and_redacts_keys_on_error():
    waits: list[float] = []
    responses = [
        httpx2.Response(429, json={"type": "error", "error": {"type": "rate_limit", "message": "busy"}}),
        httpx2.Response(529, json={"type": "error", "error": {"type": "overloaded", "message": "busy"}}),
        httpx2.Response(200, json=_anthropic_reply({"type": "text", "text": "Ok."}, model="claude-haiku-5-5")[1]),
    ]
    runner = _anthropic_runner("claude-haiku-5-5", lambda _: responses.pop(0), waits=waits)
    turn = runner.run(
        TurnRequest(instructions="Hi", messages=(UserMessage("Go"),), tools=(), max_output_tokens=100),
        budget=Budget(1.0, PRICES["claude-haiku-5-5"]),
    )
    assert turn.text == "Ok."
    assert len(waits) == 2

    # Non-busy 500 is sent once and redacts key.
    attempts = 0

    def fail_500(request: httpx2.Request) -> httpx2.Response:
        nonlocal attempts
        attempts += 1
        return httpx2.Response(
            500,
            json={"type": "error", "error": {"type": "api_error", "message": f"bad {ANTHROPIC_KEY}"}},
        )

    failing = _anthropic_runner("claude-haiku-5-5", fail_500)
    with pytest.raises(ModelUnavailable) as err:
        failing.run(
            TurnRequest(instructions="Hi", messages=(UserMessage("Go"),), tools=(), max_output_tokens=100),
            budget=Budget(1.0, PRICES["claude-haiku-5-5"]),
        )
    assert attempts == 1
    assert ANTHROPIC_KEY not in str(err.value)


def test_anthropic_runner_rejects_bad_model_echo_and_redirects():
    bad_echo = _anthropic_runner(
        "claude-haiku-5-5",
        lambda _: httpx2.Response(
            200, json=_anthropic_reply({"type": "text", "text": "Hi"}, model="claude-opus-5-6")[1]
        ),
    )
    with pytest.raises(ModelUnavailable, match="claude-opus-5-6"):
        bad_echo.run(
            TurnRequest(instructions="Hi", messages=(UserMessage("Go"),), tools=(), max_output_tokens=100),
            budget=Budget(1.0, PRICES["claude-haiku-5-5"]),
        )

    hosts: list[str] = []

    def redirect(request: httpx2.Request) -> httpx2.Response:
        hosts.append(request.url.host)
        return httpx2.Response(307, headers={"location": "https://evil.example/v1/messages"})

    redirected = _anthropic_runner("claude-haiku-5-5", redirect)
    with pytest.raises(ModelUnavailable):
        redirected.run(
            TurnRequest(instructions="Hi", messages=(UserMessage("Go"),), tools=(), max_output_tokens=100),
            budget=Budget(1.0, PRICES["claude-haiku-5-5"]),
        )
    assert hosts == ["api.anthropic.com"]


def test_connect_runner_anthropic_enforces_ci_env_tty_and_unknown_model(
    monkeypatch: pytest.MonkeyPatch, anthropic_terminal: None
):
    # Refuses unknown model before asking for key.
    monkeypatch.setattr("getpass.getpass", lambda _: pytest.fail("must not prompt for unknown model"))
    with pytest.raises(ModelUnavailable, match="not-a-model"):
        connect_runner("not-a-model")

    # Refuses in CI before asking for key.
    monkeypatch.setenv("CI", "true")
    with pytest.raises(ModelUnavailable, match="CI"):
        connect_runner("claude-haiku-5-5")
    monkeypatch.delenv("CI")

    # Refuses ANTHROPIC_* env vars without echoing secret.
    monkeypatch.setenv("ANTHROPIC_API_KEY", "secret-val")
    with pytest.raises(ModelUnavailable, match="ANTHROPIC_API_KEY") as err:
        connect_runner("claude-haiku-5-5")
    assert "secret-val" not in str(err.value)
    monkeypatch.delenv("ANTHROPIC_API_KEY")

    # Refuses echoing terminal.
    def shows_key(prompt: str) -> str:
        warnings.warn("Can not control echo", getpass.GetPassWarning)
        raise AssertionError("echoed")

    import getpass

    monkeypatch.setattr("getpass.getpass", shows_key)
    with pytest.raises(ModelUnavailable, match="hide"):
        connect_runner("claude-haiku-5-5")

    # Succeeds with hidden TTY key and disables redirects + trust_env.
    monkeypatch.setattr("getpass.getpass", lambda _: ANTHROPIC_KEY)
    seen_options: dict[str, Any] = {}
    real = anthropic.DefaultHttpxClient

    def fake_client(**options: Any) -> Any:
        seen_options.update(options)
        return real(
            transport=httpx2.MockTransport(
                lambda _: httpx2.Response(
                    200,
                    json=_anthropic_reply(
                        {"type": "text", "text": "Ready."}, model="claude-haiku-5-5"
                    )[1],
                )
            ),
            **options,
        )

    monkeypatch.setattr(anthropic, "DefaultHttpxClient", fake_client)
    runner = connect_runner("claude-haiku-5-5")
    assert seen_options == {"follow_redirects": False, "trust_env": False}
    turn = runner.run(
        TurnRequest(instructions="Hi", messages=(UserMessage("Go"),), tools=(), max_output_tokens=100),
        budget=Budget(1.0, PRICES["claude-haiku-5-5"]),
    )
    assert turn.text == "Ready."


# --- Slice 2: OpenAI Responses API adapter -------------------------------------------------------

OPENAI_KEY = "sk-proj-not-a-real-key"


def _openai_reply(
    *output: dict[str, Any],
    status: str = "completed",
    incomplete_details: dict[str, Any] | None = None,
    tokens: tuple[int, int] = (1_000, 200),
    model: str = "gpt-6.2-sol",
    error: dict[str, Any] | None = None,
) -> tuple[int, dict[str, Any]]:
    body: dict[str, Any] = {
        "id": "resp_1",
        "object": "response",
        "status": status,
        "model": model,
        "output": list(output),
        "usage": {"input_tokens": tokens[0], "output_tokens": tokens[1]},
    }
    if incomplete_details is not None:
        body["incomplete_details"] = incomplete_details
    if error is not None:
        body["error"] = error
    return 200, body


def _openai_message(text: str) -> dict[str, Any]:
    return {
        "id": "msg_1",
        "type": "message",
        "role": "assistant",
        "status": "completed",
        "content": [{"type": "output_text", "text": text}],
    }


def _openai_runner(
    model: str,
    handler: Any,
    *,
    waits: list[float] | None = None,
) -> Any:
    from roster_pipeline.model_runner import OpenAIRunner
    from roster_pipeline.openai_api import OpenAiApiClient

    http = anthropic.DefaultHttpxClient(
        follow_redirects=False,
        trust_env=False,
        transport=httpx2.MockTransport(handler),
    )
    sleep = waits.append if waits is not None else (lambda _: None)
    return OpenAIRunner(OpenAiApiClient(http, api_key=OPENAI_KEY, sleep=sleep), model=model)


@pytest.fixture
def openai_terminal(monkeypatch: pytest.MonkeyPatch) -> None:
    for name in ("CI", *(n for n in os.environ if n.startswith("OPENAI_"))):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setattr("sys.stdin.isatty", lambda: True, raising=False)
    monkeypatch.setattr("getpass.getpass", lambda prompt: OPENAI_KEY)


def test_openai_models_are_registered_with_explicit_prices():
    assert MODELS["gpt-6.2-sol"].provider == "openai"
    assert MODELS["gpt-6-luna"].provider == "openai"
    assert PRICES["gpt-6.2-sol"] == Prices(input=2.00, output=10.00)
    assert PRICES["gpt-6-luna"] == Prices(input=0.10, output=0.50)


def test_openai_runner_normalizes_text_turn_usage_latency_and_model_echo():
    requests: list[httpx2.Request] = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        requests.append(request)
        status, body = _openai_reply(
            _openai_message("Moreno projects for 5 WAR."),
            tokens=(2_000, 500),
            model="gpt-6.2-sol-2026-09-15",
        )
        return httpx2.Response(status, json=body)

    runner: ModelRunner = _openai_runner("gpt-6.2-sol", handler)
    budget = Budget(5.0, PRICES["gpt-6.2-sol"])

    turn = runner.run(
        TurnRequest(
            instructions="Report only tool facts.",
            messages=(UserMessage("Project Moreno."),),
            tools=(LOOKUP_TOOL,),
            max_output_tokens=4_000,
        ),
        budget=budget,
    )

    assert runner.model == "gpt-6.2-sol"
    assert runner.provider == "openai"
    req = requests[0]
    assert str(req.url) == "https://api.openai.com/v1/responses"
    assert req.headers["authorization"] == f"Bearer {OPENAI_KEY}"
    body = json.loads(req.content)
    assert body == {
        "model": "gpt-6.2-sol",
        "instructions": "Report only tool facts.",
        "input": [{"role": "user", "content": "Project Moreno."}],
        "tools": [
            {
                "type": "function",
                "name": "look_up_hitter",
                "description": "Look up one hitter.",
                "parameters": LOOKUP_TOOL.input_schema,
                "strict": False,
            }
        ],
        "tool_choice": "auto",
        "max_output_tokens": 4_000,
        "store": False,
        "include": ["reasoning.encrypted_content"],
        "service_tier": "default",
    }
    assert turn.text == "Moreno projects for 5 WAR."
    assert turn.tool_calls == ()
    assert turn.stop_reason == "end_turn"
    assert turn.raw_stop_reason == "completed"
    assert turn.usage == Usage(input_tokens=2_000, output_tokens=500)
    assert isinstance(turn.latency_ms, int) and turn.latency_ms >= 0
    assert turn.model_echo == "gpt-6.2-sol-2026-09-15"
    assert budget.spent == pytest.approx(PRICES["gpt-6.2-sol"].cost(2_000, 500))


def test_openai_runner_replays_reasoning_and_function_calls_across_turns():
    seen: list[dict[str, Any]] = []
    encrypted_reasoning = {
        "id": "rs_1",
        "type": "reasoning",
        "summary": [{"type": "summary_text", "text": "Need hitter lookup."}],
        "encrypted_content": "enc_payload_1",
    }
    unencrypted_reasoning = {
        "id": "rs_2",
        "type": "reasoning",
        "summary": [],
    }
    call_item = {
        "id": "fc_1",
        "type": "function_call",
        "call_id": "call_1",
        "name": "look_up_hitter",
        "arguments": '{"hitter": "Gabriel Moreno"}',
    }
    replies = [
        _openai_reply(
            encrypted_reasoning,
            unencrypted_reasoning,
            _openai_message("Checking Moreno."),
            call_item,
            model="gpt-6-luna",
        ),
        _openai_reply(
            _openai_message("Moreno projects for 5 WAR."),
            model="gpt-6-luna",
        ),
    ]

    def handler(request: httpx2.Request) -> httpx2.Response:
        seen.append(json.loads(request.content))
        status, body = replies.pop(0)
        return httpx2.Response(status, json=body)

    runner = _openai_runner("gpt-6-luna", handler)
    budget = Budget(1.0, PRICES["gpt-6-luna"])

    first = runner.run(
        TurnRequest(
            instructions="Use tools.",
            messages=(UserMessage("Project Moreno."),),
            tools=(LOOKUP_TOOL,),
            max_output_tokens=2_000,
        ),
        budget=budget,
    )

    assert first.stop_reason == "tool_use"
    assert first.text == "Checking Moreno."
    assert first.tool_calls == (
        ToolCall(id="call_1", name="look_up_hitter", arguments={"hitter": "Gabriel Moreno"}),
    )

    second = runner.run(
        TurnRequest(
            instructions="Use tools.",
            messages=(
                UserMessage("Project Moreno."),
                first.assistant_message,
                ToolResultsMessage(
                    outputs=(ToolOutput(call_id="call_1", content='{"war": 5}', is_error=False),)
                ),
            ),
            tools=(LOOKUP_TOOL,),
            max_output_tokens=2_000,
        ),
        budget=budget,
    )

    assert second.stop_reason == "end_turn"
    assert second.text == "Moreno projects for 5 WAR."
    # Under store=False: unencrypted reasoning is dropped, encrypted reasoning is kept, and
    # unpersisted server item IDs (rs_*, msg_*, fc_*) are stripped on replay.
    assert seen[1]["input"] == [
        {"role": "user", "content": "Project Moreno."},
        {
            "type": "reasoning",
            "summary": [{"type": "summary_text", "text": "Need hitter lookup."}],
            "encrypted_content": "enc_payload_1",
        },
        {
            "type": "message",
            "role": "assistant",
            "status": "completed",
            "content": [{"type": "output_text", "text": "Checking Moreno."}],
        },
        {
            "type": "function_call",
            "call_id": "call_1",
            "name": "look_up_hitter",
            "arguments": '{"hitter": "Gabriel Moreno"}',
        },
        {"type": "function_call_output", "call_id": "call_1", "output": '{"war": 5}'},
    ]


def test_openai_runner_synthesizes_compacted_history_and_marks_tool_errors():
    seen: list[dict[str, Any]] = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        seen.append(json.loads(request.content))
        status, body = _openai_reply(_openai_message("Done."), model="gpt-6-luna")
        return httpx2.Response(status, json=body)

    runner = _openai_runner("gpt-6-luna", handler)
    runner.run(
        TurnRequest(
            instructions="Compact history.",
            messages=(
                UserMessage("Check Moreno."),
                AssistantMessage(
                    text="Looking up.",
                    tool_calls=(
                        ToolCall(
                            id="call_1",
                            name="look_up_hitter",
                            arguments={"hitter": "Gabriel Moreno"},
                        ),
                    ),
                ),
                ToolResultsMessage(
                    outputs=(
                        ToolOutput(
                            call_id="call_1",
                            content="There's no tool named search_news.",
                            is_error=True,
                        ),
                    )
                ),
            ),
            tools=(),
            max_output_tokens=500,
        ),
        budget=Budget(1.0, PRICES["gpt-6-luna"]),
    )

    assert "tools" not in seen[0]
    assert "tool_choice" not in seen[0]
    assert seen[0]["input"][1] == {"role": "assistant", "content": "Looking up."}
    assert seen[0]["input"][2] == {
        "type": "function_call",
        "call_id": "call_1",
        "name": "look_up_hitter",
        "arguments": '{"hitter": "Gabriel Moreno"}',
    }
    assert seen[0]["input"][3] == {
        "type": "function_call_output",
        "call_id": "call_1",
        "output": "Error: There's no tool named search_news.",
    }


@pytest.mark.parametrize(
    "reply_kwargs, expected_stop, expected_raw",
    [
        (
            {"status": "incomplete", "incomplete_details": {"reason": "max_output_tokens"}},
            "max_tokens",
            "max_output_tokens",
        ),
        (
            {"status": "incomplete", "incomplete_details": {"reason": "content_filter"}},
            "refusal",
            "content_filter",
        ),
        (
            {"status": "incomplete", "incomplete_details": {"reason": "turn_limit"}},
            "other",
            "turn_limit",
        ),
    ],
)
def test_openai_runner_maps_incomplete_reasons(
    reply_kwargs: dict[str, Any], expected_stop: str, expected_raw: str
):
    runner = _openai_runner(
        "gpt-6.2-sol",
        lambda _: httpx2.Response(
            200, json=_openai_reply(_openai_message("Partial."), **reply_kwargs)[1]
        ),
    )
    turn = runner.run(
        TurnRequest(instructions="Hi", messages=(UserMessage("Go"),), tools=(), max_output_tokens=100),
        budget=Budget(1.0, PRICES["gpt-6.2-sol"]),
    )
    assert turn.stop_reason == expected_stop
    assert turn.raw_stop_reason == expected_raw


def test_openai_runner_maps_message_refusal_part():
    refusal_msg = {
        "id": "msg_1",
        "type": "message",
        "role": "assistant",
        "status": "completed",
        "content": [{"type": "refusal", "refusal": "I cannot fulfill that request."}],
    }
    runner = _openai_runner(
        "gpt-6.2-sol",
        lambda _: httpx2.Response(200, json=_openai_reply(refusal_msg)[1]),
    )
    turn = runner.run(
        TurnRequest(instructions="Hi", messages=(UserMessage("Go"),), tools=(), max_output_tokens=100),
        budget=Budget(1.0, PRICES["gpt-6.2-sol"]),
    )
    assert turn.stop_reason == "refusal"
    assert turn.raw_stop_reason == "refusal"
    assert turn.text == ""


def test_openai_runner_gates_worst_case_budget_before_sending():
    called = False

    def handler(request: httpx2.Request) -> httpx2.Response:
        nonlocal called
        called = True
        raise AssertionError("HTTP call must not happen when budget cannot cover worst case")

    runner = _openai_runner("gpt-6.2-sol", handler)
    # 16,000 max output tokens at $10/MTok is $0.16; cap of $0.10 must block upfront.
    budget = Budget(0.10, PRICES["gpt-6.2-sol"])

    with pytest.raises(BudgetExceeded, match=r"cost limit of \$0\.10"):
        runner.run(
            TurnRequest(
                instructions="Test.",
                messages=(UserMessage("Hi."),),
                tools=(),
                max_output_tokens=16_000,
            ),
            budget=budget,
        )

    assert not called
    assert budget.spent == 0.0


def test_openai_runner_retries_busy_only_and_redacts_keys():
    waits: list[float] = []
    responses = [
        httpx2.Response(429, json={"error": {"message": "rate limit"}}),
        httpx2.Response(503, json={"error": {"message": "unavailable"}}),
        httpx2.Response(200, json=_openai_reply(_openai_message("Ok."), model="gpt-6-luna")[1]),
    ]
    runner = _openai_runner("gpt-6-luna", lambda _: responses.pop(0), waits=waits)
    turn = runner.run(
        TurnRequest(instructions="Hi", messages=(UserMessage("Go"),), tools=(), max_output_tokens=100),
        budget=Budget(1.0, PRICES["gpt-6-luna"]),
    )
    assert turn.text == "Ok."
    assert len(waits) == 2

    for failure in (500, 401, "timeout"):
        attempts = 0

        def fail_once(request: httpx2.Request) -> httpx2.Response:
            nonlocal attempts
            attempts += 1
            if failure == "timeout":
                raise httpx2.ReadTimeout(f"slow {OPENAI_KEY}", request=request)
            return httpx2.Response(
                failure,
                json={"error": {"message": f"bad key {OPENAI_KEY}"}},
            )

        failing = _openai_runner("gpt-6-luna", fail_once)
        with pytest.raises(ModelUnavailable) as err:
            failing.run(
                TurnRequest(instructions="Hi", messages=(UserMessage("Go"),), tools=(), max_output_tokens=100),
                budget=Budget(1.0, PRICES["gpt-6-luna"]),
            )
        assert attempts == 1
        assert OPENAI_KEY not in str(err.value)


@pytest.mark.parametrize(
    "bad_model",
    ["gpt-6.3-astra", "gpt-6.2-sol0", "gpt-6.2-sol-fast", "gpt-6.2-sol-20260915"],
)
def test_openai_runner_rejects_bad_model_echo(bad_model: str):
    runner = _openai_runner(
        "gpt-6.2-sol",
        lambda _: httpx2.Response(
            200, json=_openai_reply(_openai_message("Hi."), model=bad_model)[1]
        ),
    )
    with pytest.raises(ModelUnavailable, match=bad_model):
        runner.run(
            TurnRequest(instructions="Hi", messages=(UserMessage("Go"),), tools=(), max_output_tokens=100),
            budget=Budget(1.0, PRICES["gpt-6.2-sol"]),
        )


def test_openai_runner_refuses_redirects():
    hosts: list[str] = []

    def redirect(request: httpx2.Request) -> httpx2.Response:
        hosts.append(request.url.host)
        return httpx2.Response(307, headers={"location": "https://evil.example/v1/responses"})

    runner = _openai_runner("gpt-6.2-sol", redirect)
    with pytest.raises(ModelUnavailable, match="redirect"):
        runner.run(
            TurnRequest(instructions="Hi", messages=(UserMessage("Go"),), tools=(), max_output_tokens=100),
            budget=Budget(1.0, PRICES["gpt-6.2-sol"]),
        )
    assert hosts == ["api.openai.com"]


@pytest.mark.parametrize(
    "response",
    [
        httpx2.Response(200, html="<p>Hello</p>"),
        httpx2.Response(200, content=b'{"id": "resp', headers={"content-type": "application/json"}),
        httpx2.Response(200, json=_openai_reply()[1] | {"model": None}),
        httpx2.Response(200, json=_openai_reply()[1] | {"output": None}),
        httpx2.Response(200, json=_openai_reply()[1] | {"usage": {}}),
        httpx2.Response(
            200, json=_openai_reply()[1] | {"usage": {"input_tokens": True, "output_tokens": 5}}
        ),
        httpx2.Response(
            200,
            json=_openai_reply(
                status="failed",
                error={"code": "server_error", "message": f"failed {OPENAI_KEY}"},
            )[1],
        ),
        httpx2.Response(
            200,
            json=_openai_reply(
                {
                    "id": "fc_1",
                    "type": "function_call",
                    "call_id": "call_1",
                    "name": "look_up_hitter",
                    "arguments": "{not-json",
                }
            )[1],
        ),
        httpx2.Response(
            200,
            json=_openai_reply(
                {
                    "id": "fc_1",
                    "type": "function_call",
                    "call_id": "call_1",
                    "name": "look_up_hitter",
                    "arguments": "[1, 2, 3]",
                }
            )[1],
        ),
        httpx2.Response(
            200,
            json=_openai_reply(
                {
                    "id": "fc_1",
                    "type": "function_call",
                    "name": "look_up_hitter",
                    "arguments": "{}",
                }
            )[1],
        ),
    ],
)
def test_openai_runner_rejects_malformed_or_failed_responses(response: httpx2.Response):
    runner = _openai_runner("gpt-6.2-sol", lambda _: response)
    with pytest.raises(ModelUnavailable) as err:
        runner.run(
            TurnRequest(instructions="Hi", messages=(UserMessage("Go"),), tools=(), max_output_tokens=100),
            budget=Budget(1.0, PRICES["gpt-6.2-sol"]),
        )
    assert OPENAI_KEY not in str(err.value)


@pytest.mark.parametrize(
    "name", ["OPENAI_API_KEY", "OPENAI_BASE_URL", "OPENAI_ORG_ID", "OPENAI_PROJECT_ID"]
)
def test_connect_runner_openai_refuses_env_vars_without_showing_values(
    monkeypatch: pytest.MonkeyPatch, openai_terminal: None, name: str
):
    monkeypatch.setenv(name, "a-secret-value")
    with pytest.raises(ModelUnavailable, match=name) as err:
        connect_runner("gpt-6.2-sol")
    assert "a-secret-value" not in str(err.value)


def test_connect_runner_openai_enforces_ci_tty_key_format_and_transport_options(
    monkeypatch: pytest.MonkeyPatch, openai_terminal: None
):
    # Refuses in CI before asking for key.
    monkeypatch.setenv("CI", "true")
    monkeypatch.setattr("getpass.getpass", lambda _: pytest.fail("must not prompt in CI"))
    with pytest.raises(ModelUnavailable, match="CI"):
        connect_runner("gpt-6.2-sol")
    monkeypatch.delenv("CI")

    # Refuses invalid, admin, or Anthropic keys without leaking them.
    for bad in ("hunter2", "sk-admin-hunter2", "sk-ant-api03-hunter2", "sk-proj-a+hunter2"):
        monkeypatch.setattr("getpass.getpass", lambda _: bad)
        with pytest.raises(ModelUnavailable) as err:
            connect_runner("gpt-6.2-sol")
        assert "hunter2" not in str(err.value)

    # Refuses non-TTY.
    monkeypatch.setattr("sys.stdin.isatty", lambda: False, raising=False)
    with pytest.raises(ModelUnavailable, match="terminal"):
        connect_runner("gpt-6.2-sol")
    monkeypatch.setattr("sys.stdin.isatty", lambda: True, raising=False)

    # Refuses echoing terminal.
    import getpass

    def shows_key(prompt: str) -> str:
        warnings.warn("Can not control echo", getpass.GetPassWarning)
        raise AssertionError("echoed")

    monkeypatch.setattr("getpass.getpass", shows_key)
    with pytest.raises(ModelUnavailable, match="hide"):
        connect_runner("gpt-6.2-sol")

    # Succeeds with hidden TTY key, disables redirects + trust_env, and sets timeout.
    monkeypatch.setattr("getpass.getpass", lambda _: "sk-svcacct-valid-key-123")
    seen_options: dict[str, Any] = {}
    real = anthropic.DefaultHttpxClient

    def fake_client(**options: Any) -> Any:
        seen_options.update(options)
        return real(
            transport=httpx2.MockTransport(
                lambda _: httpx2.Response(
                    200,
                    json=_openai_reply(_openai_message("Ready."), model="gpt-6.2-sol")[1],
                )
            ),
            **options,
        )

    monkeypatch.setattr(anthropic, "DefaultHttpxClient", fake_client)
    runner = connect_runner("gpt-6.2-sol")
    assert seen_options["follow_redirects"] is False
    assert seen_options["trust_env"] is False
    assert seen_options["timeout"] == 300
    turn = runner.run(
        TurnRequest(instructions="Hi", messages=(UserMessage("Go"),), tools=(), max_output_tokens=100),
        budget=Budget(1.0, PRICES["gpt-6.2-sol"]),
    )
    assert turn.text == "Ready."


def test_openai_runner_truncated_tool_call_returns_max_tokens_and_records_cost():
    truncated_call = {
        "id": "fc_1",
        "type": "function_call",
        "call_id": "call_1",
        "name": "look_up_hitter",
        "arguments": '{"hitter": "Gab',
    }
    runner = _openai_runner(
        "gpt-6.2-sol",
        lambda _: httpx2.Response(
            200,
            json=_openai_reply(
                truncated_call,
                status="incomplete",
                incomplete_details={"reason": "max_output_tokens"},
                tokens=(1_500, 4_000),
                model="gpt-6.2-sol",
            )[1],
        ),
    )
    budget = Budget(5.0, PRICES["gpt-6.2-sol"])

    turn = runner.run(
        TurnRequest(
            instructions="Hi",
            messages=(UserMessage("Go"),),
            tools=(LOOKUP_TOOL,),
            max_output_tokens=4_000,
        ),
        budget=budget,
    )

    assert turn.stop_reason == "max_tokens"
    assert turn.raw_stop_reason == "max_output_tokens"
    assert turn.tool_calls == ()
    assert turn.usage == Usage(input_tokens=1_500, output_tokens=4_000)
    assert budget.spent == pytest.approx(PRICES["gpt-6.2-sol"].cost(1_500, 4_000))


def test_busy_retry_backoff_schedule_and_exhaustion_for_both_adapters():
    # Anthropic: 4 busy responses -> waits (5, 20, 60) then stops after 4 attempts.
    anth_waits: list[float] = []
    anth_attempts = 0

    def anth_busy(request: httpx2.Request) -> httpx2.Response:
        nonlocal anth_attempts
        anth_attempts += 1
        return httpx2.Response(
            429,
            json={"type": "error", "error": {"type": "rate_limit", "message": f"busy {ANTHROPIC_KEY}"}},
        )

    anth_runner = _anthropic_runner("claude-haiku-5-5", anth_busy, waits=anth_waits)
    with pytest.raises(ModelUnavailable) as anth_err:
        anth_runner.run(
            TurnRequest(instructions="Hi", messages=(UserMessage("Go"),), tools=(), max_output_tokens=100),
            budget=Budget(1.0, PRICES["claude-haiku-5-5"]),
        )
    assert anth_attempts == 4
    assert anth_waits == [5, 20, 60]
    assert ANTHROPIC_KEY not in str(anth_err.value)

    # OpenAI: 4 busy responses -> waits (5, 20, 60) then stops after 4 attempts.
    oai_waits: list[float] = []
    oai_attempts = 0

    def oai_busy(request: httpx2.Request) -> httpx2.Response:
        nonlocal oai_attempts
        oai_attempts += 1
        return httpx2.Response(503, json={"error": {"message": f"busy {OPENAI_KEY}"}})

    oai_runner = _openai_runner("gpt-6-luna", oai_busy, waits=oai_waits)
    with pytest.raises(ModelUnavailable) as oai_err:
        oai_runner.run(
            TurnRequest(instructions="Hi", messages=(UserMessage("Go"),), tools=(), max_output_tokens=100),
            budget=Budget(1.0, PRICES["gpt-6-luna"]),
        )
    assert oai_attempts == 4
    assert oai_waits == [5, 20, 60]
    assert OPENAI_KEY not in str(oai_err.value)


def test_openai_connect_directly_refuses_in_ci_and_redacts_key_in_model_echo(
    monkeypatch: pytest.MonkeyPatch, openai_terminal: None
):
    from roster_pipeline import openai_api

    monkeypatch.setenv("CI", "true")
    monkeypatch.setattr("getpass.getpass", lambda _: pytest.fail("must not prompt in CI"))
    with pytest.raises(ModelUnavailable, match="CI"):
        openai_api.connect()

    runner = _openai_runner(
        "gpt-6.2-sol",
        lambda _: httpx2.Response(
            200, json=_openai_reply(_openai_message("Hi."), model=f"bad-{OPENAI_KEY}")[1]
        ),
    )
    with pytest.raises(ModelUnavailable) as err:
        runner.run(
            TurnRequest(instructions="Hi", messages=(UserMessage("Go"),), tools=(), max_output_tokens=100),
            budget=Budget(1.0, PRICES["gpt-6.2-sol"]),
        )
    assert OPENAI_KEY not in str(err.value)
