# Hosting on Cloudflare Workers: assessment and costs

Status: assessment only, nothing deployed. Prices checked on 2026-12-03 from Cloudflare's own pricing pages (links at the end). Cloudflare bills in US dollars; pound figures use roughly $1.27 = £1 and are approximate.

## Summary

- **The PWA can move to Cloudflare Workers (static assets) for £0.** Requests to static assets are free and unlimited on both the Free and Paid plans, there is no storage charge for assets, and a `_headers` file can send the COOP/COEP headers the SQLite web build needs. That would let us drop the `coi-sw.js` service-worker workaround and its reload on first visit.
- **Keep Supabase (London) as the backend.** Rebuilding accounts, sync and live alerts on Workers + D1 + Durable Objects is possible and cheap at our scale, but it is a large rewrite, Cloudflare runs code and stores data globally by default, and the controls that pin processing to a region (the Data Localization Suite) are sold to Enterprise customers. Supabase already gives us a single UK region and a DPA.
- **Recommendation:** move the PWA hosting to Workers static assets when we want a custom domain, proper headers or a public site from a private repo without a paid GitHub plan. Do not move backend pieces now. Revisit a small Worker only if we need something Supabase cannot do (for example a cached, public read-only template catalogue, see ADR 0001).

## What we run today

| Piece                             | Where                                     | Cost today                                                                                    |
| --------------------------------- | ----------------------------------------- | --------------------------------------------------------------------------------------------- |
| PWA (static Expo web export)      | GitHub Pages, `jubblin.github.io/talk2me` | Needs a paid GitHub plan because the repo is private (GitHub Pro is about $4 per month)       |
| COOP/COEP headers for SQLite wasm | `public/coi-sw.js` service worker         | Free, but the first visit reloads once and Safari support for `credentialless` needs checking |
| Accounts, sync, live alerts       | Supabase, London (eu-west-2)              | Free tier for development; Pro about $25 per month before real users (see `BACKEND.md`)       |
| Push relay to carers              | Supabase Edge Function `notify-carers`    | Included in the Supabase plan                                                                 |

## Option A: PWA on Workers static assets (recommended when needed)

How it would work: a `wrangler.jsonc` with an `assets` directory pointing at `dist/`, no Worker script at all, and a `_headers` file in `public/`:

```
/*
  Cross-Origin-Opener-Policy: same-origin
  Cross-Origin-Embedder-Policy: credentialless
  Cross-Origin-Resource-Policy: same-origin
```

