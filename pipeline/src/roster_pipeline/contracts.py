"""The contract check: CI's check that every contract row is well formed, cites its sources and
is for a target in the snapshot (ADR-0002)."""

import json
import re
from collections.abc import Callable, Sequence

from pydantic import HttpUrl, ValidationError
from pydantic_core import ErrorDetails

from roster_pipeline.models import (Citation, ContractRow, EstimatedTeamControl,
                                    GuaranteedContract, Hitter, TeamControl)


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
    "MLB Trade Rumors' arbitration projections": lambda url: (
        _on(url, "mlbtraderumors.com")
        and bool(re.search(r"arbitration.*projection|projection.*arbitration", url.path or ""))),
}


def contract_row_problems(rows: str, hitters: Sequence[Hitter]) -> list[str]:
    """Every problem with `rows`, the rows file's text, against the snapshot's `hitters`, or
    nothing if there are none. Each problem names its row. A malformed row is reported, and
    the rows after it are still checked."""
    by_id = {hitter.mlbam_id: hitter for hitter in hitters}
    # The number of the first row for each hitter.
    first_rows: dict[int, int] = {}
    problems = []
    for number, raw in enumerate(json.loads(rows), start=1):
        try:
            row = ContractRow.model_validate(raw)
        except ValidationError as error:
            problems.extend(f"{_label(number, raw)}: {_problem(detail)}."
                            for detail in error.errors())
            continue
        hitter = by_id.get(row.mlbam_id)
        if row.mlbam_id in first_rows:
            problems.append(f"{_label(number, raw)}: row {first_rows[row.mlbam_id]} is for them "
                            f"too.")
            continue
        first_rows[row.mlbam_id] = number
        if hitter is None:
            problems.append(f"{_label(number, raw)}: no hitter in the snapshot has this MLBAM ID.")
        elif hitter.name != row.name:
            problems.append(f"{_label(number, raw)}: the snapshot's hitter with this MLBAM ID is "
                            f"{hitter.name}.")
        elif not hitter.target:
            problems.append(f"{_label(number, raw)}: they aren't a target in the snapshot.")
        if hitter is not None and (problem := _starts_late_or_early(row, hitter)):
            problems.append(f"{_label(number, raw)}: {problem}.")
        problems.extend(f"{_label(number, raw)}: {citation.url} is {source}, which contract rows "
                        f"never cite."
                        for citation in _citations(row)
                        for source, matches in NEVER_CITED.items() if matches(citation.url))
    return problems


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


def _citations(row: ContractRow) -> list[Citation]:
    """Every report `row` cites, for its team and its contract."""
    team = row.team.sources if row.team else []
    contract = [] if isinstance(row.contract, EstimatedTeamControl) else row.contract.sources
    return team + contract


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
