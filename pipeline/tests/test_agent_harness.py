"""Tests for `Trace` persistence and the provider-agnostic `AgentHarness` loop (ADR-0014)."""

from collections.abc import Callable
import json
from pathlib import Path
from typing import Any

import httpx2
from pydantic import ValidationError
import pytest

from roster_pipeline.agent_harness import AgentHarness, compact_tool_payload
from roster_pipeline.brief_client import ModelUnavailable
from roster_pipeline.brief_cost import Budget, Prices
from roster_pipeline.connector_client import ConnectorClient
from roster_pipeline.model_runner import (
    AssistantMessage,
    BudgetExceeded,
    ModelTurn,
    Provider,
    StopReason,
    ToolCall,
    ToolResultsMessage,
    TurnRequest,
    Usage,
    UserMessage,
    _anthropic_messages,
    _openai_input,
)
from roster_pipeline.trace import (
    CompactionEvent,
    HarnessLimits,
    Trace,
    TraceToolCall,
    TraceTurn,
    read_trace,
    write_trace,
)
from test_connector_client import FakeConnector
from fake_club import FAKE_CLUB


# --- Slice 1: Trace models and atomic persistence ------------------------------------------------


def test_trace_serializes_and_reloads_losslessly_with_atomic_write(tmp_path: Path):
    trace = Trace(
        task="Evaluate Gabriel Moreno for WSH.",
        model="claude-haiku-5-5",
        provider="anthropic",
        instructions="Report only tool facts.",
        limits=HarnessLimits(max_turns=6, max_tool_calls=12, max_output_tokens=4_000, max_context_bytes=8_000),
        turns=[
            TraceTurn(
                turn_index=1,
                text="Looking up Moreno.",
                stop_reason="tool_use",
                raw_stop_reason="tool_use",
                input_tokens=1_200,
                output_tokens=150,
                cost_usd=0.000195,
                latency_ms=410,
                model_echo="claude-haiku-5-5-20261001",
                tool_calls=[
                    TraceToolCall(
                        call_id="call_1",
                        tool="look_up_hitter",
                        arguments={"hitter": "Gabriel Moreno"},
                        result_text='{"name": "Gabriel Moreno", "projected_war_approx": 5.0}',
                        is_error=False,
                        latency_ms=18,
                    )
                ],
                compactions=[
                    CompactionEvent(
                        turn_index=1,
                        call_id="call_0",
                        tool="find_hitters",
                        bytes_before=4_200,
                        bytes_after=640,
                        preserved_keys=("name", "mlbam_id", "projected_war_approx"),
                    )
                ],
            ),
            TraceTurn(
                turn_index=2,
                text="Moreno projects for 5.0 Projected WAR (approx.).",
                stop_reason="end_turn",
                raw_stop_reason="end_turn",
                input_tokens=1_600,
                output_tokens=90,
                cost_usd=0.000205,
                latency_ms=320,
                model_echo="claude-haiku-5-5-20261001",
            ),
        ],
        final_text="Moreno projects for 5.0 Projected WAR (approx.).",
        stop_reason="completed",
        total_input_tokens=2_800,
        total_output_tokens=240,
        total_cost_usd=0.0004,
        total_latency_ms=730,
    )

    path = tmp_path / "trace.json"
    write_trace(trace, path)

    reloaded = read_trace(path)
    assert reloaded == trace
    assert len(reloaded.all_tool_calls) == 1
    assert len(reloaded.all_compactions) == 1
    # No leftover temporary files after atomic replace, and file is world-readable like write_run.
    assert [entry.name for entry in tmp_path.iterdir()] == ["trace.json"]
    assert path.stat().st_mode & 0o777 == 0o644


def test_trace_models_forbid_extra_fields_and_invalid_limits():
    with pytest.raises(ValidationError):
        HarnessLimits(max_turns=0)
    with pytest.raises(ValidationError):
        HarnessLimits(max_tool_calls=0)
    with pytest.raises(ValidationError):
        HarnessLimits(max_context_bytes=0)
    with pytest.raises(ValidationError):
        Trace.model_validate(
            {
                "task": "t",
                "model": "gpt-6-luna",
                "provider": "openai",
                "instructions": "i",
                "limits": {},
                "stop_reason": "completed",
                "unexpected": True,
            }
        )


def test_write_trace_preserves_previous_file_if_replace_fails(tmp_path: Path, monkeypatch):
    first = Trace(
        task="First",
        model="gpt-6-luna",
        provider="openai",
        instructions="Rules",
        limits=HarnessLimits(),
        final_text="First answer.",
        stop_reason="completed",
    )
    second = first.model_copy(update={"final_text": "Second answer."})
    path = tmp_path / "trace.json"
    write_trace(first, path)

    def fail_replace(src, dst):
        raise OSError("disk full")

    monkeypatch.setattr("os.replace", fail_replace)
    with pytest.raises(OSError, match="disk full"):
        write_trace(second, path)

    # Prior committed file is intact and temporary file was cleaned up.
    assert read_trace(path) == first
    assert [entry.name for entry in tmp_path.iterdir()] == ["trace.json"]


