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
