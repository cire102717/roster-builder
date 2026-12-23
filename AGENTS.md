# roster-builder

Instructions for any coding agent working in this repo. An offseason acquisition board for an MLB club: the app is in `app/`, the pipeline in `pipeline/`, and the data in `data/`, each with a README on running and testing it.

## Agent skills

### Issue tracker

Issues and specs live in GitHub Issues on `cire102717/roster-builder`, managed with the `gh` CLI. Work arrives as a spec, then tickets that each cite it. See `docs/agents/issue-tracker.md`.

### Triage labels

Uses the five default triage labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. A `ready-for-agent` ticket is fully specified: build it test-first, and check it against the ticket, its spec and the docs below before opening the PR. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `CONTEXT.md` and `docs/adr/` at the repo root. Use `CONTEXT.md`'s terms, and read the ADRs for the area you touch. See `docs/agents/domain.md`.

## Gotchas

- **Ignore rules** all go in the root `.gitignore`. The maintainer's editor reads only that one.
- **Pushes** each build a Vercel preview for every club, and the plan allows 100 deployments a day. Push a round of review fixes as one batch.
- **Wizards** in `scripts/` wait for keyboard input. Run them in a real terminal.
- **A failing route test** can spend minutes printing the DOM. Run Vitest with `DEBUG_PRINT_LIMIT=0`.
- **Layout figures** that the smoke tests record come from CI's Linux font, which is wider than a Mac's. Before changing one, re-measure against a local production build on macOS and in Playwright's Linux image, comparing with a worktree of `main`.
