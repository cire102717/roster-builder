"""The shapes of the snapshot and its provenance manifest. These models are the
single source of truth for both."""

from typing import Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict


class StrictModel(BaseModel):
    """A model for a written file: an unknown key is an error, never a silent extra."""

    model_config = ConfigDict(
        # Only derived fields ship (ADR-0005), so an unknown key is an error, and the
        # generated schema says so with additionalProperties: false.
        extra="forbid",
        # The schema describes the written file, so fields with defaults are required.
        json_schema_serialization_defaults_required=True,
    )


class SeasonLine(StrictModel):
    season: int
    g: int
    pa: int
    ab: int
    r: int
    h: int
    doubles: int
    triples: int
    hr: int
    rbi: int
    sb: int
    cs: int
    bb: int
    so: int
    ibb: int
    hbp: int
    sh: int
    sf: int
    gidp: int


class Hitter(StrictModel):
    lahman_id: str
    mlbam_id: int
    name: str
    seasons: list[SeasonLine]


class Snapshot(StrictModel):
    # Bump on every breaking change to the snapshot's shape. Being a literal, it
    # appears in the JSON Schema, so a snapshot of another version fails validation.
    schema_version: Literal[2] = 2
    built_at: AwareDatetime
    season: int
    hitters: list[Hitter]


# Why a hitter couldn't be linked: Lahman has no Baseball-Reference ID for them, the
# register doesn't have their Baseball-Reference ID, or it has them with no MLBAM ID.
UnmatchedReason = Literal["no_bbref_id", "not_in_register", "no_mlbam_id"]


class UnmatchedPlayer(StrictModel):
    """A hitter whose IDs couldn't be linked across sources, so the snapshot leaves them out."""

    lahman_id: str
    name: str
    reason: UnmatchedReason


class Manifest(StrictModel):
    """The provenance manifest written beside the snapshot."""

    built_at: AwareDatetime
    # The git commit the pipeline was built from, suffixed -dirty if pipeline/ had
    # uncommitted changes.
    pipeline_sha: str
    snapshot_schema_version: int
    # The SHA-256 of every source file the build read, by path under the sources directory.
    source_sha256: dict[str, str]
    unmatched: list[UnmatchedPlayer]


def snapshot_schema() -> dict:
    """The JSON Schema for the written snapshot, generated from the models above."""
    return Snapshot.model_json_schema(mode="serialization")
