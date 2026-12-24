"""The contract check: CI's check that every contract row is well formed, cites its sources and
is for some club's target, and that every club's target has a row (ADR-0002, ADR-0009)."""

import json
import re
from collections.abc import Callable, Iterator, Mapping, Sequence

from pydantic import HttpUrl, ValidationError
from pydantic_core import ErrorDetails

from roster_pipeline.models import (Contract, ContractRow, EstimatedTeamControl,
                                    GuaranteedContract, Hitter, Pool, TeamControl,
                                    TeamControlEstimate)

# The contract rows file, in the data directory.
ROWS_FILE = "contracts.json"
# Team control that no report states is estimated to end this many seasons after the hitter's
# MLB debut year (ADR-0002).
ESTIMATED_CONTROL_SEASONS = 6


def snapshot_contract(row: ContractRow, debut: int | None) -> Contract:
    """The contract the snapshot carries for `row`: its team and contract, with estimated team
    control worked out from `debut`, the year of the hitter's first MLB game, which only a row
    estimating it needs."""
    terms = row.contract
    if isinstance(terms, EstimatedTeamControl):
        if debut is None:
            raise ValueError(f"{row.name}'s team control is estimated from their debut year, so "
                             f"it's needed")
        terms = TeamControlEstimate(kind="estimated team control", debut=debut,
                                    last_season=debut + ESTIMATED_CONTROL_SEASONS)
    return Contract(team=row.team, terms=terms)


def well_formed_rows(rows_json: str) -> list[ContractRow]:
    """The rows in `rows_json`, the rows file's text, that the schema allows, each hitter's
    first. The contract check reports the rest, so the build can work out the pools from these
    and still stop with every problem listed."""
    rows: dict[int, ContractRow] = {}
    for raw in json.loads(rows_json):
        try:
            row = ContractRow.model_validate(raw)
        except ValidationError:
            continue
        rows.setdefault(row.mlbam_id, row)
    return list(rows.values())


def _on(url: HttpUrl, domain: str) -> bool:
    """Whether `url` is on `domain` or one of its subdomains."""
    return url.host == domain or (url.host or "").endswith(f".{domain}")


# What contract rows never cite (ADR-0002): the contract databases, and MLB Trade Rumors'
# arbitration projections, because arbitration salaries come from our own rule. MLB Trade
# Rumors' reporting may be cited for a contract's terms and a hitter's status.
NEVER_CITED: dict[str, Callable[[HttpUrl], bool]] = {
    "Spotrac": lambda url: _on(url, "spotrac.com"),
    "Cot's": lambda url: _on(url, "baseballprospectus.com") and "/cots" in (url.path or ""),
    "FanGraphs": lambda url: _on(url, "fangraphs.com"),
    "Baseball-Reference": lambda url: _on(url, "baseball-reference.com"),
    # Any page whose path mentions both arbitration, or arb, and projections, in any case and
    # either order. A news report that happens to match can be swapped for another.
    "MLB Trade Rumors' arbitration projections": lambda url: (
        _on(url, "mlbtraderumors.com")
        and all(re.search(word, url.path or "", re.IGNORECASE) for word in ("arb", "project"))),
}


