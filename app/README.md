# App

The TanStack Start app that serves the board from the committed snapshot (ADR-0005).

## Running it locally

You need the Node version in `.node-version` and pnpm. If you don't have pnpm, install it with `npm install -g pnpm`; it switches itself to the version pinned in `package.json`. Then, from this directory:

```
pnpm install
pnpm dev
```

The board is at http://localhost:3000.

## Dependencies

Dependencies are pinned to exact versions, and `pnpm add` pins new ones the same way. `pnpm-workspace.yaml` holds the supply-chain settings:

- **`minimumReleaseAge`:** pnpm won't install a release less than three days old, including a transitive one. If an install fails with `ERR_PNPM_NO_MATURE_MATCHING_VERSION`, that's why. Wait, or choose an older version. Add a version to `minimumReleaseAgeExclude` only if it's already been vetted, and remove it once it's three days old.
- **`strictDepBuilds`:** the install fails if a dependency wants to run a build script. To allow one, run `pnpm approve-builds` and commit the result.

## Snapshot types

`src/snapshot/snapshot.gen.ts` holds the snapshot's TypeScript types. They're generated from `data/snapshot.schema.json`, which the pipeline generates from its Pydantic models, so the two halves can't drift. Don't edit the types by hand. When the pipeline changes the schema, regenerate them:

```
pnpm gen:types
```

## Routes

TanStack Router generates `src/routeTree.gen.ts` from the files in `src/routes/` whenever `pnpm dev` or `pnpm build` runs. Commit it along with any route change, because the typecheck reads it.

## Tests

```
pnpm typecheck
pnpm test
```

- `tests/board.test.tsx` renders the board route from a sample snapshot.
- `tests/methodology.test.tsx` renders the methodology page from a sample snapshot, and follows the site navigation between it and the board.
- Both check that every mention of WAR on their page says it's approximate (ADR-0003), with `unqualifiedWar` from `tests/routes.tsx`.
- `tests/snapshot-types.test.ts` fails if the committed types differ from what the committed schema generates.

## Bundle scan

CI's Bundle scan job runs `scripts/scan-bundle.sh` over the built client bundle, inside the gitleaks image pinned in `.github/workflows/ci.yml`. The script works in two stages:

1. **The canary.** It plants a freshly generated fake key in a copy of the bundle, and fails unless gitleaks finds it. A broken scanner fails here rather than passing as a clean bundle.
2. **The real scan.** It scans the real bundle, and fails on any key in a format gitleaks recognises.

Nothing can excuse a finding. Only gitleaks' built-in rules apply, so the scan ignores gitleaks config set in the environment, and fails if the bundle contains a `.gitleaks.toml` or `.gitleaksignore`. It also ignores any `.gitleaksignore` in the working directory, and `gitleaks:allow` comments. A minified bundle puts whole modules on one line, so a single comment could excuse every key on it.

`scripts/scan-bundle.test.sh` tests the script against copies of the built bundle. It covers a clean bundle, a bundle with a key, a broken scanner, and each way a finding could be excused. CI runs it before the scan. To run both yourself, with Docker running, from this directory:

```
pnpm build
image=$(grep -o -m1 'ghcr.io/gitleaks/gitleaks:[^[:space:]]*' ../.github/workflows/ci.yml)
docker run --rm --network none -v "$PWD/..:/work:ro" -w /work --entrypoint bash "$image" app/scripts/scan-bundle.test.sh app/.output/public
docker run --rm --network none -v "$PWD/..:/work:ro" -w /work --entrypoint bash "$image" app/scripts/scan-bundle.sh app/.output/public
```

The scan covers what CI builds. Vercel builds again with its own environment variables, and Vite inlines any `VITE_`-prefixed variable that client code reads. So never give a secret a `VITE_` name in Vercel.

## Deployment

The app is deployed on Vercel's Hobby plan, with `app` as the project's root directory. Merges to `main` deploy to production, and every PR gets a preview. Previews are private (they need a Vercel login), and the production domain is public. To connect a fresh copy of the repo, run `scripts/connect-vercel.sh` from the repo root. It walks you through the Vercel dashboard and stores the one secret CI needs.

Nitro (the `nitro()` plugin in `vite.config.ts`) builds the server. On Vercel it writes Vercel's build output, and elsewhere it builds a Node server in `.output/`. `vercel.json` sets the security headers, and Vercel adds HSTS itself.

## Smoke tests

The smoke tests in `smoke/` run with Playwright against a real deployment, never against a local server, because only Vercel serves the security headers. They check four things:

- Every page in `PAGES` (`smoke/deployment.ts`) loads without errors. Add each new route to `PAGES`.
- Every page serves the security headers.
- A preview turns away visitors who don't have a Vercel login.
- Every page in `ACCESSIBLE_PAGES` (`smoke/accessibility.spec.ts`) meets WCAG 2.1 AA by axe-core's checks, with contrast axe can't measure counted as a failure, and can be used entirely by keyboard: Tab reaches every control in reading order, each with a visible focus state. So far that's the methodology page; the board joins it with #17.

In CI, `.github/workflows/smoke.yml` runs them whenever Vercel reports that a deployment has finished, for previews and production alike. The results show up as the **Smoke tests** check on the PR, and a failed deployment fails the check.

To reach private previews, requests to the deployment carry Vercel's automation bypass secret. It's stored only as the `VERCEL_AUTOMATION_BYPASS_SECRET` Actions secret, and the workflow sends it only to `vercel.app` URLs. Requests to any other origin go without it, including where a redirect leads. The runner records no traces, videos or reports, so no copy of the secret is kept.

The workflow runs the code of the deployed commit, with the secret. Vercel's Git Fork Protection keeps a fork's pull request from deploying until you approve it. Before you approve one, review its workflow, Playwright config and lockfile changes as well as its app code.

To run them yourself, install the browser once (`pnpm exec playwright install chromium`). Then read the secret without echoing it, so it stays out of your shell history and off disk, and point the tests at a deployment:

```
read -rs VERCEL_AUTOMATION_BYPASS_SECRET && export VERCEL_AUTOMATION_BYPASS_SECRET
BASE_URL=https://<deployment-url> DEPLOYMENT_ENVIRONMENT=Preview pnpm smoke
```

The secret is in the project's Deployment Protection settings in Vercel. For a production deployment, leave out `DEPLOYMENT_ENVIRONMENT`; the privacy test then skips.