# --- Slice 2: Core AgentHarness execution loop ---------------------------------------------------

SCHEMA = {"type": "object", "properties": {"hitter": {"type": "string"}}}
MORENO = {
    "hitter": {"mlbam_id": 11, "name": "Gabriel Moreno", "team": "AZ"},
    "projection": {"projected_war_approx": 5.0},
}


class FakeRunner:
    """Deterministic `ModelRunner` that replays scripted turns or exceptions."""

    def __init__(
        self,
        turns: list[ModelTurn | Exception],
        *,
        model: str = "gpt-6-luna",
        provider: Provider = "openai",
        on_call: Callable[[TurnRequest], None] | None = None,
    ) -> None:
        self._turns = list(turns)
        self.model = model
        self.provider = provider
        self._on_call = on_call
        self.requests: list[TurnRequest] = []

    def run(self, request: TurnRequest, *, budget: Budget) -> ModelTurn:
        self.requests.append(request)
        if self._on_call is not None:
            self._on_call(request)
        nxt = self._turns.pop(0)
        if isinstance(nxt, Exception):
            raise nxt
        budget.record(nxt.usage.input_tokens, nxt.usage.output_tokens)
        return nxt


def _turn(
    text: str = "",
    *,
    tool_calls: tuple[ToolCall, ...] = (),
    stop_reason: StopReason | None = None,
    raw_stop_reason: str | None = None,
    tokens: tuple[int, int] = (1_000, 200),
    latency_ms: int = 120,
    model_echo: str = "gpt-6-luna",
    provider_payload: tuple[dict[str, Any], ...] | None = None,
) -> ModelTurn:
    resolved_stop: StopReason = stop_reason or ("tool_use" if tool_calls else "end_turn")
    return ModelTurn(
        text=text,
        tool_calls=tool_calls,
        stop_reason=resolved_stop,
        raw_stop_reason=raw_stop_reason or resolved_stop,
        usage=Usage(input_tokens=tokens[0], output_tokens=tokens[1]),
        latency_ms=latency_ms,
        model_echo=model_echo,
        assistant_message=AssistantMessage(
            text=text, tool_calls=tool_calls, provider_payload=provider_payload
        ),
    )


def _connector(
    *,
    tools: list[dict[str, Any]] | None = None,
    call_result: dict[str, Any] | None = None,
    handler: Callable[[httpx2.Request], httpx2.Response] | None = None,
) -> tuple[ConnectorClient, FakeConnector]:
    fake = FakeConnector(
        FAKE_CLUB.abbreviation,
        **{
            "tools/list": {
                "tools": tools
                or [
                    {
                        "name": "look_up_hitter",
                        "description": "One hitter.",
                        "inputSchema": SCHEMA,
                        "outputSchema": SCHEMA,
                    }
                ]
            },
            "tools/call": call_result
            or {
                "content": [{"type": "text", "text": json.dumps(MORENO)}],
                "structuredContent": MORENO,
            },
        },
    )
    transport = httpx2.MockTransport(handler or fake)
    return ConnectorClient("http://localhost:3000", FAKE_CLUB, transport=transport), fake