def contract_row_problems(rows_json: str, hitters: Sequence[Hitter], pools: Mapping[str, Pool],
                          *, rows_may_disagree: bool = False) -> list[str]:
    """Every problem with the rows in `rows_json`, the rows file's text, against the snapshot's
    `hitters` and every club's pool in `pools`, by the club's abbreviation, or nothing if there
    are none. Each problem with a row names it. A malformed row is reported, and the rows after
    it are still checked. Then each club's target with no row is reported, by MLBAM ID.

    With `rows_may_disagree`, as a refresh builds, a row needn't be for any club's target (even
    if its hitter left the snapshot), nor a target have a row."""
    by_id = {hitter.mlbam_id: hitter for hitter in hitters}
    teams = {hitter.team for hitter in hitters if hitter.team is not None}
    targets = {mlbam_id for club_pool in pools.values() for mlbam_id in club_pool.targets}
    # The number of the first row for each hitter.
    first_rows: dict[int, int] = {}
    # Every hitter a row is for, malformed or not: a malformed row is reported as it is.
    with_rows: set[int] = set()
    problems = []
    for number, raw in enumerate(json.loads(rows_json), start=1):
        label = _label(number, raw)
        if isinstance(raw, dict) and isinstance(raw.get("mlbam_id"), int):
            with_rows.add(raw["mlbam_id"])
        try:
            row = ContractRow.model_validate(raw)
        except ValidationError as error:
            problems.extend(f"{label}: {_problem(detail)}." for detail in error.errors())
            continue
        if row.mlbam_id in first_rows:
            problems.append(f"{label}: row {first_rows[row.mlbam_id]} is for them too.")
            continue
        first_rows[row.mlbam_id] = number
        problems.extend(f"{label}: {problem}." for problem in _against_snapshot(
            row, by_id.get(row.mlbam_id), teams,
            is_target=row.mlbam_id in targets,
            rows_may_disagree=rows_may_disagree))
    for mlbam_id in sorted(set() if rows_may_disagree else targets - with_rows):
        clubs = sorted(club for club, club_pool in pools.items() if mlbam_id in club_pool.targets)
        problems.append(f"{by_id[mlbam_id].name} ({mlbam_id}) is a target of {_and(clubs)}, but "
                        f"has no contract row.")
    return problems


def _and(names: Sequence[str]) -> str:
    """`names` as a sentence lists them: BAY, RIV and SEA."""
    *rest, last = names
    return f"{', '.join(rest)} and {last}" if rest else last


def _against_snapshot(row: ContractRow, hitter: Hitter | None, teams: set[str], *,
                      is_target: bool, rows_may_disagree: bool = False) -> Iterator[str]:
    """What's wrong with a well-formed `row` against the snapshot: against its `hitter`, if the
    snapshot has them, and the `teams` the snapshot's hitters play for. `is_target` says
    whether they're any club's target. With `rows_may_disagree`, a row whose hitter left the
    snapshot doesn't fail on being absent from it (or on their team having no remaining hitter),
    so a refresh can open a draft PR listing the row to remove."""
    if hitter is None:
        if not rows_may_disagree:
            yield "no hitter in the snapshot has this MLBAM ID"
    elif hitter.name != row.name:
        yield f"the snapshot's hitter with this MLBAM ID is {hitter.name}"
    elif not is_target and not row.signed_overseas and not rows_may_disagree:
        yield "they aren't any club's target"
    if (row.team is not None and (hitter is not None or not rows_may_disagree)
            and row.team.abbreviation not in teams):
        yield f"no hitter in the snapshot plays for {row.team.abbreviation}"
    if hitter is not None and (problem := _starts_late_or_early(row, hitter)):
        yield problem
    for citation in row.citations():
        for source, matches in NEVER_CITED.items():
            if matches(citation.url):
                yield f"{citation.url} is {source}, which contract rows never cite"


def _starts_late_or_early(row: ContractRow, hitter: Hitter) -> str | None:
    """Why what `row` says is owed doesn't start from `hitter`'s first projected season, where
    the valuation starts, or None when it does."""
    first = hitter.projection.seasons[0].season
    contract = row.contract
    if isinstance(contract, TeamControl) and contract.last_season < first:
        return (f"their team control ends in {contract.last_season}, before their first "
                f"projected season, {first}")
    if isinstance(contract, GuaranteedContract) and contract.salaries[0].season != first:
        return (f"their guaranteed seasons start in {contract.salaries[0].season}, but a row gives "
                f"them from their first projected season, {first}")
    return None


def _problem(detail: ErrorDetails) -> str:
    """A validation error, as the check reports it: where in the row it is, unless it's the
    whole row, and what's wrong, in pydantic's words or a validator's own."""
    message = detail["msg"].removeprefix("Value error, ")
    if not detail["loc"]:
        return message
    return f"{'.'.join(map(str, detail['loc']))}: {message}"


def _label(number: int, raw: object) -> str:
    """How a problem names `raw`, the `number`th row in the file: by its number, and by its
    hitter's name and MLBAM ID when it has both, even if it's malformed."""
    if isinstance(raw, dict) and isinstance(raw.get("name"), str) and isinstance(
            raw.get("mlbam_id"), int):
        return f"Row {number}, {raw['name']} ({raw['mlbam_id']})"
    return f"Row {number}"
