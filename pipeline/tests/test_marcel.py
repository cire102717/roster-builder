"""Seam 1: Marcel's projection, checked against Tango's own published projections.

Tango published Marcel's 2012 projections at http://www.tangotiger.net/marcel/
(marcel2012.zip, BattingMarcel.csv). The inputs here are the 2009-11 lines from the
Lahman Baseball Database's 2025 release. Each season's league is everyone who batted
except pitchers: players whose games pitched were at least half their games that season.

Tango's numbers are whole numbers, and Lahman has corrected some stats since 2012,
so each projected stat must be within 1 of his.
"""

import pytest
from roster_pipeline.marcel import MarcelProjection, project
from roster_pipeline.models import SeasonLine

LEAGUE = {
    2009: SeasonLine.from_counts(2009, {
        "g": 49857, "ab": 160769, "r": 22123, "h": 42836, "doubles": 8632, "triples": 943,
        "hr": 5015, "rbi": 21091, "sb": 2967, "cs": 1130, "bb": 16386, "so": 31594,
        "ibb": 1179, "hbp": 1571, "sh": 955, "sf": 1351, "gidp": 3742}),
    2010: SeasonLine.from_counts(2010, {
        "g": 50055, "ab": 160144, "r": 21022, "h": 41824, "doubles": 8371, "triples": 863,
        "hr": 4597, "rbi": 20023, "sb": 2956, "cs": 1129, "bb": 15582, "so": 32262,
        "ibb": 1216, "hbp": 1529, "sh": 927, "sf": 1285, "gidp": 3657}),
    2011: SeasonLine.from_counts(2011, {
        "g": 49888, "ab": 160608, "r": 20536, "h": 41548, "doubles": 8281, "triples": 893,
        "hr": 4524, "rbi": 19515, "sb": 3276, "cs": 1257, "bb": 14820, "so": 32529,
        "ibb": 1231, "hbp": 1543, "sh": 1023, "sf": 1265, "gidp": 3467}),
}


def project_2012(history: list[SeasonLine], *, birth_year: int) -> MarcelProjection:
    return project(history, LEAGUE, birth_year=birth_year, first=2012, last=2012)


def assert_matches_tango(projection: MarcelProjection, *, age: int, reliability: float,
                         **published: int) -> None:
    [season] = projection.seasons
    assert (season.season, season.age) == (2012, age)
    assert projection.reliability == reliability
    off_by_more_than_1 = {stat: (getattr(season, stat), value)
                          for stat, value in published.items()
                          if abs(getattr(season, stat) - value) > 1}
    assert off_by_more_than_1 == {}


# Joey Votto's 2009-11 lines.
VOTTO = [
    SeasonLine.from_counts(2009, {
        "g": 131, "ab": 469, "r": 82, "h": 151, "doubles": 38, "triples": 1, "hr": 25,
        "rbi": 84, "sb": 4, "cs": 1, "bb": 70, "so": 106, "ibb": 10, "hbp": 4, "sh": 0,
        "sf": 1, "gidp": 8}),
    SeasonLine.from_counts(2010, {
        "g": 150, "ab": 547, "r": 106, "h": 177, "doubles": 36, "triples": 2, "hr": 37,
        "rbi": 113, "sb": 16, "cs": 5, "bb": 91, "so": 125, "ibb": 8, "hbp": 7, "sh": 0,
        "sf": 3, "gidp": 11}),
    SeasonLine.from_counts(2011, {
        "g": 161, "ab": 599, "r": 101, "h": 185, "doubles": 40, "triples": 3, "hr": 29,
        "rbi": 103, "sb": 8, "cs": 6, "bb": 110, "so": 129, "ibb": 15, "hbp": 4, "sh": 0,
        "sf": 6, "gidp": 20}),
]


def test_a_full_time_hitter_at_29_matches_tangos_projection():
    # Joey Votto: three full seasons, and at 29 no age adjustment.
    projection = project_2012(VOTTO, birth_year=1983)

    assert_matches_tango(projection, age=29, reliability=0.87, pa=624, ab=533, r=89, h=163,
                         doubles=35, triples=2, hr=27, rbi=91, sb=10, cs=4, bb=82, so=117,
                         ibb=10, hbp=5, sh=0, sf=4, gidp=13)


