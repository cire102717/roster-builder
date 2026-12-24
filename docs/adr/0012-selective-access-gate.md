# Deployments sit behind a light access gate in Vercel Routing Middleware

Each club's site runs on Vercel's Hobby plan (ADR-0010). The maintainer wants to share live deployments selectively without exposing them to casual browsing, search-engine indexing, or automated spam that could exhaust Hobby bandwidth and function limits.

So each deployment uses an access gate in Vercel Routing Middleware (`app/middleware.ts`), covering every path except `/robots.txt`. It is controlled by a high-entropy 128-bit random URL-safe `ACCESS_PASSPHRASE` environment variable per Vercel project (transparent pass-through when unset in local development and unit tests). A request passes if it presents:
- a signed `rb_access` cookie (`HttpOnly; Secure; SameSite=Lax; Max-Age=2592000`),
- an `x-access-passphrase` header (used by Playwright smoke tests from a per-club GitHub Actions secret `ACCESS_PASSPHRASE_<CLUB>`),
- a one-click `?invite=<secret>` query parameter (which sets the signed cookie and returns a `302` redirect stripping `invite` while preserving board query parameters), or
- a `POST /_access` form submission with the passphrase.

All passphrase and cookie checks use constant-time comparison (Web Crypto's HMAC `verify`). Any unauthenticated request receives a minimal `401 Unauthorized` club-framed prompt with inlined CSS, `Cache-Control: no-store`, and `X-Robots-Tag: noindex, nofollow`. `app/public/robots.txt` disallows all crawlers (`Disallow: /`), and `scripts/connect-vercel.sh` adds a stage to enable a Vercel Firewall rate-limiting rule at the edge.

**Why Vercel Routing Middleware rather than Nitro server middleware:** on Vercel, static assets under `/assets/*` are served directly from Vercel's CDN before the Nitro serverless function runs, and the client JavaScript bundle there contains the full committed snapshot. Nitro server middleware can gate SSR routes, but cannot stop direct `/assets/*.js` requests. Vercel Routing Middleware executes in front of static file serving, so unauthenticated requests to both HTML routes and `/assets/*.js` receive `401`.

**What the gate is for:** it is a light barrier against casual visits, spam, and indexing—**not confidentiality**. This repository is public, so `data/snapshot.json`, `data/contracts.json`, `data/trade-reports.json`, and `data/clubs/<ABBR>/briefs.json` remain readable on GitHub.

## Considered options

- **Nitro server middleware (`app/server/middleware/`):** cannot intercept static `/assets/*.js` served by Vercel's CDN before the Nitro function runs, leaving the bundled snapshot directly fetchable.
- **Vercel Password Protection:** not available on the Hobby plan (requires Pro plus the Deployment Protection add-on, or Enterprise).
- **Vercel Shareable Links on Hobby:** limited to one active shareable link across the entire account, which is too restrictive for sharing multiple clubs selectively.
- **Leave production deployments open:** leaves URLs open to crawlers, casual visitors, and bot traffic on the free Hobby tier.

## Consequences

- The cookie's signing key is derived from `ACCESS_PASSPHRASE`, so rotating `ACCESS_PASSPHRASE` in a club's Vercel environment variables invalidates all prior cookies and old invite links on the next deploy, with no database or session store.
- Each club's smoke workflow passes `ACCESS_PASSPHRASE_<CLUB>` via `x-access-passphrase` and verifies that unauthenticated requests to both `/` and `/assets/*.js` return `401`, `/robots.txt` returns `Disallow: /`, and authenticated requests succeed.
- Before building the full gate, the implementation ticket (#196) verifies on a preview deployment that `app/middleware.ts` runs alongside the Nitro build and blocks direct `/assets/*.js` requests.
- Because the gate is not confidentiality, no private club data or secrets ever belong in the repo, the snapshot, or Briefs ([`docs/requirements.md`](../requirements.md#scope), under "Out of scope").
