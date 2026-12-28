"""Compares what a connector's tool gave back with what a question expects of the call: the
hitters, the counts and why it refused. No figure on the board is checked here (ADR-0013)."""

from collections.abc import Iterable
import re
from typing import Any

from roster_pipeline.connector_client import ConnectorClient, ToolResult
from roster_pipeline.connector_questions import ErrorType, ExpectedCall, Question, Tool

# The connector's own wording for each refusal (`app/src/connector/`, and `NO_CONTRACT` in
# `app/src/contract-text.ts`).
_ERROR_WORDING: dict[ErrorType, str] = {
    "unknown hitter": r"has no hitter for ",
    "shared name": r" matches \d+ hitters on ",
    "no contract": r"^No contract on file for ",
    "not a target": r" isn't one of the club's targets",
    "outside the limits": r"^The board doesn't accept that value",
}


def unexpected_results(connector: ConnectorClient, questions: Iterable[Question]) -> list[str]:
    """How the connector's results for the questions' expected calls differ from what's expected, a
    line for each. Any means it isn't serving the data the questions were written from."""
    return [f"[{question.id}] {difference}" for question in questions for call in question.calls
            for difference in differences(call, connector.call_tool(call.tool, call.arguments))]


def differences(call: ExpectedCall, result: ToolResult) -> list[str]:
    """How `result` differs from what `call` expects, a line for each. Empty if it doesn't."""
    if result.is_error:
        error = _error_type(result.text)
        if error is None or error != call.error:
            return [f"Expected {call.error or 'an answer'}, but got {error or 'an error'}: "
                    f"{result.text}"]
        if error == "outside the limits":
            # It's about the value asked for, and names nobody.
            return []
        if error == "shared name":
            # The one refusal that gives IDs. Their order says nothing.
            listed = sorted(int(id) for id in re.findall(r"MLBAM ID (\d+)", result.text))
            return _unequal("hitters", sorted(call.hitter_ids), listed)
        named = call.arguments["hitter"]
        return [] if named in result.text else [
            f"Expected {error} for {named}, but got: {result.text}"]
    if call.error:
        return [f"Expected the error {call.error!r}, but got an answer: {result.text}"]
    assert result.data is not None
    return [*_unequal("hitters", list(call.hitter_ids), _hitter_ids(call.tool, result.data)),
            *_unequal("counts", dict(call.counts), _counts(call.tool, result.data))]


def _unequal(what: str, expected: Any, got: Any) -> list[str]:
    return [] if expected == got else [f"Expected {what} {expected}, but got {got}."]


def _error_type(text: str) -> ErrorType | None:
    return next((error for error, wording in _ERROR_WORDING.items() if re.search(wording, text)),
                None)


def _hitter_ids(tool: Tool, data: dict[str, Any]) -> list[int]:
    match tool:
        case "find_hitters":
            return [hitter["mlbam_id"] for hitter in data["hitters"]]
        case "compare_hitters":
            return [each["hitter"]["mlbam_id"] for each in data["hitters"]]
        case "look_up_hitter" | "get_brief":
            return [data["hitter"]["mlbam_id"]]
        case "show_club_needs":
            # It gives a few hitters at each need, and questions expect only the counts.
            return []


def _counts(tool: Tool, data: dict[str, Any]) -> dict[str, int]:
    match tool:
        case "find_hitters":
            return {"matched": data["matched"]}
        case "show_club_needs":
            return {"positional needs": len(data["needs"])} | {
                f"upgrades at {need['position']}": need["upgrades"] for need in data["needs"]}
        case _:
            return {}
