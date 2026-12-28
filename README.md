# roster-builder

**Live sites:**

- Washington Nationals: https://roster-builder-six.vercel.app
- Detroit Tigers: https://roster-builder-det.vercel.app

## Releases

The board ships in four releases. All four are live, and the current build is [v4.1](https://github.com/cire102717/roster-builder/releases/tag/v4.1). The [requirements](docs/requirements.md) set out all four; the [master spec](https://github.com/cire102717/roster-builder/issues/2) covers v1 and v2, the [v3 spec](https://github.com/cire102717/roster-builder/issues/190) sets out v3, the [v4 spec](https://github.com/cire102717/roster-builder/issues/232) sets out v4, and the [v4.1 spec](https://github.com/cire102717/roster-builder/issues/255) sets out its question check. [`CHANGELOG.md`](CHANGELOG.md) records what each release brought and the feedback on it.

- **v1: projections, live.** Every hitter's 2027 projection with its reliability, their Projected WAR (approx.), and the backtest that shows Marcel beating simple baselines.
- **v2: value, live.** Contracts, and what each target is worth against them, for each club's pool of hitters who fill a positional need or carry an upside flag: 82 for the Nationals and 63 for the Tigers.
  - Every salary is marked sourced, with a link to its report, or estimated, with the rule behind it.
  - Each target gets a surplus value over their contract. Each free agent gets a break-even salary instead of a guess at what they'll sign for.
  - Whatever the next CBA could change, such as the minimum salary and the price of a win, is an assumption the AGM can change. Changing one recalculates the board at once, and the link carries it.
  - A shortlist, a comparison of two to four hitters on shared scales, and five-season trends on the player card complete the five-minute test: from every hitter to a shortlist of 20 to a comparison, in under five minutes.
- **v3: development, live.**
  - Upside flags mark regulars whose underlying Statcast metrics run ahead of their results (xwOBA ahead of wOBA, or hard contact on the ground). Thresholds are calibrated on 2026 regulars to flag roughly 15–30 hitters without looking at backtest outcomes, each flag lists the facts that triggered it, and the 2025→2026 flag backtest hit rate is published whatever it turned out to be.
  - The Brief is one printable page per target, tailored to the club, written ahead of time offline by Claude and committed in reviewed `data:` PRs behind a build-time flag (`SHOW_BRIEFS=1`, default off), which is on for both clubs. The deployed site makes zero runtime model calls. Both clubs' targets all have one, 145 in all. Each Brief makes the case for and against, and names two or three development focus areas.
  - Every number in a Brief cites a fact, and a Blocked Brief that fails the citation check after one retry is committed with no prose and never shown. Each says what it can't tell you: it hasn't seen medical records, scouting reports or video.
  - An access gate in Vercel Routing Middleware (`ACCESS_PASSPHRASE`), paired with `robots.txt` / `noindex` and edge rate limiting, gates preview deployments while production live sites stay open to everyone—a light barrier against casual visits, spam, and indexing on previews, not confidentiality, because the repo is public.
- **v4: the connector, live on both sites.** Ask the board questions in plain English from Claude. Each club's site has its own connector, which answers only for that club: the Nationals' came with v4, and the Tigers' with v4.1. The setup pages, for the [Nationals](https://roster-builder-six.vercel.app/connector) and the [Tigers](https://roster-builder-det.vercel.app/connector), have the address and the steps, and need no login.
  - Five read-only tools find hitters, look one up, compare two to four, show the club's positional needs, and give a target's Brief word for word. The numbers are the board's own, each answer with its sources, the date its data was built and a link back to the board.
  - An assumption can be changed in a question, and the answer says what was changed.
  - When the board doesn't have something, the connector returns an error that says what's missing, never an estimate. What Claude then writes can't be enforced, so a [question check](docs/connector-question-check.md) asks Claude 25 questions through the connector before a release, some of which it must refuse. Code grades each answer against the tool results, a person rules on what code can't settle, and every run is published, failures included.
  - The site still makes no model calls, and its logs record only which tool ran and whether it worked.

The decisions behind them are recorded in [`docs/adr/`](docs/adr/), including ADR-0006 to ADR-0013.

## The club

Each deployment of the board is prepared for one club, chosen when it's built (ADR-0010). There are two clubs, each with a live site: the Washington Nationals and the Detroit Tigers. Each club has a folder in `data/clubs/`, named by its abbreviation, holding its club profile, `club.json`, and its pool, `pool.json`. Nothing else in the app or the pipeline names a club. [`app/README.md`](app/README.md#the-club) covers the profile and the design system it frames.

### Adding a club

1. **Write its profile.** Make a folder in `data/clubs/`, named by the club's abbreviation as Baseball Savant writes it, and write the club's `club.json` in it ([`app/README.md`](app/README.md#the-club) describes each field). Its payroll room is what comes off its 2026 payroll, less the major-league contracts it agreed to before the lockout with players who weren't on its 2026 Opening Day payroll, each at its guarantee, and adjusted for each raise or cut to a returning player's salary that one report gives both the 2026 and 2027 salaries of. It cites every report it's read from and says how it's read. Its competitive window is our reading of the club's public statements, with the reason and the reports it rests on. The maintainer checks both before the profile merges. Work on a branch for the club: CI fails while any club's target has no contract row, so the club merges into `main` with its rows.
2. **Build its pool.** From `pipeline/`, run `uv run build-pools` ([`pipeline/README.md`](pipeline/README.md#building-the-pools-alone)). It writes every club's pool from the committed snapshot, so only the new club's changes. Commit the pool with the profile. From then on, `CLUB=<ABBR> pnpm build` in `app/` builds the club's board, and CI builds it on every PR, checks its colors meet WCAG AA, and guards each club's build against the others' profiles.
3. **Add rows for its targets that don't have one.** A hitter who's also another club's target may have one already. Draft the rest one PR per positional need, and one for the flagged targets who aren't an upgrade at a need, into the club's branch, as [`pipeline/README.md`](pipeline/README.md#drafting-and-review) sets out. Once every target has a row, rebuild the snapshot from `pipeline/` with `uv run build-snapshot`, which carries each target's contract and needs the raw files ([`pipeline/README.md`](pipeline/README.md#building-without-a-pr)), and open the club's branch as a PR into `main`.
4. **Connect its site,** once the club's branch has merged, since a deployment builds the club from its folder. In a terminal window, run `scripts/connect-vercel.sh <ABBR>` from the repo root ([`app/README.md`](app/README.md#deployment)). It walks you through creating the club's Vercel project from this repo, sets `CLUB` on it for production and preview, and stores the project's bypass secret for the smoke tests. Then, in one PR, add the project to `app/vercel-projects.json`, give the club's secret a line in the smoke step of `.github/workflows/smoke.yml`, and link the site at the top of this README. From then on, merges to `main` deploy the club's site, and every PR gets a private preview of it. The club's smoke check, `Smoke tests (<ABBR>)`, and its Vercel status report on every PR, but neither is required: only the Nationals' gate merging. Each club adds a deployment to every push, and Vercel's Hobby plan allows 100 a day ([`app/README.md`](app/README.md#vercels-daily-limit)). With two clubs, a day of nine merges asked for about 50. Before connecting a fourth club, decide how to make room: deploy every club but the Nationals from GitHub Actions, without previews, or move to Vercel's Pro plan (#152).

## Data

The board's snapshot is built from the Lahman Baseball Database, the Chadwick register and Baseball Savant's leaderboard exports. [`pipeline/README.md`](pipeline/README.md) covers downloading the Savant files with the `scripts/download-savant.sh` wizard and rebuilding the snapshot. The site's Data & Sources page credits each source, with what it's used for and its license.

The snapshot (`data/snapshot.json`) and each club's pool (`data/clubs/<ABBR>/pool.json`) are licensed CC BY-SA 3.0, except the fields derived from MLB Advanced Media's data, which are © MLBAM. Their schemas mark each of them ([`pipeline/README.md`](pipeline/README.md#data-license)). The code is licensed MIT ([`LICENSE`](LICENSE)).

## Deployment

The site runs on Vercel. [`app/README.md`](app/README.md#deployment) covers connecting it with the `scripts/connect-vercel.sh` wizard, and the smoke tests that check every deployment.

## Secrets

No key belongs in this repo: not in code, tests, commit messages, issues or PRs. Several checks look for one:

- **Before a commit,** two hooks scan the staged changes and the message. Set them up once per clone, and they cover its worktrees too:

  ```
  brew install gitleaks
  git config core.hooksPath scripts/hooks
  ```

- **At the push,** GitHub refuses a commit holding a key it recognises.
- **On every PR,** Workflow audit runs `scripts/scan-history.sh` over every commit and its message. It plants two fake keys and must find both, so a broken scanner can't pass.
- **In the site,** Bundle scan checks what browsers would be sent.

`scripts/gitleaks.toml` has the rules: gitleaks' own, and one for every kind of Anthropic key. None of these checks reads issues, PR text or a chat, so never paste a key there.

**If a key gets out,** revoke it with whoever issued it straight away (for the Claude API, delete it on the Console's API keys page), then make a new one. Removing it from the repo isn't enough, because anyone may have copied it. This repo is public.

## Supply chain

- **Code that runs in CI is pinned.** Each GitHub Action is pinned to a full commit SHA, and the repo setting that requires this is on, so GitHub won't run an unpinned one. The gitleaks image is pinned by digest. The app's and pipeline's dependencies, and uv in CI, are pinned to exact versions. CI installs from the lockfiles and fails if they're out of date. Three things follow a release line instead of a pin: Node follows the 26 line, the runners are `ubuntu-latest`, and uv's build backend stays within the range uv bundles.
- **New releases wait three days.** Renovate, pnpm (`app/pnpm-workspace.yaml`) and uv (`pipeline/pyproject.toml`) all ignore releases less than three days old, transitive dependencies included. Most malicious releases are found and pulled within that time.
- **Renovate keeps the pins current.** `renovate.json` opens PRs on Monday mornings:
  - one for the Actions and the gitleaks image
  - one for the app's minor and patch updates
  - one for the pipeline's minor and patch updates
  - one for uv and its build backend together
  - one for each major update

  It also updates both lockfiles weekly, and nothing merges without review. Its Dependency Dashboard issue lists what's pending. Renovate runs as the [Mend Renovate app](https://github.com/apps/renovate), installed for this repo only, in Interactive mode. The app adds a rule of its own that holds every update for approval on the dashboard. A top-level setting can't override a rule, so `renovate.json` turns approval off with a rule too, which Renovate applies after the app's. PRs open on schedule, and each still needs passing checks and a merge. Renovate rebases its PRs only when one conflicts with `main` (`rebaseWhen` in `renovate.json`). `main` requires an up-to-date branch, so by default Renovate would rebase every open PR after each merge, and each rebase asks Vercel for a preview of every club's site ([`app/README.md`](app/README.md#vercels-daily-limit)). To merge one, tick the rebase checkbox in its description, then merge once its checks pass. A fix for a dependency with a known vulnerability, which Renovate learns of from GitHub's Dependabot alerts, opens on Renovate's next run instead of waiting for Monday.
- **Builds can't run arbitrary dependency scripts.** pnpm fails the install if a dependency wants to run a build script that hasn't been approved.
- **CI checks the workflows and the bundle.** Workflow audit runs [zizmor](https://docs.zizmor.sh) over the workflows, and tests how the smoke workflow finds the club a deployment is for (see [`app/README.md`](app/README.md#smoke-tests)). Every job's token is read-only. Bundle scan runs [gitleaks](https://github.com/gitleaks/gitleaks) over the built client bundle and fails on any key in a format it recognises. A canary check stops a broken scanner from passing as a clean bundle (see [`app/README.md`](app/README.md#bundle-scan)). The same job fails if a raw source column is in the bundle, because only derived fields may ship, and a canary proves that guard works too. It builds the app once per club, and fails if another club's name, or a URL its profile cites, is in a club's build, with a canary of its own. Vercel builds the site again with its own environment variables, so the smoke tests also scan what each deployment ships for credentials, the same way.
- **`main` only changes through a PR.** It can't be force-pushed or deleted, and PRs merge with a merge commit, once these checks pass on an up-to-date branch:
  - Pipeline tests
  - App tests
  - Bundle scan
  - Workflow audit
  - Smoke tests, for the Nationals' deployment
  - Vercel's deployment status, for the Nationals' deployment (`Vercel – roster-builder`)

  Only the Nationals' deployment gates merging (#111). Every other club's smoke check, `Smoke tests (<ABBR>)`, and its Vercel status report on every PR, but aren't required. Vercel names each project's status `Vercel – <project>`. Every deployment runs the smoke workflow on the same commit, and GitHub only counts the newest run's checks toward a merge. So the Smoke tests the ruleset requires isn't a check but a commit status, which the Nationals' run posts with its result and no other club's run touches.
- **Only collaborators open PRs.** GitHub lets only users with write access open a PR here. Anyone can still fork the repo, and read and comment on PRs.
- **Forks wait for approval.** Workflows from any outside contributor's PR need a maintainer's approval before they run. The smoke tests start from Vercel's deployment report rather than the PR, so that approval doesn't cover them; Vercel's Git Fork Protection holds a fork's deployment instead.

`scripts/harden-github.sh` applies the GitHub side: the `main` ruleset in `.github/rulesets/main.json`, SHA pinning, read-only tokens, fork approval, collaborators-only PRs and Dependabot alerts. Re-run it after editing the ruleset.
