# roster-builder

**Live site:** https://roster-builder-six.vercel.app

## Deployment

The site runs on Vercel. [`app/README.md`](app/README.md#deployment) covers connecting it with the `scripts/connect-vercel.sh` wizard, and the smoke tests that check every deployment.

## Supply chain

- **Everything is pinned.** Each GitHub Action is pinned to a full commit SHA, and the repo setting that requires this is on, so GitHub won't run an unpinned one. The gitleaks image is pinned by digest. The app's and pipeline's dependencies, and uv in CI, are pinned to exact versions. CI installs from the lockfiles and fails if they're out of date.
- **New releases wait three days.** Renovate, pnpm (`app/pnpm-workspace.yaml`) and uv (`pipeline/pyproject.toml`) all ignore releases less than three days old, transitive dependencies included. Most malicious releases are found and pulled within that time.
- **Renovate keeps the pins current.** `renovate.json` opens PRs on Monday mornings:
  - one for the Actions and the gitleaks image
  - one for the app's minor and patch updates
  - one for the pipeline's minor and patch updates
  - one for uv and its build backend together
  - one for each major update

  It also refreshes both lockfiles weekly, and nothing merges without review. Its Dependency Dashboard issue lists what's pending. Renovate runs as the [Mend Renovate app](https://github.com/apps/renovate), installed for this repo only.
- **Builds can't run arbitrary dependency scripts.** pnpm fails the install if a dependency wants to run a build script that hasn't been approved.
- **CI checks the workflows and the bundle.** Workflow audit runs [zizmor](https://docs.zizmor.sh) over the workflows. Every job's token is read-only. Bundle scan runs [gitleaks](https://github.com/gitleaks/gitleaks) over the built client bundle, so a key can't ship to browsers. It first plants a freshly generated fake key in a copy of the bundle and fails if the scan misses it, so a broken scanner can't pass as a clean bundle.
- **`main` only changes through a PR.** It can't be force-pushed or deleted, and PRs merge with a merge commit, once these checks pass on an up-to-date branch:
  - Pipeline tests
  - App tests
  - Bundle scan
  - Workflow audit
  - Smoke tests
  - Vercel's deployment status

  Vercel's status is required as well as the smoke tests. While a preview is still building, the smoke job is skipped, and GitHub counts a skipped check as passing.
- **Forks wait for approval.** Workflows from any outside contributor's PR need a maintainer's approval before they run. The smoke tests start from Vercel's deployment report rather than the PR, so that approval doesn't cover them; Vercel's Git Fork Protection holds a fork's deployment instead.

`scripts/harden-github.sh` applies the GitHub side: the `main` ruleset in `.github/rulesets/main.json`, SHA pinning, read-only tokens and fork approval. Re-run it after editing the ruleset.