@pytest.mark.parametrize("provider, model", [("anthropic", "claude-haiku-5-5"), ("openai", "gpt-6-luna")])
def test_harness_completes_multi_turn_task_across_providers_and_saves_trace_per_turn(
    tmp_path: Path, provider: Provider, model: str, monkeypatch: pytest.MonkeyPatch
):
    connector, _ = _connector()
    trace_path = tmp_path / "trace.json"
    snapshots_on_disk: list[tuple[int, str]] = []

    ticks = iter([1_000_000_000, 1_030_000_000])
    monkeypatch.setattr("roster_pipeline.agent_harness.time.monotonic_ns", lambda: next(ticks))

    def check_saved_between_turns(_: TurnRequest) -> None:
        if trace_path.exists():
            saved = read_trace(trace_path)
            snapshots_on_disk.append((len(saved.turns), saved.stop_reason))

    runner = FakeRunner(
        [
            _turn(
                "Checking Moreno.",
                tool_calls=(ToolCall(id="c1", name="look_up_hitter", arguments={"hitter": "Gabriel Moreno"}),),
                tokens=(1_000, 100),
                latency_ms=100,
                model_echo=model,
            ),
            _turn(
                "Moreno projects for 5.0 Projected WAR (approx.).",
                tokens=(1_500, 200),
                latency_ms=150,
                model_echo=model,
            ),
        ],
        model=model,
        provider=provider,
        on_call=check_saved_between_turns,
    )
    prices = Prices(input=1.00, output=5.00)
    budget = Budget(2.0, prices)
    harness = AgentHarness(
        runner,
        connector,
        instructions="Report only tool facts.",
        limits=HarnessLimits(max_turns=6, max_output_tokens=4_000),
    )

    trace = harness.run("Evaluate Moreno.", budget=budget, trace_path=trace_path)

    assert trace.stop_reason == "completed"
    assert trace.stop_detail is None
    assert trace.provider == provider
    assert trace.model == model
    assert trace.final_text == "Checking Moreno.\n\nMoreno projects for 5.0 Projected WAR (approx.)."
    assert len(trace.turns) == 2
    assert len(trace.all_tool_calls) == 1
    assert trace.all_tool_calls[0].tool == "look_up_hitter"
    assert trace.all_tool_calls[0].latency_ms == 30
    assert json.loads(trace.all_tool_calls[0].result_text) == MORENO
    assert trace.all_tool_calls[0].is_error is False
    assert trace.total_input_tokens == 2_500
    assert trace.total_output_tokens == 300
    assert trace.total_cost_usd == pytest.approx(prices.cost(2_500, 300))
    # Total latency includes both model turns (100 + 150) and tool execution (30).
    assert trace.total_latency_ms == 280
    # Turn 1 was persisted atomically as interrupted (in-progress) before turn 2 was requested.
    assert snapshots_on_disk == [(1, "interrupted")]
    assert read_trace(trace_path) == trace
    # Second model request received normalized user -> assistant -> tool_results history.
    assert isinstance(runner.requests[1].messages[0], UserMessage)
    assert isinstance(runner.requests[1].messages[1], AssistantMessage)
    assert isinstance(runner.requests[1].messages[2], ToolResultsMessage)
    assert runner.requests[1].max_output_tokens == 4_000


def test_harness_stops_cleanly_at_max_turns_without_running_extra_tools():
    connector, fake = _connector()
    runner = FakeRunner(
        [
            _turn(tool_calls=(ToolCall(id="c1", name="look_up_hitter", arguments={"hitter": "A"}),)),
            _turn(tool_calls=(ToolCall(id="c2", name="look_up_hitter", arguments={"hitter": "B"}),)),
        ]
    )
    harness = AgentHarness(
        runner,
        connector,
        instructions="Rules.",
        limits=HarnessLimits(max_turns=2),
    )

    trace = harness.run("Loop.", budget=Budget(5.0, Prices(1.0, 2.0)))

    assert trace.stop_reason == "max_turns"
    assert "2 turns" in (trace.stop_detail or "")
    assert len(trace.turns) == 2
    # Tool call on the final allowed turn isn't executed because no follow-up turn is permitted.
    assert len(trace.all_tool_calls) == 1
    tool_requests = [r for r in fake.requests if json.loads(r.content)["method"] == "tools/call"]
    assert len(tool_requests) == 1


@pytest.mark.parametrize(
    "turn_reply, expected_detail",
    [
        (_turn("Partial", stop_reason="max_tokens"), "max_tokens"),
        (_turn("", stop_reason="refusal"), "refusal"),
        (_turn("   ", stop_reason="end_turn"), "without an answer"),
    ],
)
def test_harness_marks_cut_short_or_empty_replies(turn_reply: ModelTurn, expected_detail: str):
    connector, _ = _connector()
    harness = AgentHarness(FakeRunner([turn_reply]), connector, instructions="Rules.")

    trace = harness.run("Ask.", budget=Budget(5.0, Prices(1.0, 2.0)))

    assert trace.stop_reason == "cut_short"
    assert expected_detail in (trace.stop_detail or "")


def test_harness_enforces_upfront_worst_case_budget_before_calling_runner(tmp_path: Path):
    connector, _ = _connector()
    trace_path = tmp_path / "stopped.json"
    # Opus prices: $4/M in, $20/M out. 16,000 max output tokens alone = $0.32/turn.
    # Turn 1 spends $0.30 (25,000 in + 10,000 out); turn 2 worst-case (~$0.33) exceeds $0.60.
    runner = FakeRunner(
        [
            _turn(
                tool_calls=(ToolCall(id="c1", name="look_up_hitter", arguments={"hitter": "A"}),),
                tokens=(25_000, 10_000),
            ),
            _turn("Should never be called."),
        ]
    )
    harness = AgentHarness(runner, connector, instructions="Rules.")

    trace = harness.run(
        "Ask.",
        budget=Budget(0.60, Prices(input=4.00, output=20.00)),
        trace_path=trace_path,
    )

    assert trace.stop_reason == "cost_limit"
    assert "$0.60" in (trace.stop_detail or "")
    # Turn 2 was stopped upfront before calling the runner at all.
    assert len(runner.requests) == 1
    assert len(trace.turns) == 1
    assert read_trace(trace_path) == trace


