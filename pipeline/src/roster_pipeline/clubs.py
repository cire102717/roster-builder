"""The clubs: each a folder in the clubs directory, named by the club's abbreviation and holding
its club profile."""

from pathlib import Path

from roster_pipeline.models import ClubProfile

PROFILE_FILE = "club.json"


def read_clubs(clubs_dir: Path) -> list[ClubProfile]:
    """Every club's profile, checked against its model, in order of abbreviation. Fails on a
    profile whose abbreviation isn't its folder's name."""
    clubs = []
    for folder in sorted(path for path in clubs_dir.iterdir() if path.is_dir()):
        club = ClubProfile.model_validate_json((folder / PROFILE_FILE).read_text())
        if club.abbreviation != folder.name:
            raise ValueError(f"The club profile in {folder.name}'s folder gives its abbreviation "
                             f"as {club.abbreviation}. A club's folder is named by its "
                             f"abbreviation.")
        clubs.append(club)
    return clubs


def only_club(clubs_dir: Path) -> ClubProfile:
    """The one club the build serves. The snapshot holds that club's needs and targets until
    each club has its own pool (#108)."""
    clubs = read_clubs(clubs_dir)
    if len(clubs) != 1:
        raise ValueError(f"The build serves one club until each club has its own pool (#108). "
                         f"{_name_the_clubs(clubs)}")
    return clubs[0]


def _name_the_clubs(clubs: list[ClubProfile]) -> str:
    """A sentence naming the clubs there are, when there's none or several, listed the way the
    app lists them."""
    abbreviations = [club.abbreviation for club in clubs]
    if not abbreviations:
        return "There are no clubs."
    if len(abbreviations) == 2:
        return f"The clubs are {abbreviations[0]} and {abbreviations[1]}."
    return f"The clubs are {', '.join(abbreviations[:-1])}, and {abbreviations[-1]}."
