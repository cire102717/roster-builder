# Briefs are written offline per club, cite facts, and fail closed

The Brief is the product's only LLM output, and one invented number put in front of the AGM would cost the whole board its credibility. An offline pipeline command (`uv run generate-briefs`) builds a deterministic sheet of facts with IDs for each target in a club's pool at the default assumptions, calls Claude through the Claude API (Anthropic's SDK) or Amazon Bedrock's Converse API (`boto3`), without LangChain, using a structured tool schema, and runs a deterministic citation check confirming that every number in the prose matches a fact it cites, every fact ID exists, and no markup or other club's name appears. #198 picks the Claude model from the offline evaluation results and records that choice in this ADR. A failing Brief gets one retry; a second failure commits a Blocked Brief (`status: "blocked"`, with no prose), which is never shown. Output is rendered only as plain React text.

Each club gets its own Briefs in `data/clubs/<ABBR>/briefs.json`, validated against `data/briefs.schema.json` and committed in a reviewed `data:` PR (ADR-0005, ADR-0010). Tailoring each Brief to the club's positional needs, competitive window, and default payroll room makes the case for and case against concrete for the AGM while keeping clubs isolated through `virtual:club` and `app/scripts/guard-club.sh`. Each Brief states plainly that its valuation uses the default assumptions. The deployed web app has no Bedrock caller, no AWS credentials, and no LLM endpoint.

## Considered options

- **Generate Briefs on request at runtime (the original plan in #2):** required Upstash Redis, a global daily cap, a per-IP rate limit, a Vercel-to-AWS OIDC role, CSRF on a Brief endpoint, and runtime player-ID checks for a finite set of targets that only changes on a refresh. Pre-generating offline in a reviewed `data:` PR matches ADR-0005 and ADR-0011 and removes all runtime LLM spend and ops.
- **One league-wide Brief per target:** simpler, but omits whether the hitter fills the club's positional need, fits its default payroll room, or aligns with its competitive window.
- **Grounding by prompt only:** nothing enforces it.
- **A template the LLM fills with connecting prose only:** safe, but adds little.
- **LangChain on top of Bedrock:** adds a layer with no benefit here.
- **Amazon Bedrock only (the original decision):** changed on 2026-12-25. AWS blocked every Bedrock model for the maintainer's account ("Error 002"), and only AWS can lift that. The Claude API became the main provider, and Bedrock stays as the second. If Bedrock still hasn't made a successful live call when v3 is ready to release, remove it, so that v3 doesn't ship a provider that has never run.

## Consequences

- **Retired runtime controls (from #2):** Upstash Redis cache, global daily cap on new Briefs, per-IP rate limit on a Brief endpoint, Vercel-to-AWS OIDC role, CSRF on a Brief endpoint, and runtime proxy player-ID checks.
- **Retained and adapted controls:**
  - Deterministic fail-closed citation check with one retry, committing any second failure as a Blocked Brief (`status: "blocked"`, no prose), rendered as a plain notice, with pass, retry, and block counts and token usage shown on the methodology page.
  - Plain React text rendering only (never raw HTML).
  - Offline pricing and generation limits: `uv run generate-briefs` runs locally with AWS SSO/profile credentials in a dedicated AWS member account with an AWS budget of about $20 a month; the hard limits are `--max-briefs` and `--max-cost-usd` on each run, alongside `--dry-run`, input-hash caching, and a pool-only target allowlist.
  - Prompt-injection defenses: untrusted text fields (such as trade reports and club profile prose) are wrapped in delimited `<fact_sheet>` data blocks, output is constrained by one strict tool schema, the only tool the model is given, and the citation check rejects unknown fact IDs, ungrounded numbers, markup, and other clubs' names.
  - CI uses recorded model responses only, never live Bedrock calls. An offline evaluation (`uv run eval-briefs`) over about 15 representative hitters runs before every prompt change.
- **Build-time feature flag (`SHOW_BRIEFS=1`, default off):** while off, `virtual:club` excludes `briefs.json`, hides Brief links, and `/brief/$playerId` shows a plain unavailable notice. Smoke tests verify the flag state. Each club enables it only after its first reviewed Briefs `data:` PR is verified live.
- **Two providers, one set of rules:** the prompt, tool, citation check and spending limit are shared (`live_model.py`, `brief_cost.py`), so a provider's module only signs in and sends. A Brief records its provider's model ID, so changing provider rewrites a club's Briefs.
- **The Claude API key is a new secret, and it's never stored by this project.** Bedrock's sign-ins are short-lived, and an API key isn't. The generator asks for the key at a hidden prompt on each run and refuses to run if any `ANTHROPIC_*` environment variable is set. The SDK's retries and redirects are off, and its address is fixed. An agent or CI job has no key, so neither can start a run that costs money.
- **Updates ADR-0006:** interactive valuation stays in TypeScript, but the offline Brief fact sheet also computes dollar figures in Python at the default assumptions; a cross-seam parity test against `app/src/valuation.ts` (#197) keeps the two in step.
- **Updates ADR-0010:** a club's folder in `data/clubs/<ABBR>/` now holds `club.json`, `pool.json`, and (once generated) `briefs.json`, all isolated by `virtual:club` and checked by `guard-club.sh`.
