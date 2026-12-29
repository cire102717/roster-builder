"""A recorded run of the question check: one club's questions, what the assistant was told and
answered, and the tool results each answer rests on (ADR-0013). It holds all that grading needs."""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
import hashlib
import json
from pathlib import Path
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict

from roster_pipeline.connector_client import ConnectorClient, ToolResult
from roster_pipeline.build import SNAPSHOT_FILE
from roster_pipeline.clubs import CLUBS_FOLDER
from roster_pipeline.connector_questions import Question, QuestionSet

# The model a release run asks. Briefs are written by another (`claude_api.py`).
DEFAULT_MODEL = "claude-opus-5-6"


class _Recorded(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class RecordedCall(_Recorded):
    """A tool call the assistant made, and what the assistant read back."""

    tool: str
    arguments: dict[str, Any]
    # The answer as JSON, or the error's message.
    text: str
    is_error: bool

    @property
    def result(self) -> ToolResult:
        return ToolResult(self.text, None if self.is_error else json.loads(self.text),
                          self.is_error)


class Ruling(_Recorded):
    """What a person decided about an answer that needs review."""

    result: Literal["pass", "fail"]
    note: str
    # Why it needed review. The ruling says nothing about any other reason.
    reasons: tuple[str, ...]


class RecordedAnswer(_Recorded):
    """The assistant's answer to one question."""

    question: Question
    text: str
    calls: list[RecordedCall]
    # Why there's no whole answer, or None if there is one.
    unfinished: str | None = None
    ruling: Ruling | None = None
    verifier_catches: int = 0
    verifier_recovered: bool = False


class RecordedRun(_Recorded):
    """A club's questions, each with its answer, and marks of what the run tested."""

    # The club's abbreviation.
    club: str
    club_name: str
    model: str
    # Each changes when what it marks does: see `data_mark` and `connector_marks`.
    data: str
    # The connector's instructions, which the assistant was given unless there's an override, and
    # the tools as it was given them. Its answers can rest on both.
    instructions_text: str
    tools_given: list[dict[str, Any]]
    # Marks of the connector's own, whatever the model was given.
    instructions: str
    tools: str
    # The name of every hitter on the board, so a number given to one no tool gave can be told.
    hitters: list[str]
    # Whether the connector was on this machine.
    local: bool
    # Whether the run used the verifier-gated agent harness (`--verified`, ADR-0014).
    verified: bool = False
    # The instructions the model was given in place of the connector's, if it was.
    instructions_override: str | None = None
    # Why the run ended before its last question, if it did.
    stopped: str | None = None
    answers: list[RecordedAnswer]

    @property
    def questions(self) -> list[Question]:
        return [answer.question for answer in self.answers]


@dataclass(frozen=True)
class ConnectorMarks:
    """Marks of a connector's instructions and of its tools, as an assistant is given them."""

    instructions: str
    tools: str


def run_file(data_dir: Path, abbreviation: str) -> Path:
    """Where the club's last passing run is kept."""
    return data_dir / "fixtures" / f"question-check-{abbreviation.lower()}.json"


def read_run(path: Path) -> RecordedRun:
    return RecordedRun.model_validate_json(path.read_text())


def write_run(run: RecordedRun, path: Path) -> None:
    """Writes `run` whole or not at all, so a run that's cut off can't spoil the file."""
    partial = path.with_name(f"{path.name}.tmp")
    partial.write_text(run.model_dump_json(indent=2) + "\n")
    partial.replace(path)


def connector_marks(instructions: str, tools: Sequence[Mapping[str, Any]]) -> ConnectorMarks:
    return ConnectorMarks(_mark(instructions.encode()),
                          _mark(json.dumps(tools, sort_keys=True).encode()))


def marks_of(client: ConnectorClient) -> ConnectorMarks:
    return connector_marks(client.instructions, client.list_tools())


def data_mark(data_dir: Path, abbreviation: str) -> str:
    """A mark of the committed files the club's connector answers from."""
    club = data_dir / CLUBS_FOLDER / abbreviation
    files = (data_dir / SNAPSHOT_FILE, club / "club.json", club / "pool.json", club / "briefs.json")
    return _mark("\n".join(_mark(file.read_bytes()) if file.exists() else "none"
                           for file in files).encode())


def _mark(content: bytes) -> str:
    return hashlib.sha256(content).hexdigest()


def why_it_never_counts(run: RecordedRun) -> list[str]:
    """What about the way `run` was made keeps it from approving a release, a line for each."""
    reasons = {f"it stopped early: {run.stopped}": run.stopped is not None,
               "it didn't use a local build": not run.local,
               "it used the runtime verifier": run.verified,
               "it gave the model other instructions": run.instructions_override is not None,
               "it asks a question more than once": len(_asked(run)) != len(run.answers)}
    return [reason for reason, applies in reasons.items() if applies]


def _asked(run: RecordedRun) -> list[Question]:
    """Each question once, in the order they were first asked."""
    return list({question.id: question for question in run.questions}.values())


def whats_stale(run: RecordedRun, made: QuestionSet, data: str,
                connector: ConnectorMarks | None) -> list[str]:
    """What has changed since `run`, a line for each. Any of them stops it counting for a release.
    `made` and `data` are today's. Without `connector`, whether it changed isn't known."""
    asked, today = _asked(run), list(made.questions)
    if run.stopped is not None:
        # It never got to the rest.
        today = today[:len(asked)]
    changed = {"the data has changed": run.data != data,
               "the questions have changed": asked != today,
               f"the model was {run.model}, and the default is {DEFAULT_MODEL}":
                   run.model != DEFAULT_MODEL}
    if connector is not None:
        changed |= {"the connector's instructions have changed":
                        run.instructions != connector.instructions,
                    "the connector's tools have changed": run.tools != connector.tools}
    return [what for what, has_changed in changed.items() if has_changed]
