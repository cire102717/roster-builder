"""Writes a club's Briefs file (`data/clubs/<ABBR>/briefs.json`, ADR-0007): plans which targets
need a Brief, then writes them one at a time within a budget, saving after each."""

from collections.abc import Callable, Iterable, Iterator, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
import json
import os
from pathlib import Path
import textwrap

from roster_pipeline.brief_client import (
    PROMPT_VERSION,
    BriefModelClient,
    ModelResponse,
    ModelUnavailable,
    produce_brief,
)
from roster_pipeline.brief_cost import Budget
from roster_pipeline.brief_models import (
    BRIEF_SCHEMA_VERSION,
    BlockedBrief,
    BriefRunStats,
    Briefs,
    PublishedBrief,
)
from roster_pipeline.facts import FactSheet, build_fact_sheet
from roster_pipeline.models import ClubProfile, Pool, Snapshot


class BriefWriter:
    """Writes Briefs through `client` until `budget` could run out or the model can't be called.
    `stopped` then says why. It is itself a `BriefModelClient`, so every reply is counted, even if
    the retry after it fails. `progress` is told how each Brief went, and why one is retried."""

    def __init__(self, client: BriefModelClient, *, other_club_names: Sequence[str],
                 budget: Budget, progress: Callable[[str], None] = lambda line: None) -> None:
        self.model_id = client.model_id
        self.budget = budget
        self.stopped: str | None = None
        self._client = client
        self._other_club_names = other_club_names
        self._progress = progress

    def generate(self, fact_sheet: FactSheet, *,
                 retry_feedback: Sequence[str] | None = None) -> ModelResponse:
        if retry_feedback:
            # Feedback can quote the model, so nothing in it may control the terminal.
            first = "".join(c if c.isprintable() else " " for c in retry_feedback[0])
            more = len(retry_feedback) - 1
            why = textwrap.shorten(first, 160) + (f" (and {more} more)" if more else "")
            self._progress(f"{fact_sheet.player_name}: trying again, because {why}")
        response = self._client.generate(fact_sheet, retry_feedback=retry_feedback)
        if response.raw_error:
            self._progress(f"{fact_sheet.player_name}: the model {response.raw_error}")
        self.budget.record(response.input_tokens, response.output_tokens)
        return response

    def write(self, sheets: Iterable[FactSheet]) -> Iterator[PublishedBrief | BlockedBrief]:
        for sheet in sheets:
            if not self.budget.allows(sheet):
                self.stopped = self.budget.stop_message(sheet)
                return
            try:
                brief = produce_brief(sheet, self, other_club_names=self._other_club_names)
            except ModelUnavailable as error:
                self.stopped = f"The model couldn't be called. {error}"
                return
            self._progress(f"{brief.name}: {brief.status} on attempt {brief.attempts} "
                           f"(${self.budget.spent:.2f} so far)")
            yield brief


@dataclass(frozen=True)
class BriefPlan:
    """What a run would do for a club's targets."""

    club: str
    snapshot_built_at: datetime
    model_id: str
    previous: Briefs | None
    # Briefs on file whose inputs haven't changed, blocked ones included.
    current: list[PublishedBrief | BlockedBrief]
    # Targets to write a Brief for in this run, and how many more --max-briefs leaves for later.
    pending: list[FactSheet]
    left_out: int


@dataclass(frozen=True)
class BriefRun:
    """How a run ended. `stopped` says why it ended early, if it did."""

    generated: int
    stats: BriefRunStats
    stopped: str | None


def read_briefs(path: Path) -> Briefs | None:
    """The Briefs file at `path`, or None if there isn't one or it has another schema version."""
    if not path.exists():
        return None
    raw = path.read_text(encoding="utf-8")
    if json.loads(raw).get("schema_version") != BRIEF_SCHEMA_VERSION:
        return None
    return Briefs.model_validate_json(raw)


def plan_briefs(snapshot: Snapshot, club: ClubProfile, pool: Pool, *, model_id: str,
                previous: Briefs | None, max_briefs: int | None = None) -> BriefPlan:
    """Splits the pool's targets into those whose Brief on file is current and those that need
    one. A Brief on file that is neither (its inputs changed, or its hitter left the pool) is
    dropped, because the file describes one prompt and model and the latest facts."""
    on_file = {brief.input_hash: brief for brief in previous.briefs} if previous else {}
    current, pending = [], []
    for target in pool.targets:
        sheet = build_fact_sheet(snapshot, club, pool, target)
        input_hash = sheet.canonical_hash(prompt_version=PROMPT_VERSION,
                                          schema_version=BRIEF_SCHEMA_VERSION, model_id=model_id)
        if brief := on_file.get(input_hash):
            current.append(brief)
        else:
            pending.append(sheet)
    chosen = pending[:max_briefs]
    return BriefPlan(club=club.abbreviation, snapshot_built_at=snapshot.built_at,
                     model_id=model_id, previous=previous, current=current, pending=chosen,
                     left_out=len(pending) - len(chosen))


def generate_briefs(plan: BriefPlan, client: BriefModelClient, *, budget: Budget,
                    other_club_names: Sequence[str], path: Path,
                    progress: Callable[[str], None] = lambda line: None) -> BriefRun:
    """Writes the planned Briefs, saving the file at `path` after each, so whatever stops the run
    keeps the Briefs already finished."""
    briefs = list(plan.current)
    writer = BriefWriter(client, other_club_names=other_club_names, budget=budget,
                         progress=progress)
    for brief in writer.write(plan.pending):
        briefs.append(brief)
        _save(plan, briefs, path)
    generated = len(briefs) - len(plan.current)
    # With no Brief left to write, the file can still name an older snapshot or a hitter who left
    # the pool.
    if not plan.pending and plan.previous and (
        len(briefs) < len(plan.previous.briefs)
        or plan.previous.snapshot_built_at != plan.snapshot_built_at
    ):
        _save(plan, briefs, path)
    return BriefRun(generated=generated, stats=BriefRunStats.of(briefs), stopped=writer.stopped)


def _save(plan: BriefPlan, briefs: Sequence[PublishedBrief | BlockedBrief], path: Path) -> None:
    contents = Briefs(
        club=plan.club,
        generated_at=datetime.now(UTC).replace(microsecond=0),
        snapshot_built_at=plan.snapshot_built_at,
        prompt_version=PROMPT_VERSION,
        model_id=plan.model_id,
        stats=BriefRunStats.of(briefs),
        briefs=sorted(briefs, key=lambda brief: brief.mlbam_id),
    )
    # Replaced in one step, so stopping mid-write can't lose Briefs already paid for.
    partial = path.with_name(f".{path.name}.partial")
    partial.write_text(contents.model_dump_json(indent=2) + "\n", encoding="utf-8")
    os.replace(partial, path)