# Derek Jeter's 2009-11 lines.
JETER = [
    SeasonLine.from_counts(2009, {
        "g": 153, "ab": 634, "r": 107, "h": 212, "doubles": 27, "triples": 1, "hr": 18,
        "rbi": 66, "sb": 30, "cs": 5, "bb": 72, "so": 90, "ibb": 4, "hbp": 5, "sh": 4,
        "sf": 1, "gidp": 18}),
    SeasonLine.from_counts(2010, {
        "g": 157, "ab": 663, "r": 111, "h": 179, "doubles": 30, "triples": 3, "hr": 10,
        "rbi": 67, "sb": 18, "cs": 5, "bb": 63, "so": 106, "ibb": 4, "hbp": 9, "sh": 1,
        "sf": 3, "gidp": 22}),
    SeasonLine.from_counts(2011, {
        "g": 131, "ab": 546, "r": 84, "h": 162, "doubles": 24, "triples": 4, "hr": 6,
        "rbi": 61, "sb": 16, "cs": 6, "bb": 46, "so": 81, "ibb": 0, "hbp": 6, "sh": 4,
        "sf": 5, "gidp": 10}),
]


def test_an_aging_veteran_matches_tangos_projection():
    # Derek Jeter at 38: nine years past 29, so his rates fall, and his strikeouts,
    # times caught stealing and double plays, where more is worse, rise.
    projection = project_2012(JETER, birth_year=1974)

    assert_matches_tango(projection, age=38, reliability=0.87, pa=577, ab=520, r=78, h=146,
                         doubles=22, triples=2, hr=9, rbi=53, sb=17, cs=5, bb=46, so=85,
                         ibb=2, hbp=5, sh=3, sf=3, gidp=13)


def test_later_seasons_repeat_the_age_adjustment_with_pa_held():
    # Beyond published Marcel: each later season ages the one before it. At 39 the
    # factor is 1 + (29 - 39) x 0.003 = 0.97, and at 40 it's 0.967.
    projection = project(JETER, LEAGUE, birth_year=1974, first=2012, last=2014)

    at_38, at_39, at_40 = projection.seasons
    assert [(s.season, s.age) for s in projection.seasons] == [(2012, 38), (2013, 39),
                                                                (2014, 40)]
    assert at_39.pa == at_40.pa == at_38.pa
    assert at_39.hr == pytest.approx(at_38.hr * 0.97, abs=0.01)
    assert at_40.hr == pytest.approx(at_38.hr * 0.97 * 0.967, abs=0.01)
    assert at_39.so == pytest.approx(at_38.so / 0.97, abs=0.01)
    assert at_40.so == pytest.approx(at_38.so / 0.97 / 0.967, abs=0.01)
    # AB is still PA less the rest, each rounded: 577 - 43 - 5 - 3 - 3.
    assert (at_40.bb, at_40.hbp, at_40.sh, at_40.sf) == (43.35, 5.16, 2.53, 2.69)
    assert at_40.ab == 523


