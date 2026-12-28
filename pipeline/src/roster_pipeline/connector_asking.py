"""Asks Claude the question check's questions with a club's connector attached, and records each
answer with the tool results it rests on (ADR-0013). It costs money, so only a person starts it."""

from collections.abc import Callable, Sequence
import json
from typing import Any

import anthropic

from roster_pipeline import claude_api
from roster_pipeline.brief_client import ModelUnavailable
from roster_pipeline.brief_cost import OVERHEAD_TOKENS, Budget, Prices
from roster_pipeline.claude_api import ClaudeApiClient
from roster_pipeline.connector_client import ConnectorClient, ConnectorError, ToolResult
from roster_pipeline.connector_questions import Question
from roster_pipeline.connector_runs import (DEFAULT_MODEL, RecordedAnswer, RecordedCall,
                                            RecordedRun)

# The models a run may ask, with their prices for global routing, from
# platform.claude.com/docs/en/about-claude/pricing, read 2026-12-28.
PRICES = {DEFAULT_MODEL: Prices(input=4.00, output=20.00), claude_api.MODEL_ID: claude_api.PRICES}
# How many times Claude may reply to one question. Each reply can call tools.
MAX_TURNS = 8
# For one reply, the model's thinking included.
MAX_OUTPUT_TOKENS = 16_000


class RunStopped(Exception):
    """The run can't go on. The message says why."""


class Assistant:
    """Claude, with a club's connector attached and `instructions` as its whole system prompt."""

    def __init__(self, claude: ClaudeApiClient, connector: ConnectorClient, *, model: str,
                 instructions: str, budget: Budget) -> None:
        self._claude = claude
        self._connector = connector
        self._budget = budget
        # As an MCP client passes them on. Claude is never sent a tool's output schema.
        self.tools = [{"name": tool["name"], "description": tool["description"],
                       "input_schema": tool["inputSchema"]} for tool in connector.list_tools()]
        self._tool_names = {tool["name"] for tool in self.tools}
        self._request = {"model": model, "system": instructions, "tools": self.tools,
                         "max_tokens": MAX_OUTPUT_TOKENS, "inference_geo": "global"}

    def ask(self, question: Question) -> RecordedAnswer:
        """The answer to `question`, in a new conversation. It holds all that Claude wrote, before
        and between tool calls too, since that's what a reader sees."""
        messages: list[dict[str, Any]] = [{"role": "user", "content": question.text}]
        texts: list[str] = []
        calls: list[RecordedCall] = []
        unfinished = f"it reached the limit of {MAX_TURNS} turns"
        for turn in range(1, MAX_TURNS + 1):
            reply = self._reply_to(messages)
            texts += [block.text for block in reply.content if block.type == "text"]
            uses = [block for block in reply.content if block.type == "tool_use"]
            if reply.stop_reason != "tool_use" or not uses:
                unfinished = _why_unfinished(reply)
                break
            if turn == MAX_TURNS:
                break
            made = [self._call(use.name, use.input) for use in uses]
            calls += made
            # The thinking has to go back as it came.
            messages += [
                {"role": "assistant", "content": [block.to_dict() for block in reply.content]},
                {"role": "user", "content": [
                    {"type": "tool_result", "tool_use_id": use.id, "content": call.text,
                     "is_error": call.is_error} for use, call in zip(uses, made)]}]
        return RecordedAnswer(question=question, text="\n\n".join(texts), calls=calls,
                              unfinished=unfinished)

    def _reply_to(self, messages: list[dict[str, Any]]) -> anthropic.types.Message:
        request = self._request | {"messages": messages}
        # More than the reply can cost: every byte sent a token of its own, and the longest reply.
        sent = len(json.dumps(request, ensure_ascii=False).encode()) + OVERHEAD_TOKENS
        most = self._budget.prices.cost(sent, MAX_OUTPUT_TOKENS)
        if not self._budget.covers(most):
            raise RunStopped(f"The next reply could cost up to ${most:.2f}, which could pass the "
                             f"cost limit of ${self._budget.max_usd:.2f}.")
        try:
            reply = self._claude.send(request)
        except ModelUnavailable as error:
            raise RunStopped(f"The model couldn't be called. {error}") from None
        self._budget.record(reply.usage.input_tokens, reply.usage.output_tokens)
        return reply

    def _call(self, name: str, arguments: dict[str, Any]) -> RecordedCall:
        if name in self._tool_names:
            try:
                result = self._connector.call_tool(name, arguments)
            except ConnectorError as error:
                raise RunStopped(f"The connector stopped answering. {error}") from None
        else:
            result = ToolResult(f"There's no tool named {name}.", None, True)
        return RecordedCall(tool=name, arguments=arguments, text=result.text,
                            is_error=result.is_error)


def _why_unfinished(last: anthropic.types.Message) -> str | None:
    if last.stop_reason != "end_turn":
        return f"Claude stopped with {last.stop_reason}"
    if not any(block.type == "text" and block.text.strip() for block in last.content):
        return "Claude ended without an answer"
    return None


def ask_all(run: RecordedRun, questions: Sequence[Question],
            ask: Callable[[Question], RecordedAnswer], *,
            save: Callable[[RecordedRun], None]) -> RecordedRun:
    """`run` with an answer to each of `questions`, or to those asked before it had to stop. It's
    saved after each answer, so nothing paid for is lost."""
    for question in questions:
        try:
            answer = ask(question)
        except (RunStopped, KeyboardInterrupt) as stopped:
            run = run.model_copy(update={"stopped": str(stopped) or "It was interrupted."})
            break
        answers = [*run.answers, answer]
        # Until the last answer, the file is of a run that stopped.
        run = run.model_copy(update={"answers": answers, "stopped": None if len(answers) == len(
            questions) else "It was cut off."})
        save(run)
    if run.answers:
        save(run)
    return run