def test_harness_handles_runner_budget_exceeded_and_keyboard_interrupt(tmp_path: Path):
    connector, _ = _connector()
    runner = FakeRunner(
        [BudgetExceeded("The next reply could cost up to $0.90, which could pass the cost limit of $0.50.")]
    )
    trace = AgentHarness(
        runner,
        connector,
        instructions="Rules.",
        limits=HarnessLimits(max_output_tokens=100),
    ).run("Ask.", budget=Budget(5.0, Prices(1.0, 2.0)))
    assert trace.stop_reason == "cost_limit"
    assert "$0.50" in (trace.stop_detail or "")

    # KeyboardInterrupt on turn 2 saves turn 1 cleanly with stop_reason="interrupted".
    interrupt_path = tmp_path / "interrupted.json"

    class InterruptingRunner(FakeRunner):
        def run(self, request: TurnRequest, *, budget: Budget) -> ModelTurn:
            if len(self.requests) == 1:
                raise KeyboardInterrupt()
            return super().run(request, budget=budget)

    interrupted = AgentHarness(
        InterruptingRunner(
            [_turn(tool_calls=(ToolCall(id="c1", name="look_up_hitter", arguments={"hitter": "A"}),))]
        ),
        connector,
        instructions="Rules.",
    ).run("Ask.", budget=Budget(5.0, Prices(1.0, 2.0)), trace_path=interrupt_path)
    assert interrupted.stop_reason == "interrupted"
    assert len(interrupted.turns) == 1
    assert read_trace(interrupt_path) == interrupted


def test_harness_stops_on_model_error_or_connector_error_cleanly(tmp_path: Path):
    connector, _ = _connector()
    harness = AgentHarness(
        FakeRunner([ModelUnavailable("Provider 500")]),
        connector,
        instructions="Rules.",
    )
    trace = harness.run("Ask.", budget=Budget(5.0, Prices(1.0, 2.0)), trace_path=tmp_path / "m.json")
    assert trace.stop_reason == "model_error"
    assert "Provider 500" in (trace.stop_detail or "")
    assert read_trace(tmp_path / "m.json") == trace

    # Connector failure during tools/call stops cleanly with connector_error and logs the failing call.
    _, fake = _connector()

    def failing_call(request: httpx2.Request) -> httpx2.Response:
        body = json.loads(request.content)
        if body["method"] == "tools/call":
            return httpx2.Response(503)
        return fake(request)

    broken_connector, _ = _connector(handler=failing_call)
    runner = FakeRunner(
        [_turn(tool_calls=(ToolCall(id="c1", name="look_up_hitter", arguments={"hitter": "A"}),))]
    )
    trace2 = AgentHarness(runner, broken_connector, instructions="Rules.").run(
        "Ask.", budget=Budget(5.0, Prices(1.0, 2.0)), trace_path=tmp_path / "c.json"
    )
    assert trace2.stop_reason == "connector_error"
    assert "503" in (trace2.stop_detail or "")
    assert len(trace2.all_tool_calls) == 1
    assert trace2.all_tool_calls[0].tool == "look_up_hitter"
    assert trace2.all_tool_calls[0].is_error is True
    assert read_trace(tmp_path / "c.json") == trace2


# --- Slice 3: pre_tool_use hook (allowlist, duplicate guard, tool-call limit) --------------------


def test_pre_tool_use_rejects_unknown_tool_without_calling_connector_and_lets_model_recover():
    connector, fake = _connector()
    runner = FakeRunner(
        [
            _turn(tool_calls=(ToolCall(id="c1", name="search_web", arguments={"q": "Moreno"}),)),
            _turn(tool_calls=(ToolCall(id="c2", name="look_up_hitter", arguments={"hitter": "Gabriel Moreno"}),)),
            _turn("Moreno projects for 5.0 Projected WAR (approx.)."),
        ]
    )
    trace = AgentHarness(runner, connector, instructions="Rules.").run(
        "Project Moreno.", budget=Budget(5.0, Prices(1.0, 2.0))
    )

    assert trace.stop_reason == "completed"
    first_call, second_call = trace.all_tool_calls
    assert first_call.tool == "search_web"
    assert first_call.is_error is True
    assert first_call.blocked_reason == "unknown_tool"
    assert "no tool named search_web" in first_call.result_text
    assert second_call.tool == "look_up_hitter"
    assert second_call.is_error is False
    assert second_call.blocked_reason is None
    # Only the allowed tool reached the connector.
    tool_requests = [json.loads(r.content) for r in fake.requests if json.loads(r.content)["method"] == "tools/call"]
    assert [req["params"]["name"] for req in tool_requests] == ["look_up_hitter"]


