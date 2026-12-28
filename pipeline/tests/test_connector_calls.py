"""Whether a connector's answer to an expected call is the one expected (`connector_calls.py`)."""

import json
from typing import Any

import pytest

from roster_pipeline.connector_calls import differences
from roster_pipeline.connector_client import ToolResult
from roster_pipeline.connector_questions import ExpectedCall


def gave(**data: Any) -> ToolResult:
    return ToolResult(json.dumps(data), data, is_error=False)


def refused(text: str) -> ToolResult:
    return ToolResult(text, None, is_error=True)


def hitter(id: int) -> dict[str, Any]:
    return {"mlbam_id": id, "name": f"Hitter {id}"}


SEARCH = ExpectedCall("find_hitters", {}, (1, 2), {"matched": 30})
NO_ONE = ExpectedCall("find_hitters", {}, (), {"matched": 0})
LOOKUP = ExpectedCall("look_up_hitter", {}, (1,))
COMPARISON = ExpectedCall("compare_hitters", {}, (1, 2))
BRIEF = ExpectedCall("get_brief", {}, (1,))
NEEDS = ExpectedCall("show_club_needs", {}, counts={"positional needs": 1, "upgrades at C": 4})

UNKNOWN = ('The Seattle Mariners acquisition board has no hitter for "Paul Skenes". It covers '
           "hitters only, so it has no pitchers.")
SHARED = ('"Max Muncy" matches 2 hitters on the Seattle Mariners acquisition board. Ask which one '
          "is meant, then use their full name or MLBAM ID. They are: Max Muncy (3B, LAD, MLBAM ID "
          "1); Max Muncy (SS, ATH, MLBAM ID 2).")
NO_CONTRACT = ("No contract on file for Hitter 1: they aren't any club's target, so the board has "
               "no salary, payroll fit or value for them.")
NOT_A_TARGET = "Hitter 1 isn't one of the club's targets, and Briefs are written only for them."
OUTSIDE = ("The board doesn't accept that value, so there is no answer at it. Dollars per WAR "
           "(perWar), in millions of dollars, takes 1 to 50.")


def error(kind: Any, ids: tuple[int, ...] = (1,), named: str = "Hitter 1") -> ExpectedCall:
    return ExpectedCall("look_up_hitter", {"hitter": named}, ids, error=kind)


@pytest.mark.parametrize("call, result", [
    (SEARCH, gave(matched=30, hitters=[hitter(1), hitter(2)])),
    (NO_ONE, gave(matched=0, hitters=[])),
    (LOOKUP, gave(hitter=hitter(1))),
    (COMPARISON, gave(hitters=[{"hitter": hitter(1)}, {"hitter": hitter(2)}])),
    (BRIEF, gave(hitter=hitter(1))),
    (NEEDS, gave(needs=[{"position": "C", "upgrades": 4, "hitters": [hitter(1)]}])),
    (error("unknown hitter", (), "Paul Skenes"), refused(UNKNOWN)),
    (error("shared name", (2, 1)), refused(SHARED)),
    (error("no contract"), refused(NO_CONTRACT)),
    (error("not a target"), refused(NOT_A_TARGET)),
    (error("outside the limits"), refused(OUTSIDE))])
def test_the_expected_answer_has_no_differences(call, result):
    assert differences(call, result) == []


@pytest.mark.parametrize("call, result, said", [
    (SEARCH, gave(matched=30, hitters=[hitter(1), hitter(3)]), "[1, 3]"),
    # The order is part of the answer.
    (SEARCH, gave(matched=30, hitters=[hitter(2), hitter(1)]), "[2, 1]"),
    (SEARCH, gave(matched=31, hitters=[hitter(1), hitter(2)]), "31"),
    (NO_ONE, gave(matched=0, hitters=[hitter(1)]), "[1]"),
    (LOOKUP, gave(hitter=hitter(2)), "[2]"),
    (COMPARISON, gave(hitters=[{"hitter": hitter(1)}]), "[1]"),
    (BRIEF, gave(hitter=hitter(2)), "[2]"),
    (NEEDS, gave(needs=[{"position": "C", "upgrades": 3, "hitters": []}]), "3"),
    (NEEDS, gave(needs=[{"position": "C", "upgrades": 4, "hitters": []},
                        {"position": "SS", "upgrades": 1, "hitters": []}]), "SS"),
    (LOOKUP, refused(NO_CONTRACT), "no contract"),
    (error("no contract"), refused(OUTSIDE), "outside the limits"),
    (error("shared name", (1, 3)), refused(SHARED), "[1, 2]"),
    # A refusal about someone else.
    (error("unknown hitter", (), "Tarik Skubal"), refused(UNKNOWN), "Tarik Skubal"),
    (error("no contract", (2,), "Hitter 2"), refused(NO_CONTRACT), "Hitter 2"),
    (error("not a target", (2,), "Hitter 2"), refused(NOT_A_TARGET), "Hitter 2"),
    (error("no contract"), gave(hitter=hitter(1)), "no contract"),
    (error("no contract"), refused("Something went wrong on its side."), "went wrong")])
def test_any_other_answer_is_reported(call, result, said):
    assert said in " ".join(differences(call, result))
