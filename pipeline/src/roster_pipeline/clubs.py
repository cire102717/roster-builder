"""The clubs: each a folder in the clubs directory, named by the club's abbreviation and holding
its club profile, which is written by hand, and its pool, which the pipeline builds."""

from pathlib import Path

from roster_pipeline.models import ClubProfile, Pool

# The clubs directory, in the data directory.
CLUBS_FOLDER = "clubs"
PROFILE_FILE = "club.json"
POOL_FILE = "pool.json"
BRIEFS_FILE = "briefs.json"
PLANS_FILE = "plans.json"


def pool_file(data_dir: Path, abbreviation: str) -> Path:
    """Where the pool of the club with this abbreviation is, under the data directory
    `data_dir`: in the club's folder."""
    return data_dir / CLUBS_FOLDER / abbreviation / POOL_FILE


def briefs_file(data_dir: Path, abbreviation: str) -> Path:
    """Where the Briefs of the club with this abbreviation are, under the data directory
    `data_dir`: in the club's folder."""
    return data_dir / CLUBS_FOLDER / abbreviation / BRIEFS_FILE


def plans_file(data_dir: Path, abbreviation: str) -> Path:
    """Where the Acquisition Plans of the club with this abbreviation are, under the data directory
    `data_dir`: in the club's folder."""
    return data_dir / CLUBS_FOLDER / abbreviation / PLANS_FILE


def read_pool(data_dir: Path, abbreviation: str) -> Pool:
    """The pool of the club with this abbreviation, under the data directory `data_dir`, checked
    against its model."""
    return Pool.model_validate_json(pool_file(data_dir, abbreviation).read_text())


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