def test_pre_tool_use_blocks_duplicate_identical_calls_including_reordered_keys():
    connector, fake = _connector()
    runner = FakeRunner(
        [
            _turn(
                tool_calls=(
                    ToolCall(id="c1", name="look_up_hitter", arguments={"hitter": "Gabriel Moreno", "a": 1}),
                )
            ),
            # Same tool + canonically identical arguments in a different key order.
            _turn(
                tool_calls=(
                    ToolCall(id="c2", name="look_up_hitter", arguments={"a": 1, "hitter": "Gabriel Moreno"}),
                )
            ),
            _turn("Moreno projects for 5.0 Projected WAR (approx.)."),
        ]
    )
    trace = AgentHarness(runner, connector, instructions="Rules.").run(
        "Project Moreno.", budget=Budget(5.0, Prices(1.0, 2.0))
    )

    assert trace.stop_reason == "completed"
    first_call, dup_call = trace.all_tool_calls
    assert first_call.blocked_reason is None
    assert dup_call.is_error is True
    assert dup_call.blocked_reason == "duplicate_call"
    assert "already called" in dup_call.result_text.lower()
    # Second request to model saw the error message from the duplicate guard.
    tool_msg = runner.requests[2].messages[-1]
    assert isinstance(tool_msg, ToolResultsMessage)
    assert tool_msg.outputs[0].is_error is True
    # Connector was called only once.
    tool_requests = [r for r in fake.requests if json.loads(r.content)["method"] == "tools/call"]
    assert len(tool_requests) == 1


def test_pre_tool_use_allows_same_tool_with_different_arguments():
    connector, fake = _connector()
    runner = FakeRunner(
        [
            _turn(tool_calls=(ToolCall(id="c1", name="look_up_hitter", arguments={"hitter": "Gabriel Moreno"}),)),
            _turn(tool_calls=(ToolCall(id="c2", name="look_up_hitter", arguments={"hitter": "James Wood"}),)),
            _turn("Done."),
        ]
    )
    trace = AgentHarness(runner, connector, instructions="Rules.").run(
        "Compare.", budget=Budget(5.0, Prices(1.0, 2.0))
    )

    assert trace.stop_reason == "completed"
    assert all(call.blocked_reason is None for call in trace.all_tool_calls)
    tool_requests = [r for r in fake.requests if json.loads(r.content)["method"] == "tools/call"]
    assert len(tool_requests) == 2


def test_pre_tool_use_enforces_max_tool_calls_limit(tmp_path: Path):
    connector, fake = _connector()
    trace_path = tmp_path / "cap.json"
    runner = FakeRunner(
        [
            _turn(
                tool_calls=(
                    ToolCall(id="c1", name="look_up_hitter", arguments={"hitter": "A"}),
                    ToolCall(id="c2", name="look_up_hitter", arguments={"hitter": "B"}),
                )
            ),
            _turn(tool_calls=(ToolCall(id="c3", name="look_up_hitter", arguments={"hitter": "C"}),)),
        ]
    )
    harness = AgentHarness(
        runner,
        connector,
        instructions="Rules.",
        limits=HarnessLimits(max_turns=6, max_tool_calls=2),
    )

    trace = harness.run("Gather.", budget=Budget(5.0, Prices(1.0, 2.0)), trace_path=trace_path)

    assert trace.stop_reason == "max_tool_calls"
    assert "2" in (trace.stop_detail or "")
    assert [c.blocked_reason for c in trace.all_tool_calls] == [None, None, "tool_call_limit"]
    assert trace.all_tool_calls[-1].is_error is True
    # Only the 2 allowed calls hit the connector.
    tool_requests = [r for r in fake.requests if json.loads(r.content)["method"] == "tools/call"]
    assert len(tool_requests) == 2
    assert read_trace(trace_path) == trace


def test_pre_tool_use_blocks_unknown_or_duplicate_spam_once_tool_call_limit_is_reached():
    connector, _ = _connector()
    runner = FakeRunner(
        [
            _turn(tool_calls=(ToolCall(id="c1", name="look_up_hitter", arguments={"hitter": "A"}),)),
            _turn(tool_calls=(ToolCall(id="c2", name="search_web", arguments={"q": "x"}),)),
            # 3rd attempt (duplicate or unknown) cannot evade max_tool_calls=2.
            _turn(tool_calls=(ToolCall(id="c3", name="search_web", arguments={"q": "y"}),)),
        ]
    )
    trace = AgentHarness(
        runner,
        connector,
        instructions="Rules.",
        limits=HarnessLimits(max_turns=6, max_tool_calls=2),
    ).run("Gather.", budget=Budget(5.0, Prices(1.0, 2.0)))

    assert trace.stop_reason == "max_tool_calls"
    assert [c.blocked_reason for c in trace.all_tool_calls] == [None, "unknown_tool", "tool_call_limit"]


# --- Slice 4: post_tool_use hook (latency tracking & deterministic context compaction) -----------


