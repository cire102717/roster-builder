"""Asks a model the question check's questions with a club's connector attached, and records each
answer with the tool results it rests on (ADR-0013, ADR-0015). It costs money, so only a person
starts it."""

from collections.abc import Callable, Sequence
from typing import Any

from roster_pipeline.brief_client import ModelUnavailable
from roster_pipeline.brief_cost import Budget
from roster_pipeline.connector_client import ConnectorClient, ConnectorError, ToolResult
from roster_pipeline.connector_questions import Question
from roster_pipeline.connector_runs import RecordedAnswer, RecordedCall, RecordedRun
from roster_pipeline.model_runner import (
    BudgetExceeded,
    Message,
    ModelRunner,
    ModelTurn,
    ToolOutput,
    ToolResultsMessage,
    ToolSpec,
    TurnRequest,
    UserMessage,
)

# How many times the model may reply to one question. Each reply can call tools.
MAX_TURNS = 8
# For one reply, the model's reasoning/thinking included.
MAX_OUTPUT_TOKENS = 16_000


class RunStopped(Exception):
    """The run can't go on. The message says why."""


class Assistant:
    """Any `ModelRunner` with a club's connector attached and `instructions` as its whole system
    prompt."""

    def __init__(self, runner: ModelRunner, connector: ConnectorClient, *,
                 instructions: str, budget: Budget) -> None:
        self._runner = runner
        self._connector = connector
        self._instructions = instructions
        self._budget = budget
        # As an MCP client passes them on. The model is never sent a tool's output schema.
        self.tools = [{"name": tool["name"], "description": tool["description"],
                       "input_schema": tool["inputSchema"]} for tool in connector.list_tools()]
        self._tool_specs = tuple(
            ToolSpec(name=tool["name"], description=tool["description"],
                     input_schema=tool["input_schema"])
            for tool in self.tools
        )
        self._tool_names = {tool.name for tool in self._tool_specs}

    def ask(self, question: Question) -> RecordedAnswer:
        """The answer to `question`, in a new conversation. It holds all that the model wrote,
        before and between tool calls too, since that's what a reader sees."""
        messages: list[Message] = [UserMessage(question.text)]
        texts: list[str] = []
        calls: list[RecordedCall] = []
        unfinished = f"it reached the limit of {MAX_TURNS} turns"
        for turn_number in range(1, MAX_TURNS + 1):
            reply = self._reply_to(messages)
            if reply.text:
                texts.append(reply.text)
            if reply.stop_reason != "tool_use" or not reply.tool_calls:
                unfinished = _why_unfinished(reply)
                break
            if turn_number == MAX_TURNS:
                break
            made = [self._call(call.name, call.arguments) for call in reply.tool_calls]
            calls += made
            messages += [
                reply.assistant_message,
                ToolResultsMessage(
                    outputs=tuple(
                        ToolOutput(call_id=call.id, content=result.text, is_error=result.is_error)
                        for call, result in zip(reply.tool_calls, made)
                    )
                ),
            ]
        return RecordedAnswer(question=question, text="\n\n".join(texts), calls=calls,
                              unfinished=unfinished)

    def _reply_to(self, messages: Sequence[Message]) -> ModelTurn:
        request = TurnRequest(
            instructions=self._instructions,
            messages=tuple(messages),
            tools=self._tool_specs,
            max_output_tokens=MAX_OUTPUT_TOKENS,
        )
        try:
            return self._runner.run(request, budget=self._budget)
        except BudgetExceeded as error:
            raise RunStopped(str(error)) from None
        except ModelUnavailable as error:
            raise RunStopped(f"The model couldn't be called. {error}") from None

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


def _why_unfinished(last: ModelTurn) -> str | None:
    if last.stop_reason != "end_turn":
        reason = last.raw_stop_reason if last.stop_reason == "other" else last.stop_reason
        return f"The model stopped with {reason}"
    if not last.text.strip():
        return "The model ended without an answer"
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
