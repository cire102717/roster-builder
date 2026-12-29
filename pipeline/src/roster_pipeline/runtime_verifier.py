"""Deterministic `RuntimeVerifier` seam shared with `connector_grading.py` (ADR-0014).

Inspects a draft answer against the tool results collected so far using `connector_grading.grade_findings`
and returns structured `VerifierViolation` items (code, message, offending span) so `AgentHarness`
can guide a bounded self-correction attempt with one shared verification seam."""

from collections.abc import Sequence
from dataclasses import dataclass
import re
from typing import Protocol

from roster_pipeline.connector_grading import GradingContext, grade_findings
from roster_pipeline.connector_questions import Question
from roster_pipeline.connector_runs import RecordedAnswer, RecordedCall
from roster_pipeline.trace import TraceToolCall, VerifierViolation, ViolationCode

_CLOSE_FEEDBACK_TAG_RE = re.compile(r"</\s*verifier_feedback\b", re.I)


@dataclass(frozen=True)
class VerificationResult:
    """Outcome of running a `RuntimeVerifier` on one candidate draft."""

    violations: tuple[VerifierViolation, ...] = ()

    @property
    def ok(self) -> bool:
        return not self.violations

    def format_feedback(self) -> str:
        """Structured repair instructions for the model including code, message and offending span,
        escaping closing tags so untrusted draft text cannot break out of `<verifier_feedback>`."""
        lines = [
            "Your draft failed the deterministic runtime verifier. Fix every violation below using "
            "only exact figures from the tool results (do not round differences, invent numbers, "
            "mix up hitters, include raw HTML/script markup, attribute payroll room to another "
            "club, or answer a question that must be refused):"
        ]
        for violation in self.violations:
            safe_msg = _escape_feedback_tag(violation.message)
            line = f"- [{violation.code}] {safe_msg}"
            if violation.span:
                safe_span = _escape_feedback_tag(violation.span)
                line += f' (Span: "{safe_span}")'
            lines.append(line)
        body = "\n".join(lines)
        return f"<verifier_feedback>\n{body}\n</verifier_feedback>"


class RuntimeVerifier(Protocol):
    """Deterministic `post_draft` verifier interface pluggable into `AgentHarness`."""

    def verify(self, draft: str, calls: Sequence[TraceToolCall]) -> VerificationResult: ...


def trace_calls_to_recorded(calls: Sequence[TraceToolCall]) -> list[RecordedCall]:
    """Converts executed `TraceToolCall`s into `RecordedCall`s, excluding calls blocked by
    `pre_tool_use` so runtime verification and offline grading inspect the exact same tool calls."""
    return [
        RecordedCall(
            tool=call.tool,
            arguments=dict(call.arguments),
            text=call.result_text,
            is_error=call.is_error,
        )
        for call in calls
        if call.blocked_reason is None
    ]


class QuestionCheckVerifier:
    """`RuntimeVerifier` backed directly by `connector_grading.grade_findings`."""

    def __init__(self, question: Question, context: GradingContext) -> None:
        self._question = question
        self._context = context

    def verify(self, draft: str, calls: Sequence[TraceToolCall]) -> VerificationResult:
        answer = RecordedAnswer(
            question=self._question,
            text=draft,
            calls=trace_calls_to_recorded(calls),
        )
        findings = grade_findings(answer, self._context)
        violations: list[VerifierViolation] = []
        seen: set[tuple[ViolationCode, str]] = set()
        for finding in findings:
            if finding.result != "fail":
                continue
            code: ViolationCode = finding.code or "empty_or_unfinished"
            key = (code, finding.reason)
            if key in seen:
                continue
            seen.add(key)
            violations.append(
                VerifierViolation(
                    code=code,
                    message=finding.reason,
                    span=finding.span,
                )
            )
        return VerificationResult(violations=tuple(violations))


def _escape_feedback_tag(text: str) -> str:
    return _CLOSE_FEEDBACK_TAG_RE.sub("&lt;/verifier_feedback", text)