def _bulky_needs_payload() -> dict[str, Any]:
    return {
        "club": "Riverton Otters",
        "payroll_room": "$42.50M",
        "rule": "A positional need is below the regulars' median (250 PA in 2026) and an upgrade is 1.0 WAR above best.",
        "notice": "Non-commercial; not affiliated with MLB. " * 6,
        "sources": [f"Long boilerplate attribution line #{i} with license URL https://example.com/{i}" for i in range(15)],
        "needs": [
            {
                "position": "C",
                "club_best": "1.3",
                "regulars_median": "2.2",
                "short_by": "0.9",
                "upgrades": 17,
                "hitters": [
                    {
                        "mlbam_id": 672515,
                        "name": "Gabriel Moreno",
                        "position": "C",
                        "team": "AZ",
                        "age": 27,
                        "projected_war_approx": 5.0,
                        "salary_2027": {
                            "amount": "$10.67M",
                            "basis": "estimated",
                            "rule": "Arbitration year 2: 19% of market value",
                        },
                        "fits_payroll_room": True,
                        "value": {"measure": "surplus value", "amount": "$84.43M"},
                        "trade_talks": {
                            "summary": "Long narrative trade report commentary explaining front office posture without adding new numbers. " * 5,
                            "reports": [
                                {
                                    "supports": ["trade talks"],
                                    "title": f"Very Long Headline About Trade Talks Number {i} " * 3,
                                    "publisher": "MLB Trade Rumors",
                                    "url": f"https://news.example/very-long-slug-path/{i}",
                                    "published": "2026-11-16",
                                }
                                for i in range(6)
                            ],
                        },
                    }
                ],
            }
        ],
    }


def test_post_tool_use_compacts_older_oversized_payloads_preserving_figures_and_full_trace():
    bulky = _bulky_needs_payload()
    bulky_json = json.dumps(bulky)
    assert len(bulky_json.encode()) > 2_000

    small_lookup = {
        "hitter": {"mlbam_id": 672515, "name": "Gabriel Moreno", "team": "AZ"},
        "projection": {"projected_war_approx": 5.0},
        "salary_2027": "$10.67M",
    }
    small_json = json.dumps(small_lookup)

    fake = FakeConnector(
        FAKE_CLUB.abbreviation,
        **{
            "tools/list": {
                "tools": [
                    {"name": "show_club_needs", "description": "Needs.", "inputSchema": SCHEMA},
                    {"name": "look_up_hitter", "description": "One hitter.", "inputSchema": SCHEMA},
                ]
            },
        },
    )

    def dispatch(request: httpx2.Request) -> httpx2.Response:
        body = json.loads(request.content)
        if body["method"] == "tools/call":
            name = body["params"]["name"]
            payload = bulky if name == "show_club_needs" else small_lookup
            text = bulky_json if name == "show_club_needs" else small_json
            return httpx2.Response(
                200,
                text=(
                    "event: message\ndata: "
                    + json.dumps(
                        {
                            "jsonrpc": "2.0",
                            "id": body["id"],
                            "result": {
                                "content": [{"type": "text", "text": text}],
                                "structuredContent": payload,
                            },
                        }
                    )
                    + "\n\n"
                ),
            )
        return fake(request)

    connector = ConnectorClient("http://localhost:3000", FAKE_CLUB, transport=httpx2.MockTransport(dispatch))
    runner = FakeRunner(
        [
            _turn(tool_calls=(ToolCall(id="c1", name="show_club_needs", arguments={}),)),
            _turn(tool_calls=(ToolCall(id="c2", name="look_up_hitter", arguments={"hitter": "Gabriel Moreno"}),)),
            _turn("Gabriel Moreno fits the $42.50M payroll room at $10.67M with $84.43M surplus value."),
        ]
    )
    # Threshold allows bulky alone on turn 1, then triggers compaction when turn 2 pushes past it.
    threshold = len(bulky_json.encode()) + 50
    harness = AgentHarness(
        runner,
        connector,
        instructions="Rules.",
        limits=HarnessLimits(max_turns=6, max_context_bytes=threshold),
    )

    trace = harness.run("Find a catcher.", budget=Budget(5.0, Prices(1.0, 2.0)))

    assert trace.stop_reason == "completed"
    # Turn 1 stayed under threshold; turn 2 crossed it and compacted older call c1.
    assert trace.turns[0].compactions == []
    assert len(trace.turns[1].compactions) == 1
    event = trace.turns[1].compactions[0]
    assert event.turn_index == 2
    assert event.call_id == "c1"
    assert event.tool == "show_club_needs"
    assert event.bytes_before == len(bulky_json.encode())
    assert event.bytes_after < event.bytes_before
    assert "needs" in event.preserved_keys and "payroll_room" in event.preserved_keys

    # Trace still retains the complete, uncompacted tool result for offline replay / verification.
    assert trace.turns[0].tool_calls[0].result_text == bulky_json

    # Turn 3's model request received the compacted turn-1 payload with every figure, salary rule,
    # and report publication date intact, while top-level boilerplate was stripped.
    turn3_messages = runner.requests[2].messages
    compacted_msg = turn3_messages[2]
    fresh_msg = turn3_messages[4]
    assert isinstance(compacted_msg, ToolResultsMessage)
    assert isinstance(fresh_msg, ToolResultsMessage)
    compacted_text = compacted_msg.outputs[0].content
    compacted_obj = json.loads(compacted_text)
    assert len(compacted_text.encode()) == event.bytes_after
    assert "sources" not in compacted_obj
    assert "notice" not in compacted_obj
    # Required numeric/rule fields and report publication dates survive compaction verbatim.
    for required_value in (
        "Gabriel Moreno",
        "672515",
        "$42.50M",
        "$10.67M",
        "$84.43M",
        "1.3",
        "2.2",
        "0.9",
        "17",
        "19% of market value",
        "250 PA",
        "2026-11-16",
    ):
        assert required_value in compacted_text
    assert "https://news.example" not in compacted_text
    assert fresh_msg.outputs[0].content == small_json


