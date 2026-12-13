"""A club that isn't the real one, for every test that works out the club's needs or the pool,
so code that names the real club instead of reading the club profile fails."""

from roster_pipeline.models import ClubProfile

FAKE_CLUB = ClubProfile(name="Riverton Otters", abbreviation="RIV",
                        colors={"primary": "#0B5149", "on_primary": "#FFFFFF",
                                "accent": "#B4400B"})
