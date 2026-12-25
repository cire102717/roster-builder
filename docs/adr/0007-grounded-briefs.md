# Briefs are written offline per club, cite facts, and fail closed

The Brief is the product's only LLM output, and one invented number put in front of the AGM would cost the whole board its credibility. An offline pipeline command (`uv run generate-briefs`) builds a deterministic sheet of facts with IDs for each target in a club's pool at the default assumptions, calls Claude through the Claude API with Anthropic's SDK, using a structured tool schema, and runs a deterministic citation check confirming that every number in the prose matches a fact it cites, every fact ID exists, and no markup or other club's name appears. The model is Claude Sonnet 5.6 (`claude-sonnet-5-6`). In #198's live evaluation on 2026-12-25, over 15 of the Nationals' targets, it published all 15 Briefs: 6 on the first try, 9 on the retry and none blocked, for $0.67. With prompt v2 (#200) the same 15 were all published again: 13 on the first try, 2 on the retry and none blocked, for $0.47. No other model was compared. A failing Brief gets one retry; a second failure commits a Blocked Brief (`status: "blocked"`, with no prose), which is never shown. Output is rendered only as plain React text.

Each club gets its own Briefs in `data/clubs/<ABBR>/briefs.json`, validated against `data/briefs.schema.json` and committed in a reviewed `data:` PR (ADR-0005, ADR-0010). Tailoring each Brief to the club's positional needs, competitive window, and default payroll room makes the case for and case against concrete for the AGM while keeping clubs isolated through `virtual:club` and `app/scripts/guard-club.sh`. Each Brief states plainly that its valuation uses the default assumptions. The deployed web app has no model client, no API key, and no LLM endpoint.

## Considered options

- **Generate Briefs on request at runtime (the original plan in #2):** required Upstash Redis, a global daily cap, a per-IP rate limit, a Vercel-to-AWS OIDC role, CSRF on a Brief endpoint, and runtime player-ID checks for a finite set of targets that only changes on a refresh. Pre-generating offline in a reviewed `data:` PR matches ADR-0005 and ADR-0011 and removes all runtime LLM spend and ops.
- **One league-wide Brief per target:** simpler, but omits whether the hitter fills the club's positional need, fits its default payroll room, or aligns with its competitive window.
- **Grounding by prompt only:** nothing enforces it.
- **A template the LLM fills with connecting prose only:** safe, but adds little.
- **LangChain on top of Anthropic's SDK:** adds a layer with no benefit here.
- **Claude through Amazon Bedrock (the original decision):** changed on 2026-12-25. AWS blocked every Bedrock model for the maintainer's account, tests showed that nothing on our side could lift it, and only AWS could. The generator was built against an interface, so the Claude API replaced it without touching the prompt or the checks. Keeping both would have meant maintaining and securing a provider that had never made a successful call.

## Consequences

- **Retired runtime controls (from #2):** Upstash Redis cache, global daily cap on new Briefs, per-IP rate limit on a Brief endpoint, Vercel-to-AWS OIDC role, CSRF on a Brief endpoint, and runtime proxy player-ID checks.
- **Retained and adapted controls:**
  - Deterministic fail-closed citation check with one retry, committing any second failure as a Blocked Brief (`status: "blocked"`, no prose), rendered as a plain notice, with pass, retry, and block counts and token usage shown on the methodology page.
  - Plain React text rendering only (never raw HTML).
  - Offline pricing and generation limits: `uv run generate-briefs` runs locally with an API key for a dedicated Claude Console workspace, whose monthly spend limit is about $20; the hard limits are `--max-briefs` and `--max-cost-usd` on each run, alongside `--dry-run`, input-hash caching, and a pool-only target allowlist.
  - Prompt-injection defenses: untrusted text fields (such as trade reports and club profile prose) are wrapped in delimited `<fact_sheet>` data blocks, output is constrained by one strict tool schema, the only tool the model is given, and the citation check rejects unknown fact IDs, ungrounded numbers, markup, and other clubs' names.
  - CI uses recorded model responses only, never live model calls. An offline evaluation (`uv run eval-briefs`) over about 15 representative hitters runs before every prompt change.
- **Build-time feature flag (`SHOW_BRIEFS=1`, default off):** while off, `virtual:club` excludes `briefs.json`, hides Brief links, and `/brief/$playerId` shows a plain unavailable notice. Smoke tests verify the flag state. Each club enables it only after its first reviewed Briefs `data:` PR is verified live.
- **The Claude API key is a new secret, and it's never stored by this project.** The generator asks for the key at a hidden prompt on each run and refuses to run if any `ANTHROPIC_*` environment variable is set. The SDK's retries and redirects are off, and its address is fixed. An agent or CI job has no key, so neither can start a run that costs money.
- **Updates ADR-0006:** interactive valuation stays in TypeScript, but the offline Brief fact sheet also computes dollar figures in Python at the default assumptions; a cross-seam parity test against `app/src/valuation.ts` (#197) keeps the two in step.
- **Updates ADR-0010:** a club's folder in `data/clubs/<ABBR>/` now holds `club.json`, `pool.json`, and (once generated) `briefs.json`, all isolated by `virtual:club` and checked by `guard-club.sh`.
