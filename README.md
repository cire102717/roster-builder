# roster-builder

**Live site:** https://roster-builder-six.vercel.app

## The club

The board is prepared for one club, currently the Washington Nationals, described by its club profile in `data/club.json`. Nothing else in the code names the club. [`app/README.md`](app/README.md#the-club) covers the profile and the design system it frames.

## Data

The board's snapshot is built from the Lahman Baseball Database, the Chadwick register and Baseball Savant's leaderboard exports. [`pipeline/README.md`](pipeline/README.md) covers downloading the Savant files with the `scripts/download-savant.sh` wizard and rebuilding the snapshot. The site's Data & Sources page credits each source, with what it's used for and its license.

The snapshot (`data/snapshot.json`) is licensed CC BY-SA 3.0, except the fields derived from MLB Advanced Media's data, which are © MLBAM. Its schema marks each of them ([`pipeline/README.md`](pipeline/README.md#data-license)). The code is licensed MIT ([`LICENSE`](LICENSE)).

## Deployment

The site runs on Vercel. [`app/README.md`](app/README.md#deployment) covers connecting it with the `scripts/connect-vercel.sh` wizard, and the smoke tests that check every deployment.

## Supply chain

- **Code that runs in CI is pinned.** Each GitHub Action is pinned to a full commit SHA, and the repo setting that requires this is on, so GitHub won't run an unpinned one. The gitleaks image is pinned by digest. The app's and pipeline's dependencies, and uv in CI, are pinned to exact versions. CI installs from the lockfiles and fails if they're out of date. Three things follow a release line instead of a pin: Node follows the 26 line, the runners are `ubuntu-latest`, and uv's build backend stays within the range uv bundles.
- **New releases wait three days.** Renovate, pnpm (`app/pnpm-workspace.yaml`) and uv (`pipeline/pyproject.toml`) all ignore releases less than three days old, transitive dependencies included. Most malicious releases are found and pulled within that time.
- **Renovate keeps the pins current.** `renovate.json` opens PRs on Monday mornings:
  - one for the Actions and the gitleaks image
  - one for the app's minor and patch updates
  - one for the pipeline's minor and patch updates
  - one for uv and its build backend together
  - one for each major update

  It also updates both lockfiles weekly, and nothing merges without review. Its Dependency Dashboard issue lists what's pending. Renovate runs as the [Mend Renovate app](https://github.com/apps/renovate), installed for this repo only, in Interactive mode. The app adds a rule of its own that holds every update for approval on the dashboard. A top-level setting can't override a rule, so `renovate.json` turns approval off with a rule too, which Renovate applies after the app's. PRs open on schedule, and each still needs passing checks and a merge. A fix for a dependency with a known vulnerability, which Renovate learns of from GitHub's Dependabot alerts, opens on Renovate's next run instead of waiting for Monday.
- **Builds can't run arbitrary dependency scripts.** pnpm fails the install if a dependency wants to run a build script that hasn't been approved.
- **CI checks the workflows and the bundle.** Workflow audit runs [zizmor](https://docs.zizmor.sh) over the workflows. Every job's token is read-only. Bundle scan runs [gitleaks](https://github.com/gitleaks/gitleaks) over the built client bundle and fails on any key in a format it recognises. A canary check stops a broken scanner from passing as a clean bundle (see [`app/README.md`](app/README.md#bundle-scan)). The same job fails if a raw source column is in the bundle, because only derived fields may ship, and a canary proves that guard works too. Vercel builds the site again with its own environment variables, so the smoke tests also scan what each deployment ships for credentials, the same way.
- **`main` only changes through a PR.** It can't be force-pushed or deleted, and PRs merge with a merge commit, once these checks pass on an up-to-date branch:
  - Pipeline tests
  - App tests
  - Bundle scan
  - Workflow audit
  - Smoke tests
  - Vercel's deployment status

  Vercel's status is required as well as the smoke tests. While a preview is still building, the smoke job is skipped, and GitHub counts a skipped check as passing.
- **Forks wait for approval.** Workflows from any outside contributor's PR need a maintainer's approval before they run. The smoke tests start from Vercel's deployment report rather than the PR, so that approval doesn't cover them; Vercel's Git Fork Protection holds a fork's deployment instead.

`scripts/harden-github.sh` applies the GitHub side: the `main` ruleset in `.github/rulesets/main.json`, SHA pinning, read-only tokens, fork approval and Dependabot alerts. Re-run it after editing the ruleset.
