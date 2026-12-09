"""Seam 2: the committed snapshot, its schema and its provenance manifest."""

import json
import re
from pathlib import Path

from jsonschema import Draft202012Validator
from roster_pipeline import Manifest, snapshot_schema

DATA = Path(__file__).resolve().parents[2] / "data"


def test_the_committed_snapshot_validates_against_the_committed_schema():
    snapshot = json.loads((DATA / "snapshot.json").read_text())
    schema = json.loads((DATA / "snapshot.schema.json").read_text())

    errors = [e.message for e in Draft202012Validator(schema).iter_errors(snapshot)]

    assert errors == []


def test_the_committed_schema_matches_what_the_models_generate():
    committed = json.loads((DATA / "snapshot.schema.json").read_text())

    assert committed == snapshot_schema()


def test_the_committed_manifest_is_a_valid_manifest():
    Manifest.model_validate_json((DATA / "manifest.json").read_text())


def test_the_committed_manifest_describes_the_committed_snapshot():
    snapshot = json.loads((DATA / "snapshot.json").read_text())
    manifest = json.loads((DATA / "manifest.json").read_text())

    assert (manifest["snapshot_schema_version"], manifest["built_at"]) == (
        snapshot["schema_version"], snapshot["built_at"],
    )


def test_the_committed_snapshot_was_built_from_committed_pipeline_code():
    # A -dirty commit can't be traced: the code that built the snapshot was never committed.
    manifest = json.loads((DATA / "manifest.json").read_text())

    assert re.fullmatch(r"[0-9a-f]{40}", manifest["pipeline_sha"]), manifest["pipeline_sha"]