A GitHub Actions job (or Cloudflare's Git integration) runs `npm run build:web` and `wrangler deploy` on every push to `main`, as `pages.yml` does today. The site would sit at the root of a `*.workers.dev` hostname or a custom domain, so `EXPO_BASE_URL` would be empty.

What we gain:

- Real response headers, so no service-worker reload and no dependence on `coi-sw.js` (we would keep it only as a fallback for other hosts).
- Free, unlimited static requests and no bandwidth charge; Cloudflare's CDN serves from near the user, which helps low-end Android phones on slow links.
- Preview deployments per branch, and custom domains with free TLS.
- No need for a paid GitHub plan just to publish Pages from the private repo.

Limits that matter to us: 20,000 files per deploy on Free (100,000 on Paid) and 25 MiB per file. Our web export is well inside both, though a bundled symbol pack would need checking against the file count.

Things to watch:

- `_headers` rules do not apply to responses produced by Worker code. If we ever add a Worker script in front of the assets (for example `run_worker_first`), that script must set the headers itself.
- With `run_worker_first` on the Free plan, requests past the daily limit get a 429 error instead of falling back to the static file. With no Worker script, this does not apply.
- Cloudflare still logs request metadata (IP addresses, user agents) globally. The public site holds no personal data while R2 is open, so this is fine today; it becomes part of the DPIA once the site talks to Supabase (see Data protection below).

Cloudflare Pages does the same job and is billed the same way, but Cloudflare's docs now point new projects to Workers static assets and offer a Pages-to-Workers migration guide, so Workers is the better starting point.

## Option B: backend pieces on Workers (not recommended now)

What the Supabase pieces would map to:

| Today (Supabase)              | Cloudflare equivalent                                   |
| ----------------------------- | ------------------------------------------------------- |
| Postgres + row-level security | D1 (SQLite) with access checks written in Worker code   |
| Auth                          | No built-in user auth; a third-party service or our own |
| Realtime (carer live alerts)  | Durable Objects with WebSockets (hibernation API)       |
| Edge Function `notify-carers` | A Worker, or a Queue consumer                           |
| Analytics of taps             | D1 table, or Workers Analytics Engine                   |

This is a rewrite of the sync engine's server side, the migrations and the access rules, plus choosing an auth provider. Cost is not the problem (see below); effort, data location and losing Postgres row-level security are.

## Prices (Cloudflare, December 2026)

| Item                  | Free plan                                   | Workers Paid ($5 per month minimum)                                             |
| --------------------- | ------------------------------------------- | ------------------------------------------------------------------------------- |
| Static asset requests | Free, unlimited                             | Free, unlimited                                                                 |
| Worker requests       | 100,000 per day                             | 10 million per month, then $0.30 per million                                    |
| Worker CPU            | 10 ms per request                           | 30 million CPU ms per month, then $0.02 per million CPU ms                      |
| Bandwidth             | No egress charge                            | No egress charge                                                                |
| D1 (SQLite)           | 5M rows read and 100k written per day, 5 GB | 25 billion reads and 50 million writes per month, 5 GB, then $0.75 per GB-month |
| Durable Objects       | 100k requests and 13,000 GB-s per day, 5 GB | 1M requests (+$0.15/M) and 400,000 GB-s (+$12.50/M GB-s) per month              |
| Queues                | 10,000 operations per day                   | 1M operations per month, then $0.40 per million                                 |
| KV                    | 100k reads and 1,000 writes per day         | 10M reads (+$0.50/M) and 1M writes (+$5/M) per month                            |

Durable Object WebSocket messages are billed at 20 incoming messages per request; outgoing messages are free, and idle hibernating connections are not billed for duration.

## Estimated monthly cost

Assumptions: each person makes about 150 taps a day; each tap is one sync write and one alert to their carers; carers keep a live connection open while the app is open; the PWA is about 5 MB and is cached after the first load.

| Usage                                       | Option A: PWA on Workers + Supabase backend         | Option B: everything on Cloudflare                                                                   | Today: GitHub Pages + Supabase |
| ------------------------------------------- | --------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------ |
| Pilot: 10 people, 5 carers                  | $0 + Supabase Free = **$0**                         | **$0** (inside Free limits)                                                                          | about $4 (GitHub Pro)          |
| Small service: 500 people, 150 carers       | $0 + Supabase Pro = **about $25 (£20)**             | **about $5 (£4)**: ~2.3M Worker requests and ~2.3M D1 writes, inside Paid allowances                 | about $29                      |
| Larger service: 10,000 people, 3,000 carers | $0 + Supabase Pro with usage = **about $25 to $60** | **about $15 to $30**: ~45M Worker requests ($11), Durable Object messages and duration a few dollars | about $29 to $64               |

Notes on the estimates:

- Static hosting is free in every case, so Option A's cost is whatever Supabase costs.
- Option B is cheaper in cash, but it excludes the cost of building and running our own auth and access rules, and any Enterprise contract needed for regional data controls.
- Supabase's larger-service figure depends on database size, realtime connections and egress; `BACKEND.md` has its plan details.
- Push delivery itself (APNs, FCM, Expo push) is free on both options.

## Data protection (UK GDPR)

- **Cloudflare DPA:** Cloudflare's Data Processing Addendum (v6.4, effective 3 April 2026) forms part of both its Enterprise and Self-Serve agreements, names the United Kingdom in its scope, and uses the EU SCCs with the ICO's UK Addendum for transfers. We should confirm in the full text how a self-serve account accepts it before relying on it.
- **Where data is processed:** by default Workers run, and logs are handled, in whichever Cloudflare data centre is nearest the visitor, and metadata goes to Cloudflare's core (US/EU). Pinning processing to a region uses the Data Localization Suite (Regional Services and Customer Metadata Boundary), which Cloudflare sells to Enterprise customers; we did not find a UK-only region option. Durable Objects can be restricted to an EU jurisdiction.
- **For the PWA alone** this is low risk: the files are the same for everyone and hold no personal data. The visitor's IP address in Cloudflare's logs is the only personal data, and it should be listed in the DPIA under R2.
- **For backend data** (what people say, who cares for whom, tap analytics) Supabase London is the simpler story: one region, one DPA, already the approved choice.

## Recommendation

1. Leave GitHub Pages in place for now; it works and the site has no backend.
2. When we want a custom domain, real headers or to stop paying for private-repo Pages, move the PWA to Workers static assets on the Free plan. That is a small PR: `wrangler.jsonc`, `public/_headers`, a deploy workflow with a `CLOUDFLARE_API_TOKEN` secret, and an empty base path.
3. Keep Supabase London for accounts, sync, live alerts and analytics. Do not move backend pieces to Cloudflare unless a later ADR finds a need Supabase cannot meet.
4. Add Cloudflare as a processor in the DPIA (R2) if the PWA moves there and starts talking to Supabase.

## Sources

- Workers pricing (updated 18 Nov 2026): https://developers.cloudflare.com/workers/platform/pricing/
- Workers limits, including static asset file counts and sizes (updated 25 Nov 2026): https://developers.cloudflare.com/workers/platform/limits/
- Static assets billing and limitations (updated 12 Nov 2026): https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/
- Static assets custom headers (`_headers`, updated 12 Nov 2026): https://developers.cloudflare.com/workers/static-assets/headers/
- Pages Functions pricing (updated 8 Sep 2026): https://developers.cloudflare.com/pages/functions/pricing
- Plans overview: https://www.cloudflare.com/plans/
- Data Localization Suite: https://www.cloudflare.com/en-gb/data-localization/ and https://developers.cloudflare.com/data-localization/compatibility/
- Cloudflare Data Processing Addendum v6.4: https://www.cloudflare.com/cloudflare-customer-dpa/
