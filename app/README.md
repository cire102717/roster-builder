# App

The TanStack Start app that serves the board from the committed snapshot (ADR-0005).

## Running it locally

You need the Node version in `.node-version` and pnpm. If you don't have pnpm, install it with `npm install -g pnpm`; it switches itself to the version pinned in `package.json`. Then, from this directory:

```
pnpm install
pnpm dev
```

The board is at http://localhost:3000.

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
- `tests/snapshot-types.test.ts` fails if the committed types differ from what the committed schema generates.

## Deployment

The app is deployed on Vercel's Hobby plan, with `app` as the project's root directory. Merges to `main` deploy to production, and every PR gets a preview. Previews are private (they need a Vercel login), and the production domain is public. To connect a fresh copy of the repo, run `scripts/connect-vercel.sh` from the repo root. It walks you through the Vercel dashboard and stores the one secret CI needs.

Nitro (the `nitro()` plugin in `vite.config.ts`) builds the server. On Vercel it writes Vercel's build output, and elsewhere it builds a Node server in `.output/`. `vercel.json` sets the security headers, and Vercel adds HSTS itself.

## Smoke tests

The smoke tests in `smoke/` run with Playwright against a real deployment, never against a local server, because only Vercel serves the security headers. They check that every page in `PAGES` (`smoke/deployment.ts`) loads without errors, and that each one serves the security headers. Add each new route to `PAGES`.

In CI, `.github/workflows/smoke.yml` runs them whenever Vercel reports a deployment as ready, for previews and production alike. The results show up as the **Smoke tests** check on the PR. To reach private previews, requests to the deployment carry Vercel's automation bypass secret, which is stored only as the `VERCEL_AUTOMATION_BYPASS_SECRET` Actions secret. Requests to any other origin go without it, and the runner records no traces, videos or reports, so no copy of the secret is kept.

To run them yourself, first install the browser once (`pnpm exec playwright install chromium`):

```
BASE_URL=https://<deployment-url> pnpm smoke
```

A private preview also needs `VERCEL_AUTOMATION_BYPASS_SECRET` in the environment. Copy it from the project's Deployment Protection settings in Vercel, and don't save it to a file.
