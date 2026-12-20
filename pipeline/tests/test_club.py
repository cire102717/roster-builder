"""Seam 1: the club profiles, as the pipeline reads them from the club folders in data/clubs."""

import re
from pathlib import Path

import pytest
from pydantic import ValidationError
from roster_pipeline.clubs import PROFILE_FILE, only_club, read_clubs
from roster_pipeline.models import ClubProfile

from fake_club import FAKE_CLUB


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


def test_the_build_serves_the_one_club(tmp_path):
    # Until each club has its own pool (#108), the snapshot holds one club's needs and targets.
    assert only_club(clubs_dir(tmp_path, {"RIV": FAKE_CLUB})) == FAKE_CLUB


@pytest.mark.parametrize(("abbreviations", "named"), [
    (["RIV", "BAY"], "The clubs are BAY and RIV."),
    (["RIV", "BAY", "OAK"], "The clubs are BAY, OAK, and RIV."),
])
def test_a_second_club_stops_the_build_until_each_club_has_its_own_pool(tmp_path, abbreviations, named):
    clubs = clubs_dir(tmp_path, {abbreviation: FAKE_CLUB.model_copy(update={"abbreviation": abbreviation})
                                 for abbreviation in abbreviations})

    with pytest.raises(ValueError, match=r"The build serves one club until each club has its own "
                                         r"pool \(#108\). " + re.escape(named)):
        only_club(clubs)


def test_no_club_stops_the_build(tmp_path):
    with pytest.raises(ValueError, match=r"The build serves one club until each club has its own "
                                         r"pool \(#108\). There are no clubs."):
        only_club(tmp_path)


def test_a_competitive_window_that_ends_before_it_starts_is_rejected():
    profile = FAKE_CLUB.model_dump(mode="json")
    profile["competitive_window"] |= {"first_season": 2031, "last_season": 2028}

    with pytest.raises(ValidationError, match="The competitive window ends in 2028, before it starts in 2031"):
        ClubProfile.model_validate(profile)