def test_a_half_rounds_to_the_even_number_as_in_tangos_projections():
    # Ben Zobrist at 31: his PA comes to 602.5, which Tango shows as 602, so his AB is
    # 602 - 72 - 3 - 3 - 6 = 518. Tango rounds every half to the even number: of the
    # projected PAs that end in a half, as many go up as down.
    history = [
        SeasonLine.from_counts(2009, {
            "g": 152, "ab": 501, "r": 91, "h": 149, "doubles": 28, "triples": 7, "hr": 27,
            "rbi": 91, "sb": 17, "cs": 6, "bb": 91, "so": 104, "ibb": 4, "hbp": 2, "sh": 1,
            "sf": 4, "gidp": 7}),
        SeasonLine.from_counts(2010, {
            "g": 151, "ab": 541, "r": 77, "h": 129, "doubles": 28, "triples": 2, "hr": 10,
            "rbi": 75, "sb": 24, "cs": 3, "bb": 92, "so": 107, "ibb": 1, "hbp": 3, "sh": 7,
            "sf": 12, "gidp": 10}),
        SeasonLine.from_counts(2011, {
            "g": 156, "ab": 588, "r": 99, "h": 158, "doubles": 46, "triples": 6, "hr": 20,
            "rbi": 91, "sb": 19, "cs": 6, "bb": 77, "so": 128, "ibb": 1, "hbp": 2, "sh": 2,
            "sf": 5, "gidp": 9}),
    ]

    projection = project_2012(history, birth_year=1981)

    assert_matches_tango(projection, age=31, reliability=0.87, pa=602, ab=518, r=79, h=134,
                         doubles=32, triples=4, hr=16, rbi=76, sb=19, cs=5, bb=72, so=109,
                         ibb=2, hbp=3, sh=3, sf=6, gidp=8)
    [season] = projection.seasons
    assert (season.pa, season.ab) == (602.5, 518)


def test_a_projected_line_adds_up_once_rounded():
    # Votto at 38, in 2021: his BB comes to just under 71.5 and is stored as 71.5, which
    # rounds to 72. Shown whole, the line is 624 PA, 72 BB, 4 HBP, 0 SH and 3 SF.
    projection = project(VOTTO, LEAGUE, birth_year=1983, first=2012, last=2021)

    at_38 = projection.seasons[-1]
    assert (at_38.season, at_38.age) == (2021, 38)
    assert (at_38.pa, at_38.bb, at_38.hbp, at_38.sh, at_38.sf) == (624.3, 71.5, 4.25, 0.41, 3.18)
    assert at_38.ab == 624 - 72 - 4 - 0 - 3


def test_a_young_hitter_with_two_seasons_matches_tangos_projection():
    # Giancarlo Stanton at 23, six years short of 29, with no 2009 season.
    history = [
        SeasonLine.from_counts(2010, {
            "g": 100, "ab": 359, "r": 45, "h": 93, "doubles": 21, "triples": 1, "hr": 22,
            "rbi": 59, "sb": 5, "cs": 2, "bb": 34, "so": 123, "ibb": 6, "hbp": 2, "sh": 0,
            "sf": 1, "gidp": 7}),
        SeasonLine.from_counts(2011, {
            "g": 150, "ab": 516, "r": 79, "h": 135, "doubles": 30, "triples": 5, "hr": 34,
            "rbi": 87, "sb": 5, "cs": 5, "bb": 70, "so": 166, "ibb": 6, "hbp": 9, "sh": 0,
            "sf": 6, "gidp": 11}),
    ]

    projection = project_2012(history, birth_year=1989)

    assert_matches_tango(projection, age=23, reliability=0.79, pa=540, ab=473, r=68, h=128,
                         doubles=28, triples=3, hr=28, rbi=77, sb=7, cs=4, bb=56, so=139,
                         ibb=6, hbp=6, sh=1, sf=4, gidp=9)


def test_a_thin_history_is_mostly_the_league_average():
    # Brett Lawrie at 22, with 171 PA in his one season: Marcel's default treatment
    # leans on the league, and its low reliability says so.
    history = [
        SeasonLine.from_counts(2011, {
            "g": 43, "ab": 150, "r": 26, "h": 44, "doubles": 8, "triples": 4, "hr": 9,
            "rbi": 25, "sb": 7, "cs": 1, "bb": 16, "so": 31, "ibb": 1, "hbp": 3, "sh": 2,
            "sf": 0, "gidp": 0}),
    ]

    projection = project_2012(history, birth_year=1990)

    assert_matches_tango(projection, age=22, reliability=0.42, pa=286, ab=253, r=39, h=72,
                         doubles=14, triples=4, hr=11, rbi=37, sb=8, cs=2, bb=26, so=50,
                         ibb=2, hbp=4, sh=2, sf=1, gidp=3)
