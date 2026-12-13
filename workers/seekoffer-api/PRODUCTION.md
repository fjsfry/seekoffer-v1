# Production API and D1 read budget

The production **entry point** is `src/snapshot-worker.ts` with `wrangler.production.jsonc`.
This website candidate integrates the API from `codex/online-reconciliation-20261005`;
it is not evidence of a deployment. Verify the deployed version and compare any
intervening changes before promoting a commit from this branch.
Do not deploy an older local checkout or the legacy `index.ts` entry point.
The repository's `main` branch currently owns the scheduled ingestion scripts;
it is not the production API source. Do not merge unrelated frontend snapshots
just to update the API or its scheduled health checks.

## Release gate

From the repository root, install both lockfiles and run `npm run check:release`.
This includes a dry run, not a deploy. Check [the website release procedure](../../docs/site-architecture.md)
and compare bindings, secrets, deployed Worker and schema first. Only on explicit
release approval, from the verified clean commit:

```sh
npm run deploy:production --prefix workers/seekoffer-api
```

The predeploy hook runs type checking, account-bound fill, read-budget, payment and commerce tests.
The website CI runs on changes to the Worker. Do not copy this folder in
isolation: the Worker imports shared TypeScript from the repository root.

Use `npm run build:production:dry-run --prefix workers/seekoffer-api` for a local
production bundle. `build:local` uses the older prototype config and is not a
production rehearsal.

## Bound-fill cutover

`FILL_SESSION_WRITES_ENABLED` is a separate switch for prepare/consume only.
Production requires the exact value `true`; missing or any other value closes
the switch with `FILL_AUTHORIZATION_MAINTENANCE`. Entitlement/order reads and
unrelated business/payment operations retain their existing controls. The
production config deliberately starts with this switch `false`.

First verify whether migration 0016 is present. If missing and specifically
approved, deploy the new Worker with filling closed before applying exactly
`migrations/d1/snapshot/0016_bound_fill_grants.sql`. The new Worker rejects the
old public token-only consume route even while filling is closed. Migration
0016 keeps historical records, forbids binding mutation, and rejects a late
old Worker trying to consume an unbound prepared token. Do not weaken these
triggers for mixed-version compatibility.

Verify the full schema and current deployed version, then release the matching
main-site and canonical extension protocol before opening filling. If the
cutover fails, keep filling closed and repair forward. Rolling back to the old
token-only Worker would restore an unsafe protocol and conflicts with 0016.
Do not restore the shared D1 database automatically: that could rewind other
users' account, application or payment changes.

The production database did not have a `d1_migrations` ledger on 2026-10-22.
Do not run an all-migrations command or fabricate historical migration receipts.
Record the exact 0016 SHA, execution response, schema verification and deployment
identity for this controlled cutover. See
`docs/releases/baoyan-v116-bound-fill-cutover-20261022.md` from the repository root.

## Controls

- Notice admin statistics share one hourly scan across overview and list views.
- Public metadata is shared; default notice counts reuse that metadata.
- Equivalent public filters share their count-cache key.
- Optional large scans reserve 100,000 rows before executing. Reservations and
  actual row usage are shared atomically through `_runtime_state` across workers.
- In `wrangler.production.jsonc`, optional scans have **1,500,000** rows/day;
  `d1-read-budget.ts` reserves separate pools of **1,000,000** for classified
  searches and **500,000** for indexed feed pages. The fallback limit for
  deployments without an override is not the active production configuration.
  Indexed identity, per-user, notice-ID and payment lookups remain outside
  those classified pools, but still require D1 availability.
- Uncertain failed scans keep their reservation. Failed cache refreshes back off.
- A confirmed provider incident can set `D1_QUOTA_PAUSE_UNTIL` to the known reset
  timestamp. Public cache hits remain available, while uncached public reads and
  ingestion defer without D1 access. This incident pause expires automatically;
  it must not be set as a permanent disable flag.
- Small `_notice_query_cache` entries are capped at 128 KiB. Larger public
  metadata, page and search entries use `_public_notice_cache` (migration 0013,
  1,800,000 bytes). Private responses must never use shared HTTP caching.
- The production pageview and desktop-attempt counters have independent
  daily intake limits (300 pageviews and 100 download attempts). They describe
  collected traffic and button clicks, not unique installs or total demand.
- All limits reset at UTC midnight, or 08:00 in Asia/Shanghai. Admin daily cards
  separately roll over at Beijing midnight.

The scan budget is a guard for the classified queries in this Worker, not an
account-wide Cloudflare billing meter or an absolute guarantee for arbitrary
traffic. Direct SQL, other Workers, point reads and write-trigger reads are not
all covered. A query exceeding its reservation emits a structured warning and
debits the measured cost. Keep headroom and inspect actual account usage.

## Verification

`GET /health` reports configuration only and performs no D1 reads.
`POST /v1/internal/d1-status` requires the existing ingestion secret, performs a
real one-row business-table read, one internal heartbeat write, and an indexed
budget lookup. It never uses HTTP/edge caching. A zero-row lookup or a successful
read alone is not proof that ingestion can write. Scheduled preflight must
use this endpoint, not the cached product or notice pages.

Administrators can query `{resource: "read_budget", action: "snapshot"}` through
the authenticated admin API. This reports guarded usage/reservations, remaining
budget and reset time; it is not the account's complete billable usage.

After quota recovery, verify uncached data, repeat-request edge hits, admin
snapshot reuse and D1 Insights. The highest-read queries should no longer be the
old repeated admin status, notice trend and lifetime visitor scans:

```sh
npx wrangler d1 insights seekoffer-core --config workers/seekoffer-api/wrangler.production.jsonc --sort-by reads --limit 15 --json
```

Do not issue repeated full exports, scans or rebuilds for monitoring. Do not log
admin tokens, ingestion secrets, raw bound parameters or personal profile data.
