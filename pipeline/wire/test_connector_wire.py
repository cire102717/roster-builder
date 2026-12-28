"""Sends each question's expected calls to every club's real connector, and grades each club's
recorded run again, without a model.

CI's Bundle scan job runs this on the builds it has just made with the connector on. It's outside
`tests/` because it needs those builds: without one, it fails rather than skips."""

from collections.abc import Iterator
from contextlib import contextmanager
import os
from pathlib import Path
import socket
import subprocess
import time
import warnings

import pytest

from roster_pipeline.clubs import briefs_file, read_clubs, read_pool
from roster_pipeline.connector_calls import differences
from roster_pipeline.connector_client import ConnectorClient, ConnectorError
from roster_pipeline.connector_grading import format_run, grade_run
from roster_pipeline.connector_questions import TOOLS, ClubData, generate_questions
from roster_pipeline.connector_runs import data_mark, marks_of, read_run, run_file, whats_stale
from roster_pipeline.generate import read_briefs
from roster_pipeline.models import Snapshot

REPO = Path(__file__).resolve().parents[2]
DATA = REPO / "data"
BUILDS = REPO / "app" / "briefs-on" / "builds"
SECONDS_TO_START = 30

SNAPSHOT = Snapshot.model_validate_json((DATA / "snapshot.json").read_text())
CLUBS = {club.abbreviation: ClubData(club, read_pool(DATA, club.abbreviation),
                                     read_briefs(briefs_file(DATA, club.abbreviation)))
         for club in read_clubs(DATA / "clubs")}


@contextmanager
def serving(abbreviation: str) -> Iterator[str]:
    """The club's build, served on this machine. Gives its URL."""
    entry = BUILDS / abbreviation / "server" / "index.mjs"
    assert entry.exists(), f"There's no build at {entry}. pipeline/README.md says how to make it."
    with socket.socket() as free:
        free.bind(("", 0))
        port = free.getsockname()[1]
    # Only what it needs to start, so it can't lean on a variable set on this machine.
    server = subprocess.Popen(["node", entry],
                              env={"PATH": os.environ["PATH"], "PORT": str(port)})
    try:
        deadline = time.monotonic() + SECONDS_TO_START
        while True:
            assert server.poll() is None, f"{abbreviation}'s build stopped as it started."
            try:
                socket.create_connection(("localhost", port), timeout=1).close()
                break
            except OSError:
                assert time.monotonic() < deadline, f"{abbreviation}'s build didn't start."
                time.sleep(0.1)
        yield f"http://localhost:{port}"
    finally:
        server.terminate()
        server.wait()


@pytest.fixture(scope="module", params=CLUBS)
def site(request: pytest.FixtureRequest) -> Iterator[tuple[str, str]]:
    """A club's abbreviation, and the URL its build is served at."""
    with serving(request.param) as url:
        yield request.param, url


def test_the_connector_has_its_five_tools_and_instructions(site):
    abbreviation, url = site
    client = ConnectorClient(url, CLUBS[abbreviation].club)

    assert {tool["name"] for tool in client.list_tools()} == set(TOOLS)
    assert CLUBS[abbreviation].club.name in client.instructions


def test_the_client_stops_at_another_clubs_connector(site):
    abbreviation, url = site
    for other, data in CLUBS.items():
        if other != abbreviation:
            with pytest.raises(ConnectorError, match=data.club.name):
                ConnectorClient(url, data.club)


def test_every_expected_call_gets_the_answer_expected(site):
    abbreviation, url = site
    data = CLUBS[abbreviation]
    others = [other for other in CLUBS.values() if other is not data]
    client = ConnectorClient(url, data.club)
    calls = [(question.id, call)
             for question in generate_questions(SNAPSHOT, data, others).questions
             for call in question.calls]

    wrong = [f"{id}: {difference}" for id, call in calls
             for difference in differences(call, client.call_tool(call.tool, call.arguments))]

    assert calls
    assert not wrong, "\n".join(wrong)


def test_a_recorded_run_still_passes(site):
    """It's graded against the results saved in it. One gone stale is only warned about."""
    abbreviation, url = site
    path = run_file(DATA, abbreviation)
    if not path.exists():
        pytest.skip(f"{abbreviation} has no recorded run")
    data = CLUBS[abbreviation]
    others = [other for other in CLUBS.values() if other is not data]
    client = ConnectorClient(url, data.club)
    run = read_run(path)

    stale = whats_stale(run, generate_questions(SNAPSHOT, data, others),
                        data_mark(DATA, abbreviation),
                        marks_of(client))
    if stale:
        warnings.warn(f"{abbreviation}'s recorded run is stale: {'; '.join(stale)}.")
    graded = grade_run(run)

    assert run.club == abbreviation
    assert graded.result == "pass", format_run(run, graded, stale)
