# Briefs are written offline per club, cite facts, and fail closed

The Brief is the product's only LLM output, and one invented number put in front of the AGM would cost the whole board its credibility. So an offline pipeline command (`uv run generate-briefs`) builds a deterministic sheet of facts with IDs for each target in a club's pool at the default assumptions, calls Claude on Amazon Bedrock through the Converse API (`boto3`, without LangChain) using a structured tool schema, and runs a deterministic citation check confirming that every number in the prose matches a fact it cites, every fact ID exists, and no markup or other club's name appears. A failing Brief gets one retry; a second failure commits a Blocked Brief (`status: "blocked"`, with no prose), which is never shown. Output is rendered only as plain React text.

Each club gets its own Briefs in `data/clubs/<ABBR>/briefs.json`, validated against `data/briefs.schema.json` and committed in a reviewed `data:` PR (ADR-0005, ADR-0010). Tailoring each Brief to the club's positional needs, competitive window, and default payroll room makes the case for and case against concrete for the AGM while keeping one club isolated from another through `virtual:club` and `app/scripts/guard-club.sh`. Each Brief states plainly that its valuation uses the default assumptions.

The deployed web app has no Bedrock caller, no AWS credentials, and no LLM endpoint: visitors can never trigger model requests.

## Considered options

- **Generate Briefs on request at runtime (the original plan in #2):** required Upstash Redis caching, a global daily cap, a per-IP rate limit on a Brief endpoint, a Vercel-to-AWS OIDC role, CSRF protection on a Brief endpoint, and runtime player-ID checks—all to serve a finite set of targets that only changes on a snapshot refresh. Pre-generating offline in a reviewed `data:` PR matches ADR-0005 and ADR-0011 and removes all runtime LLM spend and operational risk.
- **One league-wide Brief per target across all clubs:** simpler to generate, but leaves out whether the hitter fills the club's positional need, fits its default payroll room, or aligns with its competitive window.
- **Grounding by prompt only:** nothing enforces it.
- **A template the LLM fills with connecting prose only:** safe, but the result adds little.
- **LangChain on top of Bedrock**, or **the Anthropic API directly:** the first adds a layer with no benefit here; the second gives up the AWS integration.

## Consequences

- **Retired runtime controls (from #2):** Upstash Redis cache, global daily cap on new Briefs, per-IP rate limit on a Brief endpoint, Vercel-to-AWS OIDC role, CSRF on a Brief endpoint, and runtime proxy player-ID checks are no longer needed because the web app never calls an LLM.
- **Retained and adapted controls:**
  - Deterministic fail-closed citation check with one retry, committing any second failure as a Blocked Brief (`status: "blocked"`, no prose), rendered as a plain notice.
  - Plain React text rendering only (never raw HTML).
  - Offline pricing and generation limits: `uv run generate-briefs` runs locally with AWS SSO/profile credentials against a dedicated AWS member account capped at roughly $20/month, restricts generation strictly to targets in `data/clubs/<ABBR>/pool.json`, enforces hard `--max-briefs` and `--max-cost-usd` stops plus `--dry-run` estimation, and skips unchanged targets via input-hash caching.
  - Prompt-injection defenses: untrusted text fields (such as trade reports and club profile prose) are wrapped inside delimited `<fact_sheet>` data blocks, output is constrained by Bedrock Converse `toolConfig` structured schema, and the citation check rejects unknown fact IDs, ungrounded numbers, markup, and other clubs' names.
  - CI uses recorded model responses only, never live Bedrock calls. An offline evaluation (`uv run eval-briefs`) over about 15 representative hitters runs before every prompt change.
  - Pass, retry, and block counts and token usage are recorded in `briefs.json` and displayed on the methodology page.
- **Build-time feature flag (`SHOW_BRIEFS=1`, default off):** while off, `virtual:club` leaves `briefs.json` out of the build, no Brief links appear, and `/brief/$playerId` shows a plain unavailable notice. Smoke tests verify the flag state. Each club's deployment enables it only after its first reviewed Briefs `data:` PR is verified live.
- **Updates ADR-0010:** a club's folder in `data/clubs/<ABBR>/` now holds `club.json`, `pool.json`, and (once generated) `briefs.json`, all isolated by `virtual:club` and checked by `guard-club.sh`.