def test_post_tool_use_compacts_single_oversized_turn_and_records_tool_latency(monkeypatch):
    bulky = _bulky_needs_payload()
    bulky_json = json.dumps(bulky)
    connector, _ = _connector(
        tools=[{"name": "show_club_needs", "description": "Needs.", "inputSchema": SCHEMA}],
        call_result={"content": [{"type": "text", "text": bulky_json}], "structuredContent": bulky},
    )

    # Deterministic monotonic clock advancing 45ms across connector.call_tool.
    ticks = iter([1_000_000_000, 1_045_000_000])
    monkeypatch.setattr("roster_pipeline.agent_harness.time.monotonic_ns", lambda: next(ticks))

    runner = FakeRunner(
        [
            _turn(tool_calls=(ToolCall(id="c1", name="show_club_needs", arguments={}),)),
            _turn("Done."),
        ]
    )
    harness = AgentHarness(
        runner,
        connector,
        instructions="Rules.",
        limits=HarnessLimits(max_turns=4, max_context_bytes=1_000),
    )

    trace = harness.run("Needs.", budget=Budget(5.0, Prices(1.0, 2.0)))

    assert trace.stop_reason == "completed"
    assert trace.all_tool_calls[0].latency_ms == 45
    assert trace.total_latency_ms == 240 + 45
    assert len(trace.all_compactions) == 1
    assert trace.all_compactions[0].call_id == "c1"
    assert trace.all_compactions[0].bytes_after < trace.all_compactions[0].bytes_before
    # Full result preserved in Trace, compacted version sent to turn 2.
    assert trace.all_tool_calls[0].result_text == bulky_json
    sent_to_turn2 = runner.requests[1].messages[2]
    assert isinstance(sent_to_turn2, ToolResultsMessage)
    assert len(sent_to_turn2.outputs[0].content.encode()) < len(bulky_json.encode())
    assert "Gabriel Moreno" in sent_to_turn2.outputs[0].content
    assert "$84.43M" in sent_to_turn2.outputs[0].content


def test_post_tool_use_does_not_compact_when_under_context_limit():
    connector, _ = _connector()
    runner = FakeRunner(
        [
            _turn(tool_calls=(ToolCall(id="c1", name="look_up_hitter", arguments={"hitter": "Gabriel Moreno"}),)),
            _turn("Done."),
        ]
    )
    trace = AgentHarness(
        runner,
        connector,
        instructions="Rules.",
        limits=HarnessLimits(max_context_bytes=32_000),
    ).run("Look up.", budget=Budget(5.0, Prices(1.0, 2.0)))

    assert trace.stop_reason == "completed"
    assert trace.all_compactions == []


def test_compact_tool_payload_handles_combining_unicode_and_list_payloads():
    # Combining accent right at the 80-char boundary must not be split from its base character.
    prose = ("a" * 79) + "e\u0301" + (" trailing words" * 10)
    raw = json.dumps({"note": prose})
    compacted, keys = compact_tool_payload(raw)
    assert keys == ("note",)
    note = json.loads(compacted)["note"]
    assert note.endswith("... [compacted]")
    prefix = note.removesuffix("... [compacted]")
    assert not prefix.endswith("e")  # did not strip combining acute accent off 'e'

    # List payload records preserved item keys.
    list_compacted, list_keys = compact_tool_payload(json.dumps([{"name": "A", "war": 3.5}]))
    assert list_keys == ("name", "war")
    assert "3.5" in list_compacted


