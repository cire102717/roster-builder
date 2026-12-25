# Previews sit behind a light access gate in Vercel Routing Middleware; production is open

Each club's site runs on Vercel's Hobby plan (ADR-0010). Originally, this ADR put both preview and production deployments behind an access gate so live sites could be shared selectively without exposing them to crawlers, casual browsing, or automated spam on Hobby. On 2026-12-24 (#208), the maintainer removed `ACCESS_PASSPHRASE` from Production on both Vercel projects so the live sites are open to everyone, while keeping previews behind the access gate.

So preview deployments use an access gate in Vercel Routing Middleware (`app/middleware.ts`), covering every path except `/robots.txt`. It is controlled by a high-entropy 128-bit random URL-safe `ACCESS_PASSPHRASE` environment variable set for **Preview** only on each Vercel project. Production deployments, local development, and unit tests leave `ACCESS_PASSPHRASE` unset, so `app/middleware.ts` passes every request through unchanged. When `ACCESS_PASSPHRASE` is set, a request passes if it presents:
- a signed `rb_access` cookie (`HttpOnly; Secure; SameSite=Lax; Max-Age=2592000`),
- an `x-access-passphrase` header (used by Playwright smoke tests from a per-club GitHub Actions secret `ACCESS_PASSPHRASE_<CLUB>`),
- a one-click `?invite=<secret>` query parameter (which sets the signed cookie and returns a `302` redirect stripping `invite` while preserving board query parameters), or
- a `POST /_access` form submission with the passphrase.

All passphrase and cookie checks use constant-time comparison (Web Crypto's HMAC `verify`). Any unauthenticated request to a gated deployment receives a minimal `401 Unauthorized` club-framed prompt with inlined CSS, `Cache-Control: no-store`, and `X-Robots-Tag: noindex, nofollow`. `app/public/robots.txt` still disallows all crawlers (`Disallow: /`) on both previews and production (changing `robots.txt` is a separate decision), and `scripts/connect-vercel.sh` includes a stage to enable a Vercel Firewall rate-limiting rule at the edge.

**Why Vercel Routing Middleware rather than Nitro server middleware:** on Vercel, static assets under `/assets/*` are served directly from Vercel's CDN before the Nitro serverless function runs, and the client JavaScript bundle there contains the full committed snapshot. Nitro server middleware can gate SSR routes, but cannot stop direct `/assets/*.js` requests. Vercel Routing Middleware executes in front of static file serving, so on gated previews unauthenticated requests to both HTML routes and `/assets/*.js` receive `401`.

**What the gate is for:** it is a light barrier against casual visits, spam, and indexing on previews—**not confidentiality**. This repository is public, and production deployments are open, so `data/snapshot.json`, `data/contracts.json`, `data/trade-reports.json`, and `data/clubs/<ABBR>/briefs.json` remain readable on GitHub and on the live sites.

## Considered options

- **Gate production deployments as well (original decision in #190 / #196):** protected live URLs from crawlers, casual visits, and bot traffic on the free Hobby tier, but added a passphrase barrier to live sites that the maintainer wants open to everyone. Reversed on 2026-12-24 (#208), accepting the cost that the original decision named: crawlers, casual visits, and bot traffic on the free Hobby tier.
- **Nitro server middleware (`app/server/middleware/`):** cannot intercept static `/assets/*.js` served by Vercel's CDN before the Nitro function runs, leaving the bundled snapshot directly fetchable on gated previews.
- **Vercel Password Protection:** not available on the Hobby plan (requires Pro plus the Deployment Protection add-on, or Enterprise).
- **Vercel Shareable Links on Hobby:** limited to one active shareable link across the entire account, which is too restrictive for sharing multiple clubs selectively.

## Consequences

- **Accepted cost on production:** leaving production deployments open exposes the live sites to crawlers, casual visits, and bot traffic on Vercel's free Hobby tier. `robots.txt` still asks crawlers to stay away, live deployments make zero runtime LLM calls (ADR-0007), and the edge firewall rate-limiting rule remains in place for `/_access`.
- The cookie's signing key is derived from `ACCESS_PASSPHRASE`, so rotating `ACCESS_PASSPHRASE` in a club's Vercel Preview environment variables invalidates all prior cookies and old invite links on the next preview deploy, with no database or session store.
- Each club's smoke workflow passes `ACCESS_PASSPHRASE_<CLUB>` via `x-access-passphrase`. On previews, it verifies that unauthenticated requests to both `/` and `/assets/*.js` return `401` (so a preview whose gate is off fails the smoke tests) and authenticated requests succeed. On production, it verifies that `/` and `/assets/*.js` return `200` without a passphrase. On both, it verifies that `/robots.txt` opens without credentials and serves `Disallow: /`.
- Because production is open and the preview gate is not confidentiality, no private club data or secrets ever belong in the repo, the snapshot, or Briefs ([`docs/requirements.md`](../requirements.md#scope), under "Out of scope").
