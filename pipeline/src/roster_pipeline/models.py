"""The snapshot's shape. These models are the single source of truth for it."""

from typing import Literal

from pydantic import BaseModel, ConfigDict


class SnapshotModel(BaseModel):
    model_config = ConfigDict(
        # Only derived fields ship (ADR-0005), so an unknown key is an error, and the
        # generated schema says so with additionalProperties: false.
        extra="forbid",
        # The schema describes the written snapshot, so fields with defaults are required.
        json_schema_serialization_defaults_required=True,
    )


class SeasonLine(SnapshotModel):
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


class Hitter(SnapshotModel):
    lahman_id: str
    name: str
    seasons: list[SeasonLine]


class Snapshot(SnapshotModel):
    # Bump on every breaking change to the snapshot's shape. Being a literal, it
    # appears in the JSON Schema, so a snapshot of another version fails validation.
    schema_version: Literal[1] = 1
    season: int
    hitters: list[Hitter]


def snapshot_schema() -> dict:
    """The JSON Schema for the written snapshot, generated from the models above."""
    return Snapshot.model_json_schema(mode="serialization")
