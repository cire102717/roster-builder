"""Seam 1: the club profile, as the pipeline reads it from data/club.json."""

import pytest
from pydantic import ValidationError
from roster_pipeline.models import ClubProfile

from fake_club import FAKE_CLUB


def test_a_competitive_window_that_ends_before_it_starts_is_rejected():
    profile = FAKE_CLUB.model_dump(mode="json")
    profile["competitive_window"] |= {"first_season": 2031, "last_season": 2028}

    with pytest.raises(ValidationError, match="The competitive window ends in 2028, before it starts in 2031"):
        ClubProfile.model_validate(profile)