def test_post_tool_use_drops_provider_payload_on_assistant_turns_after_compacted_history():
    """Compacting an older tool result mutates the conversation prefix, which invalidates
    prefix-bound provider thinking/reasoning signatures on any subsequent assistant turn.
    Turns before the compacted result keep their provider payload intact."""
    bulky = _bulky_needs_payload()
    bulky_json = json.dumps(bulky)
    small_json = json.dumps(MORENO)
    tool_results = iter(
        [
            {"content": [{"type": "text", "text": bulky_json}], "structuredContent": bulky},
            {"content": [{"type": "text", "text": small_json}], "structuredContent": MORENO},
        ]
    )
    fake = FakeConnector(
        FAKE_CLUB.abbreviation,
        **{
            "tools/list": {
                "tools": [
                    {"name": "show_club_needs", "description": "Needs.", "inputSchema": SCHEMA},
                    {"name": "look_up_hitter", "description": "One hitter.", "inputSchema": SCHEMA},
                ]
            }
        },
    )

    def dispatch(request: httpx2.Request) -> httpx2.Response:
        body = json.loads(request.content)
        if body["method"] == "tools/call":
            return httpx2.Response(
                200,
                text="event: message\ndata: "
                + json.dumps({"jsonrpc": "2.0", "id": body["id"], "result": next(tool_results)})
                + "\n\n",
            )
        return fake(request)

    connector = ConnectorClient(
        "http://localhost:3000", FAKE_CLUB, transport=httpx2.MockTransport(dispatch)
    )
    c1 = ToolCall(id="c1", name="show_club_needs", arguments={})
    c2 = ToolCall(id="c2", name="look_up_hitter", arguments={"hitter": "Gabriel Moreno"})
    sig1_payload = (
        {"type": "thinking", "thinking": "turn 1 thought", "signature": "sig-turn-1"},
        {"type": "tool_use", "id": "c1", "name": "show_club_needs", "input": {}},
    )
    sig2_payload = (
        {"type": "thinking", "thinking": "turn 2 thought", "signature": "sig-turn-2"},
        {"type": "tool_use", "id": "c2", "name": "look_up_hitter", "input": {"hitter": "Gabriel Moreno"}},
    )
    t1 = _turn(
        tool_calls=(c1,),
        model_echo="claude-sonnet-5-6",
        provider_payload=sig1_payload,
    )
    # Include whitespace-only text before tool_use to verify wire synthesis omits empty text blocks.
    t2 = _turn(
        "\n\n",
        tool_calls=(c2,),
        tokens=(2_000, 100),
        model_echo="claude-sonnet-5-6",
        provider_payload=sig2_payload,
    )
    t3 = _turn("Done.")

    runner = FakeRunner([t1, t2, t3], model="claude-sonnet-5-6", provider="anthropic")
    threshold = len(bulky_json.encode()) + 10
    trace = AgentHarness(
        runner,
        connector,
        instructions="Rules.",
        limits=HarnessLimits(max_turns=6, max_context_bytes=threshold),
    ).run("Evaluate.", budget=Budget(5.0, Prices(2.0, 10.0)))

    assert trace.stop_reason == "completed"
    assert len(trace.turns[1].compactions) == 1

    # Turn 3 messages: [0]=user, [1]=assistant(t1), [2]=compacted tool_results(c1),
    #                  [3]=assistant(t2), [4]=fresh tool_results(c2)
    turn3_messages = runner.requests[2].messages
    asst1 = turn3_messages[1]
    asst2 = turn3_messages[3]
    assert isinstance(asst1, AssistantMessage)
    assert isinstance(asst2, AssistantMessage)
    # Turn 1 came before compacted messages[2], so its thinking signature prefix is unchanged.
    assert asst1.provider_payload == sig1_payload
    # Turn 2 came after compacted messages[2], so its prefix-bound provider_payload must be cleared
    # while preserving its tool_calls for clean adapter wire synthesis.
    assert asst2.provider_payload is None
    assert asst2.tool_calls == (c2,)

    # Verify both Anthropic and OpenAI wire serializers emit clean payloads without stale thinking
    # blocks or whitespace-only text blocks.
    anth_wire = _anthropic_messages(turn3_messages)
    assert [b["type"] for b in anth_wire[1]["content"]] == ["thinking", "tool_use"]
    assert [b["type"] for b in anth_wire[3]["content"]] == ["tool_use"]

    openai_wire = _openai_input(turn3_messages[3:])
    assert [item["type"] for item in openai_wire] == ["function_call", "function_call_output"]
    assert openai_wire[0]["call_id"] == "c2"

    # Single-turn compaction (messages[-1] only) leaves messages[1]'s provider_payload intact.
    single_connector, _ = _connector(
        tools=[{"name": "show_club_needs", "description": "Needs.", "inputSchema": SCHEMA}],
        call_result={"content": [{"type": "text", "text": bulky_json}], "structuredContent": bulky},
    )
    single_runner = FakeRunner(
        [
            _turn(tool_calls=(c1,), model_echo="claude-sonnet-5-6", provider_payload=sig1_payload),
            _turn("Done."),
        ],
        model="claude-sonnet-5-6",
        provider="anthropic",
    )
    single_trace = AgentHarness(
        single_runner,
        single_connector,
        instructions="Rules.",
        limits=HarnessLimits(max_turns=4, max_context_bytes=1_000),
    ).run("Needs.", budget=Budget(5.0, Prices(2.0, 10.0)))
    assert single_trace.stop_reason == "completed"
    assert len(single_trace.all_compactions) == 1
    assert isinstance(single_runner.requests[1].messages[1], AssistantMessage)
    assert single_runner.requests[1].messages[1].provider_payload == sig1_payload
