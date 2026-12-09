"""Seam 2: the committed snapshot and its schema."""

import json
from pathlib import Path

from jsonschema import Draft202012Validator
from roster_pipeline import snapshot_schema

DATA = Path(__file__).resolve().parents[2] / "data"


def test_the_committed_snapshot_validates_against_the_committed_schema():
    snapshot = json.loads((DATA / "snapshot.json").read_text())
    schema = json.loads((DATA / "snapshot.schema.json").read_text())

    errors = [e.message for e in Draft202012Validator(schema).iter_errors(snapshot)]

    assert errors == []


def test_the_committed_schema_matches_what_the_models_generate():
    committed = json.loads((DATA / "snapshot.schema.json").read_text())

    assert committed == snapshot_schema()
