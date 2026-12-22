"""Seam 1: the club profiles, as the pipeline reads them from the club folders in data/clubs."""

from pathlib import Path

import pytest
from jsonschema import Draft202012Validator
from pydantic import ValidationError
from roster_pipeline.clubs import PROFILE_FILE, read_clubs
from roster_pipeline.models import ClubProfile, club_profile_schema

from fake_club import FAKE_CLUB, SECOND_CLUB


def clubs_dir(tmp_path: Path, profiles: dict[str, ClubProfile]) -> Path:
    """A clubs directory holding each profile in a folder of the given name."""
    for folder, profile in profiles.items():
        (tmp_path / folder).mkdir()
        (tmp_path / folder / PROFILE_FILE).write_text(profile.model_dump_json())
    return tmp_path


def test_a_club_whose_profile_gives_another_abbreviation_than_its_folders_name_is_rejected(tmp_path):
    clubs = clubs_dir(tmp_path, {"BAY": FAKE_CLUB})

    with pytest.raises(ValueError, match="The club profile in BAY's folder gives its abbreviation "
                                         "as RIV. A club's folder is named by its abbreviation."):
        read_clubs(clubs)


def test_every_club_is_read_in_order_of_abbreviation(tmp_path):
    # The build works out every club's pool, and the refresh's diff summary has a section for
    # each, in this order.
    clubs = clubs_dir(tmp_path, {"RIV": FAKE_CLUB, "BAY": SECOND_CLUB})

    assert read_clubs(clubs) == [SECOND_CLUB, FAKE_CLUB]


def test_a_competitive_window_that_ends_before_it_starts_is_rejected():
    profile = FAKE_CLUB.model_dump(mode="json")
    profile["competitive_window"] |= {"first_season": 2031, "last_season": 2028}

    with pytest.raises(ValidationError, match="The competitive window ends in 2028, before it starts in 2031"):
        ClubProfile.model_validate(profile)


def test_a_payroll_room_that_cites_no_report_is_rejected_by_the_model_and_by_the_schema_the_app_reads():
    profile = FAKE_CLUB.model_dump(mode="json")
    profile["payroll_room"]["sources"] = []

    with pytest.raises(ValidationError, match=r"payroll_room\.sources\n\s+List should have at least 1 item"):
        ClubProfile.model_validate(profile)
    assert [(e.json_path, e.validator) for e in Draft202012Validator(club_profile_schema()).iter_errors(profile)] \
        == [("$.payroll_room.sources", "minItems")]
