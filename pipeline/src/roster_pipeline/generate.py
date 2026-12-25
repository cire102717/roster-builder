"""Writes a club's Briefs file (`data/clubs/<ABBR>/briefs.json`, ADR-0007): plans which targets
need a Brief, then writes them one at a time within a budget, saving after each."""

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
import json
import os
from pathlib import Path

from roster_pipeline.bedrock import Budget, ModelUnavailable
from roster_pipeline.brief_client import PROMPT_VERSION, BriefModelClient, produce_brief
from roster_pipeline.brief_models import (
    BRIEF_SCHEMA_VERSION,
    BlockedBrief,
    BriefRunStats,
    Briefs,
    PublishedBrief,
)
from roster_pipeline.facts import FactSheet, build_fact_sheet
from roster_pipeline.models import ClubProfile, Pool, Snapshot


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
    dropped, because the file describes one snapshot, prompt and model."""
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
                    other_club_names: Sequence[str], path: Path) -> BriefRun:
    """Writes the planned Briefs, saving the file at `path` after each, so whatever stops the run
    keeps the Briefs already finished."""
    briefs = list(plan.current)
    stopped = None
    generated = 0
    for sheet in plan.pending:
        if not budget.allows(sheet):
            stopped = budget.stop_message(sheet)
            break
        try:
            brief = produce_brief(sheet, client, other_club_names=other_club_names)
        except ModelUnavailable as error:
            stopped = f"The model couldn't be called. {error}"
            break
        budget.record(brief.input_tokens, brief.output_tokens)
        briefs.append(brief)
        generated += 1
        _save(plan, briefs, path)
    # With nothing new written, the file can still hold Briefs for hitters who left the pool.
    if generated == 0 and stopped is None and plan.previous and len(briefs) < len(plan.previous.briefs):
        _save(plan, briefs, path)
    return BriefRun(generated=generated, stats=BriefRunStats.of(briefs), stopped=stopped)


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
