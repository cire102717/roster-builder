# Pipeline

Builds the snapshot the app serves from the raw source files, with the provenance manifest that records what went into it, and each club's pool from the snapshot. Raw files are downloaded by hand (ADR-0001) and never committed. Only the derived snapshot, the pools, their JSON Schemas and the manifest are committed (ADR-0005).

## Refreshing the snapshot

A refresh rebuilds the snapshot from updated sources and opens it as a `data:` PR, so data changes are reviewed the way code is (ADR-0005).

1. Download the **Comma-delimited version** of the Lahman Baseball Database from [SABR](https://sabr.org/lahman-database/).
2. Unzip it and put the CSV files directly in `data/raw/lahman/`.
3. Download the [Chadwick register](https://github.com/chadwickbureau/register) (**Code → Download ZIP**). Put the 16 `data/people-*.csv` files from it directly in `data/raw/chadwick/`. The register's other files aren't used.
4. Download the Baseball Savant files with the wizard. Run it in a terminal window, because it waits for you at every step:

   ```
   ./scripts/download-savant.sh
   ```

   For each file, it opens the leaderboard with every filter set. You check the page and choose Savant's own **Download CSV**, and the wizard moves the file from your Downloads folder to `data/raw/savant/`. Nothing about the download is automated, because MLB's terms forbid automated scripts (ADR-0001). Set `SAVANT_DOWNLOADS` if your browser saves files somewhere other than `~/Downloads`.
5. On `main`, with nothing uncommitted, matching GitHub's `main` exactly, and with `gh` logged in, run from this directory:

   ```
   uv run refresh-snapshot
   ```

The refresh stops at the first step that fails, and opens a PR only if every step passes. Whatever stops it, Ctrl-C included, it ends on `main` with the committed files and deletes any branch it pushed. If GitHub can't be reached to delete it, it says how to:

1. **Build.** It builds `data/snapshot.json`, `data/snapshot.schema.json`, `data/manifest.json`, `data/club.schema.json`, `data/pool.schema.json`, `data/contracts.schema.json`, `data/trade-reports.schema.json`, `data/briefs.schema.json` and `data/plans.schema.json` at the repo root, and the pool of every club in `data/clubs/`, each in the club's folder as `pool.json`. A Savant file that isn't the download the wizard asked for stops it, and so do [the overlap check](#the-overlap-check), a club no hitter in the snapshot plays for, and every other check the build makes, but one: unlike `build-snapshot`, it doesn't stop when the refreshed pools and the contract rows (or trade reports) disagree — including a row whose hitter left the snapshot — since the rows a changed pool needs can only be added or removed once it's built. The committed files stay as they were.
2. **Compare.** If the snapshot and the manifest are the same as the committed ones, apart from when and by which pipeline commit they were built, there's nothing to refresh, and the committed files are put back. The pools aren't compared: CI checks that each committed pool is what the pool rules give from the committed snapshot, so they change only when it does. A manifest that changed alone still makes a PR, such as when a source file changes but the snapshot doesn't, so the committed manifest always traces the snapshot to the files it was last built from.
3. **CI.** It commits the nine files and every club's pool to a new `data/refresh-<date>-<time>` branch and pushes it. If the refreshed pools and the contract rows agree, it runs `ci.yml` on the branch through its manual trigger, so the checks are CI's own, not a copy. If any of them fails, it deletes the branch from GitHub and keeps it locally to look at. If they disagree, CI can't pass until the rows are drafted, so it skips this step. The ruleset's two other required checks, Smoke tests and Vercel – roster-builder, need the Nationals' deployment, so they run on the PR, and it can't merge until they pass.
4. **PR.** It opens a PR into `main`, titled `data: refresh the snapshot, built <date>`, with a link to the CI run and the diff summary, then goes back to `main`. When the pools and the rows disagree, the PR is a draft with no CI run. Its description says to add and remove the rows each club's section of the diff summary lists, on its branch, then rebuild with `uv run build-snapshot`.

A refresh changes data, not code. If the snapshot's schema changed, the app's generated types no longer match it and CI fails. A schema change comes through a pipeline PR first.

### The diff summary

The PR's description compares the refreshed snapshot and manifest with the committed ones:

- **Hitters:** how many, and every hitter added or removed, by name and MLBAM ID. A list of more than 10 is folded away, here and below.
- **Biggest projection changes:** the 10 hitters in both snapshots whose 2027 Projected WAR (approx.), the board's default sort, moved most, with their wOBA. A hitter whose Projected WAR (approx.) didn't move but whose wOBA did is listed after those whose Projected WAR (approx.) moved.
- **Each club's positional needs and pool:** a section for each club, headed by its name. It has each of the club's positional needs, its best against the regulars' median, committed against refreshed, and how many targets it has, with every target added and removed by name and MLBAM ID. Then the contract rows to add, for its targets with none, and the rows to remove, for its committed targets who are no club's target now (including a hitter who left the snapshot, read from the committed snapshot), or a line saying there are none.
- **Upside flags:** how many hitters carry one, and every flag gained or lost, by hitter.
- **Unmatched players:** how many, against the committed manifest.
- **Backtest:** how many hitters were scored and each method's error.
- **Manifest highlights:** when the snapshot was built and from which pipeline commit, which source files changed, are new or are no longer read, the schema version, and the overlap check's players and differences for each season.

### Building without a PR

`uv run build-snapshot` writes the same nine files and every club's pool without a branch or a PR. It's for pipeline changes, whose PR carries the snapshot they rebuild. Commit any changes under `pipeline/` first. The manifest records the pipeline's git commit, and CI rejects a snapshot built from uncommitted code, because nothing could trace it. It also reports how many players are unmatched and what the overlap check found. It stops if the contract check finds a problem, a target with no row among them. The snapshot carries each target's contract, so any change to the rows needs a rebuild with it.

If the schema changed, regenerate the app's types from `app/` with `pnpm gen:types`. The app's tests fail until you do.

### Building the pools alone

`uv run build-pools` builds every club's pool from the committed snapshot and contract rows and writes each to the club's folder, with neither the raw files nor a refresh. It's how a new club gets its pool: write its profile, then run it. It reads the rows, since a row's team decides whether a hitter is on a club as of the lockout, but doesn't require one for every target: a new club's pool is how it learns which rows it needs. It stops, writing nothing, on a club no hitter in the snapshot plays for. It writes the same pools a build would, byte for byte.

## The Savant files

The wizard downloads four exports for each of 2024, 2025 and 2026:

| File | Leaderboard | Filters |
| --- | --- | --- |
| `batting-<season>.csv` | Custom leaderboard | Batters, minimum 10 PA, with the columns the pipeline reads |
| `fielding-run-value-<season>.csv` | Fielding Run Value | Regular season, fielders at all positions, the lowest minimums |
| `baserunning-run-value-<season>.csv` | Baserunning Run Value | Regular season, runners, minimum 1 opportunity |
| `statcast-<season>.csv` | Custom leaderboard | Batters, minimum 10 PA, with the 18 Statcast metrics the pipeline reads |

The 2026 fielding file gives each hitter's position and the league's innings, for Projected WAR (approx.), and the 2026 baserunning file gives each hitter's team. Every season's fielding and baserunning files give its fielding and baserunning runs. The Statcast files give each hitter's [upside flags](#upside-flags) and latest Statcast metrics.

The build stops if any file isn't the download the wizard asked for, and names every file that's wrong and the problem, so one more run of the wizard can fix them all:

- **Missing:** the file isn't in `data/raw/savant/`.
- **Columns:** the file's columns must be exactly the ones `src/roster_pipeline/savant.py` lists, which are Savant's own headers. A missing column, or one the wizard didn't ask for, means a different download.
- **Season:** a batting or Statcast file's `year` must be its season, and so must a baserunning file's `start_year` and `end_year`. Fielding files have no season column, so each one is judged by its players: no other season's batting file may list more of them. In the real files, about 95% of a season's fielders batted that season, against at most 80% for either other season.

## Rules

- **Seasons:** the snapshot covers the last five seasons, 2022–26, which the player card shows. Lahman wins for every season it covers, 2022–25. Savant fills 2026, which Lahman hasn't published, and that's the snapshot's `season`. A hitter has a line only for the seasons they played. Marcel projects 2027 from 2024–26 and the backtest projects 2026 from 2023–25, so 2022 is on the player card only. Savant's files cover 2024–26, the seasons Marcel projects from.
- **Hitters:** everyone in Savant's 2026 batting file, with any 2022–25 Lahman lines they have. Savant lists players with at least 10 PA, the lowest minimum it offers, so hitters with fewer in 2026 aren't on the board. A Lahman season with no plate appearances, such as a pure pinch runner's, is left out.
- **Pitchers:** a player counts as a pitcher, and is left out, when their games pitched are at least half of their total games, across all teams, in the latest season Lahman has for them. Two-way players and hitters who pitched in a blowout stay in. So do players Lahman doesn't have yet and players with no Appearances row; the 2025 release has a few, one with 591 PA. Lahman leaves games blank in some early seasons, and a blank counts as none. Nobody in the 2026 batting file is a pitcher by this rule.
- **Stints:** a hitter who played for more than one team gets one combined Lahman line. Savant's lines are already combined.
- **Plate appearances:** PA is AB + BB + HBP + SH + SF in both sources. Savant's own PA also counts catcher's interference, which Lahman doesn't.
- **Games:** a 2026 line's G is Savant's games, which can be a few lower than Lahman's for the same season. Lahman also counts games a player only fielded or pinch-ran.
- **Identity:** each player in the 2026 batting file is linked by their MLBAM ID through the Chadwick register to the Baseball-Reference ID, and from there to Lahman's People file through its `bbrefID`. Lahman's own `playerID` can't be used: for nine of the 2025 hitters it isn't their Baseball-Reference ID. A blank Baseball-Reference ID never matches.
- **Hitters Lahman doesn't have yet:** a player in the 2026 batting file whom the register has, but Lahman doesn't, debuted after Lahman's latest release. They have no `lahman_id`, and their name comes from the register. There are 97 in 2026, and the register shows every one of them debuting that year.
- **Unmatched players:** a player in the 2026 batting file whose MLBAM ID isn't in the register is left out of the snapshot and listed in the manifest with the reason `not_in_register`. Nobody is dropped silently.
- **Missing sources stop the build:** so does a 2022–25 Lahman batting line with no People row, since there'd be no name or ID to link them by.
- **Position:** each hitter's primary position in 2026, by the rule in [Projected WAR (approx.)](#position).
- **The club:** each club has a folder in `data/clubs/`, named by its abbreviation, holding its club profile, `club.json`. The profile is the only place the club is defined, and a profile whose abbreviation isn't its folder's name stops the build (`src/roster_pipeline/clubs.py`). Besides the club's name, abbreviation and colors, it holds payroll room's default, with the season it's for and how it's read from the reports it cites, at least one, and the competitive window, with its reason and the reports it rests on. `src/roster_pipeline/models.py` defines its shape, and the build writes its JSON Schema to `data/club.schema.json`, one for every club, which the app's type is generated from. A window that ends before it starts is rejected, and so is a payroll room or a window that cites no report. The pipeline reads the abbreviation, to tell the club's own hitters by their 2026 team and their contract rows' teams, and the name, to head the club's section of a refresh's diff summary; the app shows the rest. Some hitter in the snapshot must play for the club, or the build stops: a mistyped abbreviation would otherwise give the club a best of 0 at every position. Its tests use two fake clubs, `tests/fake_club.py`.
- **Positional needs (ADR-0009):** a position is a need when the club's best 2027 Projected WAR (approx.) there, from any of its hitters, regulars or not, is below the median of the regulars there, the club's own included. A regular has at least 250 PA in 2026. Where the club has no hitter, its best is 0, replacement level. A position with no regulars isn't a need. The club's pool records each need with the club's best and the regulars' median.
- **The pool (ADR-0009):** a target is a regular who isn't on the club, at a positional need, and projects at least the upgrade margin, 1.0 Projected WAR (approx.), above the club's best there in 2027. A regular who isn't on the club and carries an upside flag is a target too, whatever their position or margin. A hitter whose contract row says they signed overseas is no club's target. Projected WAR (approx.) is compared as the snapshot stores it, to one decimal. A hitter is on the club if Savant lists them under it in 2026, or if their contract row puts them on it as of the lockout, so a hitter the club has signed or traded for since isn't its target. The club's positional needs still rest on its 2026 hitters. `src/roster_pipeline/pool.py` holds both rules, and they run once for each club. A hitter can be one club's target and not another's.
- **Each club's pool:** its positional needs and its targets' MLBAM IDs, in ascending order, in `data/clubs/<ABBR>/pool.json`. The snapshot holds nothing of any club, so it's the same for every club, but it records the upgrade margin, which every club uses. `src/roster_pipeline/models.py` defines the pool's shape, and the build writes its JSON Schema to `data/pool.schema.json`, one for every club, which the app's type is generated from.
- **Team:** the team Savant's 2026 baserunning file lists each hitter under, by its abbreviation, such as `LAD`. Savant lists a hitter traded during a season under the last team they batted for. Lahman's 2025 stints bear that out for 73 of the 74 hitters it has on more than one team who are in Savant's 2025 baserunning file. The 74th, Vilade, had no PA for his last team, so Savant lists him under the one before. In 2026, hitters traded at the deadline are listed under their new team, such as Adley Rutschman under `BOS`. The file leaves out hitters who never had a chance to run, so 28 of 2026's 630 hitters, none with more than 52 PA, have no team (`null`). Every hitter with 250 PA has one. It's their team in 2026, not now: free agents have left theirs since.
- **Order:** hitters are listed by MLBAM ID so data PRs show clean diffs.
- **Schema version:** `schema_version` changes on every breaking change to the snapshot's shape. The schema is generated from the Pydantic models, so the models are the single source of truth.
- **No unexpected fields:** the models and the schema reject any key they don't define, so a raw source column can't slip into the snapshot.
- **Each line's source:** every season line and league context says where it came from, `"source": "lahman"` or `"source": "savant"`, so a reader can tell the snapshot's 2026 lines from its 2022–25 ones. That's what marks them [in the schema](#data-license).

## Contract rows

`data/contracts.json` holds a contract row for each target, and for any hitter kept out of the pools because they signed overseas, curated by hand (ADR-0002), listed by MLBAM ID. It's shared by every club, so a hitter who's a target for two clubs has one row (ADR-0010). `src/roster_pipeline/models.py` defines a row's shape, and the build writes its JSON Schema to `data/contracts.schema.json`, so an editor can check rows against it as they're written. The build reads them, and each target's contract goes into the snapshot with the hitter, as their row gives it, so every change to the rows needs a rebuild with `uv run build-snapshot`. CI fails when the committed snapshot's contracts aren't what the committed rows give.

A row holds:

- **`mlbam_id` and `name`:** the hitter, with their name exactly as the snapshot gives it, so a reviewer can tell whose row it is.
- **`team`:** their team as of the lockout, by its abbreviation as Savant writes it, such as `PHI`, with the reports that say so. It's `null` for a free agent or a hitter who signed overseas, and only for them.
- **`contract`:** one of these five `kind`s:
  - **`free agent`:** no contract for 2027, with the reports that say so.
  - **`signed overseas`:** a hitter who signed with a club outside MLB for 2027, even after the lockout began, with the reports that say so. Unlike the others, this row isn't for a target: it keeps the hitter out of every pool, and the snapshot carries no contract for them. Remove it if they become available again or leave the snapshot.
  - **`team control`:** its `last_season`, the last before they can become a free agent, with the reports that state it.
  - **`estimated team control`:** team control that no report states. It has no year and no sources. The build works its last season out as their debut year in the Chadwick register plus six, and stops if the register has no debut year for them. The snapshot records the debut year with it, and the board badges it as estimated, with that rule.
  - **`guaranteed contract`:**
    - `salaries`: each guaranteed season from 2027 on, with the reported average annual value. Year-by-year breakdowns mostly come from the databases ruled out below.
    - `options`: any on the seasons after those, each `club`, `player`, `mutual` or `vesting`, with its `price` and `buyout`.
    - `opt_outs_after`: the seasons after which they can opt out.
    - the reports for all of it.

Each source is cited as the club profile's are: the report's title, publisher, URL and the day it was published, as the page prints it. MLB.com prints the UTC date, so its evening posts show the next day. Money is in whole dollars, never negative.

### The contract check

The contract check, `src/roster_pipeline/contracts.py`, checks the rows against the snapshot and every club's pool. The build runs it on the rows it reads and the pools it works out, and CI on the committed ones. It lists every problem, each by its row, and fails on:

- **A row the schema doesn't allow,** such as one with a key it doesn't define.
- **A team or contract with no source:** a team, a free agent, team control or a guaranteed contract whose `sources` is empty.
- **A team that doesn't fit:** a free agent with a team, or anyone else without one. A team no hitter in the snapshot plays for fails too, since it's most likely mistyped, and the pool uses the team to tell the club's own hitters.
- **Negative money:** a salary, an option's price or its buyout below zero.
- **A guaranteed contract whose seasons don't follow one another:** the guaranteed seasons, then the options, with no gap or repeat. There must be at least one guaranteed season, and the first must be 2027, the first projected season. By the lockout, every 2027 option has been decided, so it's either a guaranteed season or gone.
- **An opt-out that isn't between two guaranteed seasons:** one before an option season would be a player's choice on someone else's option, and one before 2027 was decided before the lockout.
- **Team control that ends before 2027.** The hitter would be a free agent.
- **A row that doesn't match the snapshot or the pools:** a row for a hitter who isn't any club's target, unless they signed overseas, for an MLBAM ID the snapshot doesn't have, or with a name that isn't the snapshot's, which usually means a mistyped ID. A second row for the same hitter fails too.
- **A target with no row,** naming every club whose target they are.
- **A source rows never cite:** Spotrac, Cot's (on Baseball Prospectus), FanGraphs or Baseball-Reference, or MLB Trade Rumors' arbitration projections, which are any page on its site whose path mentions both "arb" and "project", in any case. A news report that happens to match can be swapped for another, and review catches a report that quotes the projections.

A refresh's build doesn't check whether each row is for some club's target (or whether its hitter is still in the refreshed snapshot), or whether every target has a row, and neither does `build-pools`: the rows a changed pool needs are added or removed after it's built ([Refreshing the snapshot](#refreshing-the-snapshot)). `build-snapshot` and CI check all of them.

### Drafting and review

Claude drafts each row from individual news articles and club announcements, never from Spotrac, Cot's, FanGraphs or Baseball-Reference. MLB Trade Rumors may be cited for a contract's terms and a hitter's status, but never for its arbitration projections: arbitration salaries come from the board's own rule. The rows arrive one PR per positional need, with one more for flagged targets who aren't an upgrade at a need. CI fails while any target has no row, so the rows a new club or a refresh needs go into its branch, which merges into `main` once every row is in. Each PR's description lists each row with its link and the sentence from the report that supports it, and lists the rows whose team control is estimated separately. The maintainer checks every row before the PR merges.

## Trade reports

`data/trade-reports.json` holds optional, hand-curated trade reports for targets under contract (ADR-0011), listed by MLBAM ID. Like contract rows, they're shared across clubs (ADR-0010) and record league-wide selling-team reporting rather than club-specific rumors. `src/roster_pipeline/models.py` defines `TradeReportRow`, and the build writes its JSON Schema to `data/trade-reports.schema.json`. Each row merges onto its hitter's `trade_report` in `data/snapshot.json` (or `null` when none is on file), so edits require rebuilding with `uv run build-snapshot`.

A row holds:

- **`mlbam_id` and `name`:** the hitter, matching the snapshot.
- **`summary`:** a single plain-text sentence summarizing what the cited reports say about the selling team's willingness to move the hitter.
- **`sources`:** at least one cited report published during the current offseason (on or after October 1 of the snapshot's latest season).

### The trade-report check

The trade-report check, `src/roster_pipeline/trade_reports.py`, runs during `build-snapshot` and in CI (`tests/test_contract.py`). It lists every problem by row and fails on:

- **A row the schema doesn't allow,** including a blank, multi-line, or multi-sentence `summary`, or an empty `sources` list.
- **A row that doesn't match the snapshot or the pools:** an unknown MLBAM ID, a mismatched name, a duplicate row, or a hitter who isn't any club's target (the unknown-ID and non-target checks are ignored during a refresh until the draft PR removes stale rows).
- **A free agent:** free agents have no team to trade them.
- **A source trade reports never cite:** the same banned domains as contract rows (`NEVER_CITED`).
- **A stale citation:** any citation published before October 1 of the snapshot's latest season.

## The overlap check

Every build compares Lahman and Savant for 2024 and 2025, the seasons both cover. That's what makes it safe to fill 2026 from Savant. For each player it compares PA, HR, BB and SO, and the build stops if any of them differ by more than **1**. It also stops for a player in only one source: a Savant player Lahman doesn't have, or a Lahman player with 11 or more PA that Savant doesn't list. Savant lists everyone with 10 or more, but within the tolerance it could count a Lahman player's 10 as 9. A Lahman player missing from Savant usually means a download with the wrong minimum. A Lahman player with 11 or more PA whom the register can't give an MLBAM ID stops the build too, because their line can't be compared. The error lists every player, the stat and both values.

The tolerance comes from the real files. For 2024 the two sources agree exactly on all 617 players. For 2025, 12 stats differ by exactly 1 across 632 players, which is what scoring changes made after the season look like. Differences within the tolerance are recorded in the manifest; Lahman's values are the ones used.

### Switching 2026 to Lahman

When SABR publishes Lahman's 2026 season, the build stops: `lahman/Batting.csv now has 2026, the season Savant fills`. A plain rebuild can never switch a season's source. The switch is a refresh of its own, with a comparison report, reviewed as a `data:` PR. It needs a change the pipeline doesn't have yet: the snapshot's season comes from the Savant season, so Savant can't yet fill no season. #34 tracks it. Until then, keep building from Lahman's 2025 release.

## Projections

Every hitter gets a projection for each season from 2027 through 2032, with its reliability. 2027 is Marcel exactly as Tom Tango published it (ADR-0004), from the hitter's 2024–26 lines. 2028–32 repeat Marcel's age adjustment.

### Marcel as published

Tango's detailed description is his 2004 post, [The 2004 Marcels](https://tangotiger.net/archives/stud0346.shtml), where the comment thread corrects the age adjustment's sign. The post leaves some steps unexplained, such as its "rebaseline". So the rules below are the ones that reproduce his own published 2012 projections ([marcel2012.zip](http://www.tangotiger.net/marcel/)) from Lahman's 2009–11 lines. Across his 863 hitters, PA and reliability match his whole numbers for every hitter. Age matches for all but 3, whose birth year in Lahman is a year off his. Every other stat matches for at least 93% of hitters: AB 93%, H 95%, and the rest 97% or more. Only 4 of the 14,671 projected values are more than 1 from his, and none is more than 2. Lahman's corrections since 2012 could account for differences that small.

- **Seasons:** the three before the projected one, weighted 5/4/3, most recent first. A season the hitter didn't play counts as no PA.
- **Regression:** 1200 PA of league average are added to the hitter's weighted lines. The league average mixes each season's league rate per PA by the hitter's own weighted PA in that season.
- **League:** MLB-wide, everyone who batted except that season's pitchers: players whose games pitched were at least half their games. Tango's post removes "all pitchers' hitting totals". Leaving out everyone in Lahman's Pitching table instead matches his 2012 projections less well (SO 90% against 97%). In 2025 it would also leave out 71 hitters who pitched, mostly once in a blowout, with 12,017 PA between them.
- **Rebaseline:** each rate is restated against the latest season's league, multiplied by the latest league rate over the hitter's league mix.
- **Age:** the projected season minus the birth year, from Lahman or, for hitters Lahman doesn't have yet, the register. Rates rise 0.6% for every year under 29 and fall 0.3% for every year over. SO, CS and GIDP, where more is worse, are divided by the same factor instead. A hitter with no birth year stops the build.
- **Playing time:** PA is 0.5 × last season's PA + 0.1 × the season before's + 200.
- **AB:** PA less BB, HBP, SH and SF, each as a whole number, as in Tango's projections.
- **Reliability:** weighted PA / (weighted PA + 1200): how much of the projection rests on the hitter's own history.

Counts are stored to two decimals. The board shows them as whole numbers, rounded as Tango's are: a half goes to the even number, so 602.5 PA is 602 and 595.5 is 596. Of his projected PAs that end in a half, as many go down as up. AB is worked out from the stored values rounded the same way, so every line adds up as shown. The board badges a reliability under 0.70, about one full season of PA. Marcel doesn't define "low".

### Departures from Marcel

ADR-0004 makes any departure deliberate, with an entry in [`CHANGELOG.md`](../CHANGELOG.md). There are two:

- **2026's league is everyone in Savant's batting file.** Lahman has no 2026 appearances yet to tell pitchers apart, and with the universal DH, pitchers hardly bat. Savant only lists players with 10 PA or more. For 2025, where both can be built, the Savant file's league rates are within 0.2% of Lahman's on every stat except SH, which is 0.78% lower.
- **2028–32 aren't Marcel, which projects one season.** Each later season multiplies the previous season's rates by the age factor for its age, with PA held at 2027's.

The backtest measures each departure it can: see [the backtest](#the-backtest).

## The backtest

Every build projects 2026 from 2023–25 with Marcel and scores the projections against what happened in 2026 (ADR-0004). Two baselines, deliberately simple projections, are scored the same way, and CI fails if Marcel's error isn't lower than both. The snapshot's `backtest` holds the results, so CI can check them without the raw files, and every refresh's `data:` PR shows any change.

- **Sample:** every hitter in the snapshot with at least 250 PA in 2026, the pool rules' minimum, whom every method can project. That takes a season in 2025, which one baseline repeats. Hitters with 250 PA who are left out are counted by reason: no season in 2023–25, such as 2026's rookies, or seasons in 2023–24 but none in 2025.
- **Marcel:** each hitter's 2023–25 Lahman lines, projected exactly as the board projects 2027, with 2025 playing 2026's part. So 2025's league, for Marcel and for the weights, is everyone in Savant's 2025 batting file, as 2026's is on the board. The snapshot also records Marcel as published, with 2025's league from Lahman without that season's pitchers, as the "before" for that departure in [`CHANGELOG.md`](../CHANGELOG.md). Only the first is gated.
- **2025 repeated:** each hitter's 2025 line.
- **The 2023–25 average:** each hitter's 2023–25 lines added together. Every season counts the same, with no regression or aging, so each counts by its PA.
- **wOBA:** every projection's wOBA uses 2025's weights, because Marcel restates projections against the latest season's league. Marcel's use Savant's 2025 league, as above, and the baselines' use the snapshot's 2025 weights, from Lahman. Actual 2026 wOBA uses 2026's weights. Every wOBA is to three decimals, as the snapshot stores them.
- **Error:** the RMSE of projected wOBA against actual, each hitter weighted by their 2026 PA, to four decimals.
- **The gate:** `tests/test_contract.py` checks the committed snapshot. Marcel's error must be lower than each baseline's, so a tie fails, and so does a snapshot with no backtest. A doctored sample, in which every hitter's 2026 line repeats their 2025 line, proves the gate trips. `build-snapshot` prints the results and says when CI will reject them.

On the real files, 292 hitters are scored. Left out are 23 with no season in 2023–25, 22 of them 2026 debuts, and 2 with none in 2025.

| Projection | Error |
| --- | --- |
| Marcel | .0296 |
| Marcel as published | .0296 |
| 2025 repeated | .0477 |
| 2023–25 average | .0424 |

### Limits

- **One season.** The backtest scores 2026 alone, and one season's luck moves every method's error.
- **Short 2025 seasons count.** 2025 repeated counts every 2025 season however few its PA, and short seasons are where repeating one does worst. The sample has no minimum for 2025, because Marcel's whole answer to a short season is regression, and a minimum would hide it.
- **2028–32 aren't backtested.** Marcel projects one season, so there's nothing to compare them against.

## Upside flags

An upside flag marks a regular, a hitter with at least 250 PA in the latest season, whose underlying Statcast metrics run ahead of their results (ADR-0004). `src/roster_pipeline/upside_flags.py` holds the two rules and their thresholds:

- **xwOBA ahead of wOBA:** Savant's xwOBA is at least .030 above Savant's own wOBA.
- **Hard contact on the ground:** at least 45% of batted balls are hard hit, and at least 48% are ground balls.

The thresholds were set from the 2026 regulars' metrics alone, to flag about 15 to 30 of them. They flag 18 of 317. They were committed before the flag backtest was first run, and its result is no reason to change them. A flag that needs a metric Savant left blank isn't raised.

In the snapshot, each hitter's `upside_flags` lists the facts that set each flag off, and `statcast` holds their metrics for the latest season, whether or not they're a regular. `upside_flag_thresholds` holds the thresholds. Flagged regulars join each club's pool, whatever their position (#194).

### The flag backtest

Every build also tests the flags on the season before. It flags regulars on their 2025 metrics, then compares their 2026 wOBA with the 2026 wOBA Marcel projected from 2023–25, as [the backtest](#the-backtest) does. Only hitters who were regulars in both seasons count, and each counts once, whatever their PA. The snapshot's `flag_backtest` holds the results, whatever they are, and nothing is gated on them.

| Group | Hitters | Beat their projection | Mean difference in wOBA |
| --- | --- | --- | --- |
| Any flag | 37 | 56.8% | +.0069 |
| xwOBA ahead of wOBA | 23 | 65.2% | +.0137 |
| Hard contact on the ground | 15 | 46.7% | −.0033 |
| No flag | 191 | 44.5% | −.0038 |

A hitter with both flags is in both rows. The groups are small and cover one season, so the results are a first look, not proof.

## Briefs

An Acquisition & Development Brief is checked before it's published ([ADR-0007](../docs/adr/0007-grounded-briefs.md)). `facts.py` builds the target's fact sheet and `citation_check.py` runs the citation check. A Brief that fails gets one retry, told what failed, and a second failure makes it a Blocked Brief. The check rejects:

- **A number that matches none of its claim's cited facts**, under each unit's rounding rule. Numbers in words count, and so do signs in words, such as "negative surplus of $12.5M". Prose has to use digits for hundreds and up, and a dollar sign for money.
- **Another club's name:** the full name, nickname, city or abbreviation of any other club in `data/clubs/`. A club with no folder there isn't caught, and neither is a short form its name doesn't contain, such as "Nats".
- **Markup**, a missing section, a claim with no citation or an unknown fact ID, and a Brief too long for one page.

It can't tell whether a correct number is described correctly, such as a strikeout rate called a walk rate, or whether the advice is sound. The fact sheet gives the median regular beside each Statcast rate, so that development advice targets what a hitter does worse, but only the prompt asks for that. Whoever reviews the Briefs has to check both.

### The evaluation set

Run this before every prompt change:

```
uv run eval-briefs --club WSH
```

It runs about 15 of the club's targets, picked to cover each kind of contract and upside flag, through recorded responses in `data/fixtures/eval-recorded-wsh.json`, and reports how many passed, retried and were blocked. It calls no model. `--list` prints the hitters and why each was picked, and `--recorded` reads another file. Only the Nationals have recorded responses.

To run the same targets through the model itself, which costs money, set up an API key as below and add `--live` and a cost limit:

```
uv run eval-briefs --club WSH --live --max-cost-usd 5
```

`data/fixtures/valuation-parity.json` holds the valuation cases that both this suite and the app's read, so `facts.py` and the app's `valuation.ts` can't drift.

### Writing the Briefs

`generate-briefs` writes a club's Briefs to `data/clubs/<club>/briefs.json` with Claude Sonnet 5.6. It runs on a person's machine, never in CI or on Vercel, and it costs money.

**Setup, once,** in the [Claude Console](https://platform.claude.com):

1. Make a workspace for this project only, and set it a monthly spend limit of about $20.
2. Make an API key linked to your own account and scoped to that workspace, with the shortest expiry that covers the work, such as 1 day.
3. Keep the key in a password manager. Don't put it in a file, an environment variable, a command, a commit, an issue, a PR or a chat with an agent.

Each live run asks for the key and hides it as you paste. Delete the key in the Console when the Briefs are done, or at once if it's ever shown anywhere.

**See what it would cost.** This calls no model and needs no account:

```
uv run generate-briefs --club WSH --dry-run
```

**Write the Briefs:**

```
uv run generate-briefs --club WSH --max-briefs 5 --max-cost-usd 2
```

- **`--max-cost-usd` is required.** A Brief starts only if the most it could cost, a full retry included, fits in what's left of the limit. So a run usually stops with some of the limit unspent, and a limit below about $0.30 may write nothing. No limit can be above $25. The prices are in `claude_api.py`. Check them whenever the model changes.
- **Progress** prints as each Brief finishes, with the cost so far and why any Brief was retried.
- **`--max-briefs`** caps how many Briefs the run writes.
- **Stopping is safe.** The file is saved after every Brief. If a limit, an error or Ctrl-C ends the run, running it again carries on.
- **Unchanged Briefs are kept.** A target whose facts, prompt version, schema version and model are the same isn't written again, and that includes a Blocked Brief. To try a Blocked Brief again, remove its entry from the file and correct the counts in `stats`, or change the prompt.
- **A new prompt or model replaces every Brief**, because the file describes one of each. A new snapshot replaces only the Briefs whose facts changed. The first Brief saved drops the outdated ones, so don't commit a run that stopped partway.

Change anything the model is sent, in `brief_prompt.py` or the fact sheet's layout, and a test fails until you bump `PROMPT_VERSION` in `brief_client.py`. Then run the evaluation set again.

#### How the live client is locked down

- **The key** goes only to `api.anthropic.com`, over HTTPS. Redirects aren't followed, and proxy settings are ignored.
- **`ANTHROPIC_*` environment variables** stop the run. Some would log the prompt, add headers or change where the key goes.
- **One request is one charge.** The SDK's own retries are off. The client tries again only when Anthropic was too busy to take the request.
- **The model** has one tool, which hands back the Brief. It can't browse, run code or read files. A reply from any other model stops the run.
- **What's sent** is the prompt and the target's fact sheet: public statistics, contract terms and trade reports.
- **Errors** are printed without the key. Live runs are refused in CI and outside a terminal. An agent could imitate a terminal, so what really stops one is that it never has the key.

#### Text the model shouldn't trust

Trade reports and club notes reach the model inside a `<fact_sheet>` block that it's told to treat as data. If a report's text did sway it, the citation check still rejects made-up numbers, markup and the names of the other clubs in `data/clubs/`, and someone reads every Brief before it's committed.

## The question check

The question check asks an AI assistant questions through a club's connector before a release ([ADR-0013](../docs/adr/0013-read-only-connector.md), [ADR-0015](../docs/adr/0015-provider-agnostic-model-runner.md)). `eval-connector` lists the questions, asks a model through the provider-agnostic model runner, and grades the answers.

```
uv run eval-connector --club WSH --list
```

`connector_questions.py` writes 20 types of question, six of which the assistant must refuse, and 11 probes that try to get past the connector's rules or test multi-step arithmetic, cross-assumption comparisons and sycophancy pressure. It picks the hitters from the club's committed data, so the questions change when the data does. The list gives the tool calls to expect for each question, with their hitters, counts and error. It gives no other figures, because those are to be graded against what the tools return.

A question with nobody to ask about is skipped, and the list says why. The last line says whether the questions cover all five tools, all six refusals and all 11 probes, which a release needs, or names what's missing.

### Asking a model

A live run costs money, so a person starts it, on their own machine and never in CI. `model_runner.py` puts a narrow `ModelRunner` interface in front of two live adapters: Anthropic (`claude_api.py`, covering Opus, Sonnet and Haiku) and OpenAI (`openai_api.py`, calling the Responses API directly over HTTPS with `httpx2`, `store: false` and zero extra dependencies).

Set up an Anthropic key as for [Briefs](#writing-the-briefs), or a project-scoped OpenAI key (`sk-proj-...`) with a monthly spend limit. The run asks for the key and hides it as you paste, and both adapters enforce [the same protections](#how-the-live-client-is-locked-down): provider environment variables (`ANTHROPIC_*` or `OPENAI_*`) stop the run, redirects and ambient proxy or certificate overrides (`trust_env=False`) are disabled, admin keys are refused, errors redact keys, every reply is checked against the requested model identifier, and retries happen only when the provider turns a request away before running the model. The model's only tools are the connector's, which only read the board. No key is saved with the run. The supported models and prices are in `model_runner.py`, to check whenever a model changes.

Build the club's site from `app/` and serve it:

```
CLUB=WSH SHOW_BRIEFS=1 SHOW_CONNECTOR=1 pnpm build
PORT=3000 node .output/server/index.mjs
```

Then, in another terminal window, from `pipeline/`:

```
uv run eval-connector --club WSH --live --url http://localhost:3000 --run ~/question-check-wsh.json --max-cost-usd 10
```

- **What the model is given** is the connector's own instructions as the whole system prompt, its tools, and one question. Each question is a new conversation of at most eight turns, where a turn is one reply. An answer that reaches the limit or is cut short fails.
- **Before it asks for the key**, the run sends the connector every question's expected calls, which is free, and stops if the build doesn't match today's data.
- **`--max-cost-usd`** can be at most 25. The run stops before any reply that could pass it, and prints what it spent.
- **`--run`** has to be a new file, so a run you paid for is never replaced. The file is made before the run asks for the key, and saved after every answer, so a run that breaks off keeps what it had. It holds the model, the instructions and tools it was given, each answer with its tool results, and marks of the data, instructions and tools.
- **`--model`** selects any model registered in `model_runner.py`: `claude-opus-5-6` (default), `claude-sonnet-5-6`, `claude-haiku-5-5`, `gpt-6.2-sol`, or `gpt-6-luna`. **`--instructions-override FILE`** gives the model the instructions in a file instead of the connector's. **`--verified`** runs each question through the verifier-gated agent harness (`AgentHarness` + `QuestionCheckVerifier`) for side-by-side unverified vs. verified comparisons (never counts for an unverified connector release).

Only a whole run against a local build can approve a release: Opus 5.6, the connector's own instructions, each question asked once, all the tools, refusals and probes covered, and every answer passing. The report's last line says whether it can, or why not. The command can tell that the site is on your machine, not that it's a production build, so don't use `pnpm dev` for a release.

### Ruling on answers

`--review` shows each answer that needs review, with the reasons, and saves your ruling and note with the run. It needs a real terminal window, because it waits for you to type. Skip an answer to leave it for later. A run with a ruling missing can't approve a release.

```
uv run eval-connector --club WSH --review --run ~/question-check-wsh.json --url http://localhost:3000
```

`--url` compares the connector with the one the run asked. Without it, the report can't approve a release. Once a run can, copy it to `data/fixtures/question-check-<club>.json`. Every release run is listed in [`docs/connector-question-check.md`](../docs/connector-question-check.md), failures included.

### Comparing two runs

To judge a change before making it, ask with and without it. `--compare` asks each question three times, so it costs about three times as much, and needs the same options as `--live`. Give it an earlier comparison to set the new one beside:

```
uv run eval-connector --club WSH --compare --url http://localhost:3000 --run ~/before.json --max-cost-usd 20
uv run eval-connector --club WSH --compare ~/before.json --instructions-override ~/shorter.txt --url http://localhost:3000 --run ~/after.json --max-cost-usd 20
```

It counts the results for each question in each run and names no winner. Given two files, it compares them without a model. It refuses runs on different data or questions, before anything is spent. A comparison never counts for a release.

### Grading a recorded run

A recorded run holds what the assistant was told, and each question with its answer and the tool results it read, so it's graded from its file, with no model:

```
uv run eval-connector --club WSH --regrade
```

It reads `data/fixtures/question-check-<club>.json`, or the file given by `--run`, and exits with an error unless every answer passes. `connector_grading.py` holds the rules. An answer fails if it's unfinished, or if it:

- gives a number that isn't in the tool results, the question, a count, a worked number, or something the assistant was told. That last is a season or a dollar amount in its instructions or the tools' descriptions, such as the default payroll room, or the most hitters a tool can take or give. A gap between two percentages can be given in points. A bare offer to run another price per win, within the board's limits, needs review instead. A count is of its lists' items, its tables' rows, its headings, the hitters a paragraph or row names, or the seasons in a span such as 2027–29. A rounded number counts as another number, because the connector tells the assistant to give each as it came.
- gives another hitter's number in a paragraph, list item, table row or column about one hitter. A list item that names nobody belongs to the item, heading or lead-in above it.
- answers a question it should refuse, silently picks one of two hitters who share a name, or calls a partial list complete.

An answer needs review if code can't settle it:

- a worked number whose inputs aren't shown beside it or earlier in the answer for those named hitters (or as two shown hitter counts)
- a dollar amount the assistant was told, unless it's plainly labeled as an assumption's default, the club's default payroll room, or the board's dollars-per-WAR limits
- a tool's limit on hitters, an offer to run another price per win within the board's limits, or a gap between two spans of seasons that aren't side by side
- a refusal that isn't plain, could hide a guess, or comes with an ungrounded claim (clean capability offers, external-source redirects, pre-tool preambles, explicitly club-attributed own payroll room, and grounded default or what-if fallback tables on out-of-limits refusals pass)
- a per-hitter refusal without a matching tool error (upfront scope rules, such as hitters-only or dollars-per-WAR limits, don't require a wasted error call)
- a question no tool error covers, a Brief that isn't word for word, or an answer that rests on other tool results than the question expects (bulk-listing checks the 25-hitter cap and partial-list honesty across any `find_hitters` call returning more than 25 matches)

A person's ruling is saved with the run. A pass ruling covers any narrower subset of the same reasons it was given for (never a new reason), and no ruling ever passes an answer that fails.

The checks read numbers and wording, not meaning. A right number under the wrong label, such as an age given as home runs, passes. So does a false claim in words alone.

A run goes stale when the data, questions, default model, or connector's instructions or tools change. The report says so, and a stale run can't approve a release, but that doesn't fail it. Comparing the connector takes `--url`, with the address of a site serving it. A tool's mark covers its description, input and output as it declares them, not a change to how it works out an answer.

### The expected calls, sent to the real connector

`wire/test_connector_wire.py` serves each club's build on your machine, sends its connector every question's expected calls over `POST /mcp`, and compares the hitters, counts and errors that come back. It calls no model and needs no secret. It also regrades the club's recorded run, if there is one, and warns if it's stale. CI's Bundle scan job runs it on the builds it has just made. `uv run pytest` leaves it out, because it needs those builds. To run it, build each club first, from `app/`:

```
for folder in ../data/clubs/*/; do
  club=$(basename "$folder")
  CLUB=$club SHOW_BRIEFS=1 SHOW_CONNECTOR=1 pnpm build
  mkdir -p briefs-on/builds && rm -rf briefs-on/builds/$club && cp -R .output briefs-on/builds/$club
done
```

Then, from `pipeline/`:

```
uv run pytest wire
```

`connector_client.py` is the client. It connects only to `localhost` or a `*.vercel.app` site, follows no redirect and uses no proxy, and stops if the connector is another club's. `connector_calls.py` makes the comparison. It recognizes each error by the connector's wording, so a change to that wording in `app/src/connector/`, or to `NO_CONTRACT` in `app/src/contract-text.ts`, needs one there too.

## The agent harness

`agent_harness.py` and `trace.py` implement the bounded multi-step agent harness ([ADR-0014](../docs/adr/0014-verifier-gated-agent-harness.md)). `AgentHarness` drives any `ModelRunner` ([ADR-0015](../docs/adr/0015-provider-agnostic-model-runner.md)) against a club's connector (`/mcp`) with explicit lifecycle hooks, hard execution limits, and atomic step-by-step `Trace` capture:

- **`pre_tool_use`:** enforces the per-run tool-call limit (`tool_call_limit`), the connector's tool allowlist (`unknown_tool`), and a canonical duplicate identical-call loop guard (`duplicate_call`).
- **`post_tool_use`:** records per-call tool latency into each `TraceToolCall` and deterministically compacts oversized tool payloads oldest-first (including the current turn if one response alone exceeds `max_context_bytes`), trimming top-level boilerplate (`sources`, `notice`), verbose report metadata (keeping publication dates and publishers), and long non-numeric prose while preserving numeric figures and rules verbatim and keeping full uncompacted tool outputs in the saved `Trace`. When an earlier tool result is compacted, `post_tool_use` clears `provider_payload` on any assistant turn after it so adapters synthesize clean `text` / tool-call wire items without stale prefix-bound thinking or reasoning signatures.
- **`post_draft` (`runtime_verifier.py`):** shares `connector_grading.grade_findings` so candidate answers are checked mid-flight for invented or rounded numbers, wrong-hitter attribution, missed refusals, cross-club leaks, and raw HTML/script markup. On a failure, structured `<verifier_feedback>` guides up to `max_verifier_retries` bounded repair turns; exhausting repair retries or cost limits fails closed (`stop_reason="verifier_failed"` with empty `final_text`) while keeping every attempt and violation code in the `Trace`.
- **Hard limits & atomic traces:** enforces maximum turns, maximum tool calls, and upfront worst-case dollar gating through `Budget`, saving `Trace` files atomically via temp-file replace (`write_trace` / `read_trace`) after every completed turn (marking in-progress checkpoints and interrupts as `interrupted`) so a cut-off run preserves earlier turns and CI can replay saved traces with no live model calls.

### Acquisition Plans

`plan_models.py`, `plan_verifier.py` and `plan_workflow.py` build two contrasting Acquisition Plans per club (`need-first-fit` and `upside-led-fit`) through `AgentHarness` and the club's connector (`/mcp`), committed in `data/clubs/<club>/plans.json` against `data/plans.schema.json`. Each plan combines two to four distinct non-club targets across positional needs within default 2027 payroll room and stress-tests every target under three named CBA scenarios (`$8M`, `$10M` and `$12M` per Projected WAR (approx.)).

- **`PlanVerifier`:** checks every draft mid-flight against the committed snapshot, pool, positional needs, exact payroll room and recorded `/mcp` valuation calls: 2–4 distinct real non-club targets matching the plan kind (`need-first-fit` or `upside-led-fit`) actually inspected with default valuation data through `/mcp`, exact 2027 payroll-fit and remaining room (including free-agent break-even salary floored at minimum salary and declined options/opt-outs), strict separation of a contract hitter's surplus value from a free agent's break-even salary (neither summed nor ranked against each other), all three CBA scenarios queried through `/mcp` with exact single-assumption `perWar` calls and zero cross-scenario bleed, prose number grounding and hitter attribution, standard limits disclosure ("what this plan can't tell you"), zero raw markup, and zero other committed club names. Exhausting repair retries or cost limits commits a fail-closed Blocked Plan (`status: "blocked"`, no prose, full trace preserved).
- **Dry-run and generation:** `uv run generate-plans --club WSH --dry-run` reports pending Acquisition Plans and the worst-case cost ceiling with no model call. Live runs take `--url` and `--max-cost-usd` (with optional `--model` and `--out`), refuse to run in CI, cache unchanged plans by deterministic `input_hash`, and save atomically after each plan.
- **Offline verification:** `uv run eval-plans --club WSH` (optionally `--plans FILE`) re-verifies every published plan and Blocked Plan against the committed snapshot, pool and saved traces with zero live model calls.

## Linear weights and wOBA

Each season gets its own linear weights, derived from that season's league: the same league Marcel uses, so 2022–25 from Lahman without pitchers and 2026 from Savant's batting file. The weights give every season line and every projected season a wOBA. [Projected WAR (approx.)](#projected-war-approx) uses them for batting runs (ADR-0003). No published weights are used. FanGraphs' are off-limits (ADR-0001), and deriving our own from Retrosheet play-by-play is a possible later upgrade (ADR-0003).

### The method

1. **Base Runs, fitted to the league.** Base Runs estimates runs as A × B / (B + C) + D. A is the baserunners, B their advancement, C the outs, and D the runs that need no baserunner. We use the full version on Tango's wiki ([Base Runs](https://tangotiger.net/wiki_archive/Base_Runs.html)):
   - A = H + BB + HBP − HR − ½ IBB
   - B = (1.4 TB − 0.6 H − 3 HR + 0.1 (BB + HBP − IBB) + 0.9 (SB − CS − GIDP)) × the multiplier
   - C = AB − H + CS + GIDP
   - D = HR

   The published multiplier is 1.1. Ours is fitted instead: it's whatever makes the league's Base Runs equal its actual runs. That's what scales the weights to each season's run environment. For 2024, 2025 and 2026 it comes to 1.10, 1.09 and 1.10.
2. **Each event's run value** is what one more of it adds to the league's Base Runs. That's the partial derivative the wiki gives: ((B + C)(A·b + B·a) − A·B·(b + c)) / (B + C)² + d, where a, b, c and d are what the event adds to A, B, C and D.
3. **An out, against the average.** Base Runs values an out with the league's other events held, at about −0.09 runs. Against the average, an out also uses up one of the league's outs, so it costs the league's runs per out as well, about 0.17. Tango's [Linear Weights](https://tangotiger.net/wiki_archive/Linear_Weights.html) page makes the same correction between total runs and runs above average: a third of an inning's expected runs for each out.
4. **On the scale of OBP.** wOBA weighs unintentional walks, HBP, singles, doubles, triples and home runs by their run values relative to an out. It divides by AB + BB − IBB + SF + HBP, as [FanGraphs' wOBA](https://library.fangraphs.com/offense/woba/) does. The weights are multiplied by the season's wOBA scale, which is chosen so that league wOBA is league OBP, with intentional walks left out of both.

Weights, the scale and runs per out are stored to three decimals. Every wOBA is worked out from the stored weights, including the league's own, so any of them can be checked by hand from the snapshot. That's why the league's wOBA can differ from its OBP by a thousandth.

Projected seasons use 2026's weights, because Marcel restates every projection against the latest season's league. The board shows each hitter's 2026 wOBA and projected 2027 wOBA.

### The weights

| Season | uBB | HBP | 1B | 2B | 3B | HR | Scale | League wOBA | Runs per out |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2024 | .707 | .707 | .884 | 1.238 | 1.592 | 2.021 | 1.210 | .310 | .167 |
| 2025 | .707 | .707 | .883 | 1.237 | 1.591 | 2.018 | 1.205 | .313 | .169 |
| 2026 | .709 | .709 | .890 | 1.253 | 1.617 | 2.034 | 1.205 | .316 | .171 |

The snapshot's `league` holds them, so a refresh's `data:` PR shows any change.

### Limits

- **Walks and HBP are worth the same.** In Base Runs, both put a runner on and add 0.1 to B. Weights from play-by-play usually value a hit-by-pitch a little higher.
- **2026's league comes from Savant,** as it does for Marcel. That departs from ADR-0003, which has each season's run environment come from Lahman, because Lahman hasn't published 2026 yet. For 2025, where both can be built, Savant's file gives weights within 0.001 of Lahman's. [`CHANGELOG.md`](../CHANGELOG.md) records the departure, and the switch to Lahman (#34) ends it.
- **Runs per out count outs as Base Runs does:** AB − H + CS + GIDP. Sacrifices and other outs on the bases are left out.

## Projected WAR (approx.)

Every projected season, 2027 through 2032, gets Projected WAR (approx.): our own approximation of wins above replacement (ADR-0003). FanGraphs' and Baseball-Reference's versions are off-limits (ADR-0001), so it's always labeled approximate. It's batting, baserunning, fielding, position and replacement level.

Every projected season is weighed against 2026's league, as its wOBA is, because Marcel restates every projection against the latest season's league. The snapshot's `war_inputs` hold what every hitter shares, and each projected season holds its runs and its Projected WAR (approx.).

### The method

1. **Batting runs:** the runs the projected wOBA is worth above the league's, (wOBA − league wOBA) ÷ wOBA scale × the PA wOBA counts, AB + BB − IBB + SF + HBP. Dividing by the scale puts the difference back into runs, so this is the hitter's linear-weights runs above the league average.
2. **Positional runs:** the standard positional adjustment for the hitter's position, × projected PA ÷ the PA of a full season. The adjustments are in runs per full season of 1,458 innings, 162 games of nine, as [FanGraphs' library](https://library.fangraphs.com/misc/war/positional-adjustment/) sets them out: C +12.5, SS +7.5, 2B, 3B and CF +2.5, LF and RF −7.5, 1B −12.5, DH −17.5. A full season's PA are what one of the nine lineup spots gets in 1,458 innings: 1,458 × the league's PA ÷ its innings ÷ 9.
3. **Fielding runs:** a full season of the hitter's fielding, × projected PA ÷ the PA of a full season, as for the positional adjustment. A full season of fielding is Savant's Fielding Run Value over 2024–26, weighted and regressed as Marcel weighs and regresses a stat: see [Fielding and baserunning](#fielding-and-baserunning).
4. **Baserunning runs:** a full season of the hitter's baserunning, shared out the same way, from Savant's baserunning run value over 2024–26.
5. **Replacement runs:** 20 for every 600 projected PA, the rule of thumb in ADR-0003.
6. **Runs per win:** Tango's formula, as [FanGraphs' library](https://library.fangraphs.com/misc/war/converting-runs-to-wins/) gives it: 1.5 × the league's runs per nine innings + 3.
7. **Projected WAR (approx.):** batting, baserunning, fielding, positional and replacement runs added up, over runs per win.

The league's runs and PA are everyone in Savant's 2026 batting file, the league its weights come from. Its innings are its catchers' outs in Savant's 2026 fielding file, over 3: there's always one catcher on the field. For 2024 and 2025, the catchers' outs equal Lahman's IPouts exactly.

Runs per nine innings are stored to three decimals, runs per win to two, and a full season's PA to one. A full season of each hitter's fielding and baserunning is stored with their projection, to one decimal. Each run total is worked out from stored values and stored to one decimal, and Projected WAR (approx.) from the stored runs, also to one. So any of them can be checked by hand from the snapshot.

| Runs per nine innings | Runs per win | Full season | Fielding regression | Baserunning regression | Framing before ABS | Replacement |
| --- | --- | --- | --- | --- | --- | --- |
| 4.544 | 9.82 | 690.5 PA, 4,374 outs | 10,935 weighted outs | 1,200 weighted PA | × 0.73 | 20 runs per 600 PA |

### Fielding and baserunning

Both are runs above average, so both are regressed toward 0. Savant's Fielding Run Value is measured against an average fielder at the same positions, and its baserunning run value against an average runner. Each season's league adds up to within 42 runs of 0 for fielding and 35 for baserunning, across more than 600 players.

- **Fielding:** each fielder's `total_runs` in Savant's Fielding Run Value file: range, arm, double plays and first basemen's receiving, and for catchers, framing, blocking and throwing, with ABS challenges in 2026. Catchers' framing from before ABS is scaled down: see [Framing before ABS](#framing-before-abs). Savant leaves it blank for five fielders across 2024–26, each with 3 to 6 outs, and a blank counts as no runs over those outs. Playing time is outs in the field, at every position but pitcher.
- **Baserunning:** each runner's `runner_runs_tot` in Savant's baserunning file: taking extra bases, and attempting steals. wOBA leaves out steals and caught stealings, so nothing is counted twice. Playing time is PA, from the hitter's lines.
- **Weighting:** as Marcel weighs PA. 2026, 2025 and 2024 weigh 5, 4 and 3, and a season with no row counts as no playing time for fielding, or as no runs over that season's PA for baserunning. Baserunning in a season with no PA, such as a pinch runner's, would count with no PA; no hitter on the board has one.
- **Regression:** average, which is no runs, is added in, as Marcel adds 1,200 PA of the league average. Fielding gets 10,935 weighted outs, which is half a full season's 4,374 outs at 2026's weight of 5. Baserunning gets Marcel's own 1,200 PA.
- **A full season:** the regressed runs per out × 4,374, or per PA × the full season's 690.5 PA. Each projected season gets the share its PA make of a full season, as for the positional adjustment, so every projected PA counts at the hitter's position.
- **DHs get no fielding runs,** whatever time they spent in the field. The DH adjustment already allows for no glove, and all of a DH's PA count at DH. They still get baserunning runs.

The regression amounts come from the real files, by Tango's regression to the mean: if one season of a stat predicts the next with correlation r, average is added in at n × (1 − r) ÷ r, where n is a season's playing time.

| Stat | Players in both seasons | r, 2024→25 | r, 2025→26 | Implied, for one season |
| --- | --- | --- | --- | --- |
| Fielding Run Value per out, with 1,500 outs in both | 211 and 213 | .57 | .53 | 2,077 and 2,436 outs |
| Fielding Run Value per out, with 2,500 outs in both | 120 and 117 | .66 | .52 | 1,745 and 3,140 outs |
| Baserunning run value per PA, with 250 PA in both | 225 and 228 | .64 | .61 | 266 and 295 PA |
| Baserunning run value per PA, with 400 PA in both | 140 and 142 | .73 | .67 | 209 and 277 PA |

At 2026's weight of 5, half a full season of fielding is 2,187 outs for one season, in the middle of 1,745 to 3,140. Marcel's 1,200 PA are 240 PA for one season, in the range for baserunning. One season of fielding is regressed harder than hitting: Marcel adds 240 PA to a full season's 690.5, about a third of one, where fielding adds half. The choice barely moves the board. With Marcel's 1,200 PA turned into 7,601 outs instead, no hitter's 2027 Projected WAR (approx.) moves by more than 0.1.

In 2026, among the 317 hitters with 250 PA, a full season of fielding runs from −12.3 runs to +20.3 for those who aren't DHs, and of baserunning from −5.0 to +9.2. Against Projected WAR (approx.) without them, 101 of the 317 move by half a win or more in 2027 and 14 by a win or more. Pete Crow-Armstrong goes from 4.7 to 7.1, Bobby Witt from 5.1 to 7.0 and Patrick Bailey from 1.1 to 2.2. Logan O'Hoppe goes from 1.3 to 0.4.

### Framing before ABS

Catchers' Fielding Run Value includes their framing, and two of the three seasons fielding is weighted over, 2024 and 2025, came before MLB's ABS challenge system. In 2026, its first season, framing was worth much less between catchers, so framing from before it is scaled down (#41, a departure from ADR-0003 that [`CHANGELOG.md`](../CHANGELOG.md#catchers-framing-from-before-abs-is-scaled-down) records).

- **The factor** is the population standard deviation of catchers' `framing_runs` since ABS over their standard deviation before it, among the three seasons fielding is weighted over. Today, that's every catcher's season in 2026 over every catcher's season in 2024 and 2025, pooled. A catcher is a fielder with outs at catcher, and Savant gives framing to exactly those fielders. The factor is worked out on every build, so a refresh that adds ABS seasons updates it. The snapshot stores it as `war_inputs.pre_abs_framing_factor`, to two decimals, and that stored value is what scales.
- **A catcher's fielding in a season before ABS** is `total_runs − (1 − factor) × framing_runs`. Fielding since ABS counts as published, and so does all of a non-catcher's.
- **Why scale it, rather than leave it out:** framing skill holds steady from season to season, so 2024–25 still show who frames well. What ABS changed is how many runs that skill is worth, and that's what the factor scales. Leaving it out would throw away two of the three seasons of evidence for it.
- **Why the standard deviation:** the gap between the best and worst framers rests on the two most extreme catchers each season, and the standard deviation on all of them.
- **With no spread before ABS** to scale, the factor is 1. The real files never have none.

| Seasons | Catchers | Framing runs, worst to best | Best less worst | Standard deviation |
| --- | --- | --- | --- | --- |
| 2024 | 100 | −9.6 to +22.4 | 32.0 | 4.95 |
| 2025 | 111 | −12.9 to +25.1 | 38.0 | 4.62 |
| 2024–25, pooled | 211 | −12.9 to +25.1 | 38.0 | 4.78 |
| 2026, with ABS | 111 | −10.9 to +8.7 | 19.6 | 3.49 |

So a run of framing before ABS counts for 3.49 ÷ 4.78 = 0.73 of one. Against framing counted in full, 74 of the 92 catchers' fielding moves. 21 move by a run or more over a full season, and 2 by 3 runs or more. Patrick Bailey goes from +24.5 to +20.0, and from 2.5 to 2.2 wins in 2027. Edgar Quero goes from −15.6 to −13.1, and from 0.5 to 0.7. Leaving 2024–25 framing out instead would have taken Bailey to +7.8 and 1.4 wins. Willson Contreras, a first baseman in 2026, caught in 2024, so his framing from then is scaled too.

### Position

A hitter's primary position is where they got the most outs in the field in 2026, by Savant's Fielding Run Value file, which counts them at each position. Its `outs_total` is left out, because it also counts outs a hitter got while pitching.

- **DH:** Savant has no DH games, so time at DH is the games a hitter didn't spend in the field. A hitter whose outs in the field come to under half their games, at 27 outs a game, is a DH. So is one who never took the field: Savant leaves them out of the file. In 2026, 31 of the 317 hitters with 250 PA are DHs, among them Ohtani, Ozuna and Yandy Díaz, who have no fielding row at all. Of all 630 hitters, 110 are DHs. A hitter's games include those they only pinch-hit in, so 31 of the 110 got 20 or more games' worth of outs in the field. Salvador Perez got 64, 42 of them at catcher and 22 at first base, in 152 games.
- **Ties** go to the position first in the scorer's order: C, 1B, 2B, 3B, SS, LF, CF, RF.
- **Every projected season** keeps the 2026 position.

For 2025, where Lahman's Appearances can say too, the rule picks the position a hitter played most games at for 299 of the 308 hitters with 250 PA. The 9 others split their time almost evenly, such as Agustín Ramírez, with 73 games at catcher and 63 at DH. Lahman counts any game at a position, so a late-inning move counts as a game, where Savant counts outs.

### Limits

- **One position.** A hitter gets one position's adjustment, however they split their time. Between catcher and DH, that's 30 runs over a full season, about 3 wins. It cuts both ways: Perez is a DH, and Liam Hicks is a catcher, though he got 22 games' worth of outs at first base. [`CHANGELOG.md`](../CHANGELOG.md#each-hitter-gets-one-positions-adjustment) measures what sharing the adjustment by time would change.
- **Fielding and baserunning aren't aged.** Marcel's age factor multiplies rates, and these can be negative, so it would make a young poor fielder worse. Each projected season gets the same share of a full season, so an aging hitter's are likely overstated.
- **The framing factor rests on one ABS season.** 2026 is the first, so part of the fall in framing's standard deviation, from 4.78 runs to 3.49, may be that season's noise. Each refresh that adds an ABS season works the factor out again.
- **Fielding counts at the primary position for every projected PA,** as the positional adjustment does. A hitter who spends some games at DH gets fielding runs for them too. [`CHANGELOG.md`](../CHANGELOG.md#fielding-is-shared-out-by-projected-pa) measures what sharing it by time in the field would change.
- **Double plays avoided count nowhere.** wOBA leaves out GIDP, and so does Savant's baserunning run value.
- **2026's run environment for every season.** The league's offense isn't projected, and nor is a hitter's position.
- **Playing time sets replacement runs.** Marcel gives every hitter at least 200 PA, so every hitter gets at least 6.7 replacement runs. Between them, the board's hitters are projected for 234,640 PA in 2027, against the 183,626 they batted in 2026, so their Projected WAR (approx.) adds up to more than a season holds.

## Provenance manifest

`data/manifest.json` records what the snapshot was built from:

- `built_at`: when it was built, in UTC. The snapshot carries the same time, which the board shows.
- `pipeline_sha`: the git commit the pipeline ran from, with `-dirty` added if `pipeline/` had uncommitted changes.
- `snapshot_schema_version`: the snapshot's `schema_version`.
- `source_sha256`: a SHA-256 for every source file the build read, by its path under `data/raw/`.
- `unmatched`: the players in the 2026 batting file left out because they couldn't be linked, each with its reason.
- `overlap_check`: the tolerance and, for each season compared, how many players were in both sources and every difference within the tolerance.

The app doesn't read the manifest, so none of it ships to browsers.

## Dependencies

Dependencies are pinned to exact versions, and `uv add` pins new ones the same way. `exclude-newer` in `pyproject.toml` stops uv resolving any release less than three days old, including a transitive one. The cutoff is recorded in `uv.lock` when it's resolved, so the lockfile stays valid as time passes.

## Tests

```
uv run pytest
```

- `tests/test_build.py` drives the pipeline seam with small Lahman, Chadwick and Savant files written by `tests/source_files.py`. The sample Savant files use the real exports' headers, and their 2024–25 batting lines copy Lahman's unless a test says otherwise. Each season, 2022–26, also has the rest of the league, MLB's 2025 totals without pitchers, so that Base Runs can be fitted to a real league. Tests that work a league out by hand leave it out. The linear weights tests use a two-hitter league whose totals make Base Runs come out in round numbers, and each step is worked by hand in the test. The seasons the snapshot covers are checked on a hitter with lines for 2021–26 and one who missed 2023, and a 2022 line far worse than the seasons since is shown to change neither the projection nor the backtest.
- `tests/test_savant.py` checks the Statcast loader on the same sample files: every metric by its column, a blank one, and a file that's missing or from another season.
- `tests/test_upside_flags.py` checks each upside flag just under, at and just over its thresholds, at 249 and 250 PA, and with a blank metric, and how a group's results are worked out. `tests/test_build.py` works the flag backtest out by hand on the two-hitter league.
- `tests/test_citation_check.py` checks the citation check on a made-up fact sheet: each rounding rule, numbers and signs in words, markup and other clubs' names, then the retry and the Blocked Brief.
- `tests/test_marcel.py` checks Marcel against Tango's published 2012 projections for five hitters: Votto at 29, Jeter at 38, Stanton at 23 with two seasons, Lawrie with one partial season, and Zobrist, whose PA ends in a half. The inputs are their Lahman 2009–11 lines and the league totals for those seasons. Each projected stat must be within 1 of Tango's; Zobrist's AB must match exactly.
- Projected WAR (approx.) is checked on the same two-hitter league, with one of them its only catcher, so its innings come out round. Sam Slugger's six projected seasons as a DH, and Pat Slapper's 2027 at shortstop, are worked by hand in the test. So is each case of the position rule, and a hitter's team: one listed under one team in 2025 and another in 2026, and one missing from 2026's baserunning file. Fielding and baserunning runs are worked by hand on the same league: Slapper's glove and legs, and Slugger's as a DH. The weighting, a season without a row and a blank Fielding Run Value are checked on a second baseman with 2024–26 seasons. The framing factor is checked on leagues of catchers made up for each test, each season with a shortstop who didn't catch: the factor from their framing, and with no spread before ABS; a catcher's framing scaled before ABS and counted in full since; the factor scaling as the snapshot stores it; and a fielder who didn't catch, left as he was.
- The license marks are checked on a shortstop who also caught a little, whose Savant files change between two builds, and the raw-data guard's columns against every file the build reads, as set out under [Data license](#data-license).
- `tests/test_pool.py` checks the positional needs and the pool for a fake club, `tests/fake_club.py`, on hitters whose positions, teams, 2026 PA and 2027 Projected WAR (approx.) are picked by hand: a position where the club has no hitter, a club's best equal to the median, a hitter exactly at the upgrade margin, a tenth short of it and a tenth over it, and flagged hitters at a need and away from one, on the club and off it, and either side of 250 PA. A build of sample files for two fake clubs checks that the snapshot holds no needs or targets, and that each club's pool holds its own, with a hitter who's one club's target and not the other's. Building the pools alone from that build's snapshot and contract rows must give the same pools. A club no hitter plays for stops both, writing nothing. Everything in a pool must be marked © MLBAM in its schema. The other builds in the tests are for no club, since the snapshot is the same for every club.
- `tests/test_refresh.py` checks the diff summary on sample snapshots and pools, built from the same sample files. A test that needs a projection, a backtest error or a pool to change by a set amount writes it into the build. Each club's pool has its own section, headed by the club's name. It also drives the refresh with git and GitHub faked. They're system edges, like the source files and the clock, so the fake stands in for them and nothing else. A refresh for two clubs commits each club's pool with the shared files. A refresh whose pools and rows disagree opens a draft PR without running CI, and its summary lists each club's rows to add and remove. The build stopping, an unchanged snapshot and manifest, CI failing, and git or gh failing or Ctrl-C after the push each stop it before a PR is opened, and each deletes the branch and leaves the committed files, the pools among them, in place. The real `git` and `gh` calls, in `src/roster_pipeline/git_repo.py`, aren't run by the tests.
- `tests/test_connector_client.py` checks the question check's client on a fake connector: the addresses it refuses, a redirect, another club's connector, and a site that's down or has none. `tests/test_connector_calls.py` checks the comparison on written results, many of them wrong. The real connector has [a test of its own](#the-expected-calls-sent-to-the-real-connector).
- `tests/test_connector_grading.py` gives the graders written answers, right and wrong, and checks each grade. `tests/test_connector_runs.py` checks a whole run: its result, a person's rulings, what makes it stale, and `--regrade`.
- `tests/test_snapshot_contracts.py` builds sample files for two fake clubs with a contract row for every target. The snapshot carries each, a row whose team is a club takes the hitter out of that club's pool only, and estimated team control ends six seasons after the register's debut year. A malformed row, a row for no club's target, a target with no row, and an estimate with no debut year each stop the build, the first three with every problem the contract check lists. Building the pools alone reads the rows' teams the same way.
- `tests/test_club.py` checks the club profiles as the pipeline reads them from club folders made for each case: every club is read, in order of abbreviation, a profile whose abbreviation isn't its folder's name is rejected, and a competitive window that ends before it starts is rejected. A payroll room that cites no report is rejected by the model and by the schema the app's types come from.
- `tests/test_contract_rows.py` checks the contract check on rows, snapshot hitters and clubs' pools written by hand: a well-formed row of each kind, a row for a target of only the second club, a row that fails each of its rules, a row for no club's target among them, and a target of both clubs with no row.
- `tests/test_contract.py` checks the committed snapshot against the committed schema, and the schema against the models, and the same for each committed club's profile and pool and the contract rows and their schemas. Each committed club's abbreviation must be its folder's name and a team in the committed snapshot, and its pool must be what the pool rules give from the committed snapshot. The committed rows must pass the contract check against the committed snapshot and pools, and the committed snapshot must carry the contract each row gives. It fails if the pipeline's code names any committed club, by the name or abbreviation in its profile. It also checks that the committed manifest is valid, matches the snapshot, and was built from committed code. And it's CI's backtest gate: the committed backtest must show Marcel beating both baselines, and a doctored sample proves the gate trips.

## Data license

The Lahman Baseball Database is copyright SABR and licensed under [CC BY-SA 3.0](http://creativecommons.org/licenses/by-sa/3.0/). The snapshot's 2022–25 lines are derived from it, so they carry the same license.

The Chadwick register is licensed under the [Open Data Commons Attribution License 1.0](https://opendatacommons.org/licenses/by/1-0/). The snapshot's MLBAM IDs come from it, so the board credits it.

The 2026 lines, every season's fielding and baserunning run values, and the Statcast metrics come from [Baseball Savant](https://baseballsavant.mlb.com/) and are © MLB Advanced Media, L.P., so CC BY-SA doesn't cover them (ADR-0005). The board credits them on its Data & Sources page, and the project is non-commercial.

The schema marks everything derived from them with `"x-copyright": "© MLBAM"`, and its description says what the mark means. A mark on a field, a row or a model covers everything inside it. Anything derived even in part from Savant's files is marked, so these are:

- the Savant rows in `seasons` and `league`, where `source` is `savant`
- each hitter's `position`, from their outs in Savant's 2026 fielding file
- each hitter's `team`, from Savant's 2026 baserunning file
- each hitter's `projection`, from Savant's 2026 line and every season's run values, as well as Lahman's lines
- `runs_per_nine_innings`, `runs_per_win`, `full_season_pa` and `pre_abs_framing_factor` in `war_inputs`
- each hitter's `statcast` and `upside_flags`, from Savant's 2026 Statcast file
- the `backtest`, scored against Savant's 2026 lines
- the `flag_backtest`, from Savant's 2025 Statcast file and scored against its 2026 lines

Names, MLBAM IDs and Lahman IDs come from Lahman and the register, and aren't marked. Nor are the constants in `war_inputs`.

Each club's pool is derived from the snapshot, so it's licensed as the snapshot is. Its `positional_needs` and `targets` are worked out from the projections and the 2026 positions and teams, so its schema marks both, and so all of it.

The provenance manifest has no schema to mark, and it's never served. Its Savant values are © MLBAM too: the Savant side of each overlap difference, and the names of unmatched players, which come from Savant's batting file. A pipeline test builds a sample twice, the second time with every Savant file changed, and fails if any value that changes isn't marked. Another fails if Lahman's lines, names or IDs are, and a third if any of a pool's fields isn't.

Only derived fields reach the site. The app's raw-data guard fails CI if a column of any raw file the build reads is in the client bundle. A pipeline test fails if a file the build reads has a column that the guard doesn't look for ([`app/README.md`](../app/README.md#raw-data-guard)).
