# Approvefy — Cloudflare Production Cutover & Rollback Plan

> **Date:** 2026-12-21  
> **Status:** PREPARATION ONLY — production migrations, Worker deploy, Shopify URL changes, and live traffic switch are **not authorized**.  
> **Baseline:** `feat/cloudflare-workers-migration` @ `bf4be809cc4ee6a94e89d06122405325510f5e5b`  
> **Live runtime until cutover:** `https://approvefy.vercel.app`  
> **Shopify production client:** `d915bdc3b1b08393f68636970989c5e8`

This document replaces the 2026-12-04 V2-on-Vercel rollout plan. Keep the current Vercel production deployment intact as the rollback target.

## Release-risk exception

The owner accepted skipping the full production-data restore rehearsal.

- Restore rehearsal status: **SKIPPED**
- Restore rehearsal passed: **no / NOT PASSED**
- Encrypted backups remain mandatory. Integrity checks do not equal a restore rehearsal.

Residual risk: backup checksums and authenticated decrypt were verified, but restore-to-PostgreSQL and storage rehydrate were not rehearsed.

Synthetic local migration tests, dump magic checks, AFYENC1 header checks, and backup checksums do **not** prove successful production-data restoration. Treat the skipped restore rehearsal as an accepted release-risk exception, not as restore evidence.

## Invariants

- Preserve all existing merchants, customers, registrations, forms, files, sessions, subscription plans, and encryption keys.
- Preserve production Supabase project `yxdupqvjaubmqrolppkx` and private bucket `b2b-uploads`.
- Preserve Shopify production app identity. Do not create a replacement production app.
- Do not change Register menu behavior.
- Do not weaken encryption, backup, or isolation controls.
- Do not DROP additive V2 tables or columns during rollback.
- Do not point Hyperdrive at the Supabase transaction pooler (`:6543`).
- Do not reuse preview Hyperdrive `1c8fe8a2a9034ada83d59e8bad200b45` or any other application's Hyperdrive ID.
- Keep `approvefy-production` cron triggers unset until Vercel is no longer receiving merchant traffic.

## Production hostname

`wrangler.jsonc` production env currently sets:

- Worker name: `approvefy-production`
- `workers_dev`: `false`
- `preview_urls`: `false`
- `SHOPIFY_APP_URL`: `https://REPLACE_WITH_OWNER_SELECTED_PRODUCTION_HOSTNAME`

Required before deploy:

1. Owner selects one HTTPS origin for the production Worker.
2. Attach that hostname to `approvefy-production` as a Cloudflare custom domain or Worker route on an owned zone.
3. Set production `SHOPIFY_APP_URL` to that origin, with no trailing slash.
4. Use the same origin for Shopify `application_url`, auth redirects, webhook URIs, and app proxy URL.

`https://approvefy-production.nirojannirojan68.workers.dev` is not a valid production hostname while `workers_dev` is `false`.

Production deploy and runtime fail closed while `SHOPIFY_APP_URL` remains the placeholder, uses `workers.dev`, or while the Hyperdrive ID remains `REPLACE_WITH_PRODUCTION_APPROVEFY_HYPERDRIVE_ID`. Run `npm run validate:cloudflare:production` only after the owner selects the hostname and the production Hyperdrive ID exists. CI may still compile the production Worker bundle with placeholders.

Leave production Shopify TOML files on Vercel until the cutover authorization step that changes live URLs.

## Hyperdrive origin

Official Cloudflare guidance:

- Hyperdrive requires a public hostname/IP. Private, loopback, and link-local addresses are rejected.
- Hyperdrive documents public IPv6 origins, including recommended IPv6 allocation for Fly Postgres.
- For Supabase, use the **direct** connection `db.<ref>.supabase.co:5432`. Hyperdrive pools connections itself.
- Production direct host currently resolves to public IPv6 only.

Prepared create command, to run only after cutover authorization:

```bash
npx wrangler hyperdrive create approvefy-production-db --connection-string="postgresql://USER:PASSWORD@db.yxdupqvjaubmqrolppkx.supabase.co:5432/postgres" --caching-disabled --sslmode require
```

If create fails with Hyperdrive error `2009`/`2010` against the direct IPv6 host, stop. The officially supported alternative is a public TCP path that preserves a real PostgreSQL session, such as a Cloudflare Tunnel public hostname. Do **not** fall back to the transaction pooler on port `6543`: that mode does not preserve prepared statements or session features required by this app. Session-mode pooler is IPv4-reachable, but Cloudflare's Supabase guide says not to stack Hyperdrive on a pooler.

App locks use transaction-level `pg_advisory_xact_lock`, which Hyperdrive supports.

## Duplicate execution controls

Current live production:

- `vercel.json` has no cron schedule.
- Live `GET /api/internal/flow-outbox-drain` returns 404; the drain route is not serving on the current Vercel release.
- Production Shopify TOMLs send traffic only to Vercel URLs.
- Request-scoped background tasks run only on the runtime that handled the request.

During migration:

1. Keep Worker cron disabled (`wrangler.jsonc` has no `triggers.crons`; `scheduled()` is fail-closed unless `APPROVEFY_FLOW_OUTBOX_CRON_ENABLED=1`).
2. Do not add Vercel cron.
3. Do not register the same production webhook URI on both Vercel and the Worker.
4. Switch Shopify URLs in one app-version release after Worker smoke checks.
5. Enable Worker cron only after Shopify production traffic is on the Worker and Vercel is idle.

Billing on the current production app is verified from Shopify Admin API reads. Preview has `app_subscriptions/update`; production TOMLs in this repo do not. After URL switch, billing continues to be confirmed by live Shopify reads on the Worker.

## Fresh encrypted backup immediately before cutover

Run these only after cutover authorization, immediately before production migrations. Output stays off-repo.

Database:

```powershell
$env:APPROVEFY_ALLOW_DB_BACKUP = "1"
$env:APPROVEFY_BACKUP_PASSPHRASE_FILE = "D:\Code Project\shopify apps\Approvefy\Approvefy\_approvefy-v2-backups\_keys\approvefy-backup-passphrase.key"
node scripts/db-backup/prepare-pg-backup.cjs --execute --confirm-read-only-source-backup --out-dir="D:\Code Project\shopify apps\Approvefy\Approvefy\_approvefy-v2-backups\prod-db"
```

Storage:

```powershell
powershell -File scripts/db-backup/run-storage-backup.ps1
```

Then verify:

- `SHA256SUMS.txt` matches every artifact
- AFYENC1 headers are valid
- In-memory authenticated decrypt succeeds
- Dump magic is `PGDMP`
- Storage object count matches the live private bucket
- Record the SHA-256 of the encrypted dump (`approvefy-public-<timestamp>.dump.afyenc`) from the snapshot's `SHA256SUMS.txt`

Production migration command (cutover step 5 only; do not run before authorization). `--backup-file` must be the encrypted `.dump.afyenc` archive, and `--backup-checksum` must be the SHA-256 of that same file. The guard re-hashes the file and blocks on any mismatch. `DATABASE_URL` and `DIRECT_URL` must both point at production `yxdupqvjaubmqrolppkx`, with `DIRECT_URL` on the direct port `5432`.

```powershell
$env:APPROVEFY_ALLOW_DB_MIGRATE = "1"
$env:APPROVEFY_MIGRATE_TARGET = "production"
$env:APPROVEFY_PRODUCTION_BACKUP_VERIFIED = "1"
npm run db:migrate -- --confirm-production-migration --backup-file="D:\Code Project\shopify apps\Approvefy\Approvefy\_approvefy-v2-backups\prod-db\pg-backup-<timestamp>\approvefy-public-<timestamp>.dump.afyenc" --backup-checksum=<sha256-of-that-.dump.afyenc>
```

Do not restore these backups unless a later catastrophic-corruption authorization is given.

## Cutover sequence

Execute only after separate owner authorization.

1. Complete the manual preview QA checklist.
2. Confirm the production hostname and set `SHOPIFY_APP_URL`.
3. Take and verify fresh encrypted DB and storage backups.
4. Confirm Vercel is still serving. Keep the current Vercel production deployment.
5. Apply additive Prisma migrations to production direct URL only. Confirm 36 migrations and unchanged merchant counts: 23 shops, 526 registrations, 26 form configs, existing sessions, files, and plans.
6. Create production Hyperdrive `approvefy-production-db` and put its ID in `wrangler.jsonc`.
7. Set production Worker secrets from the existing production values. Do not rotate keys.
8. Build with `npm run build:cloudflare:production` and deploy `approvefy-production` only.
9. Smoke the Worker on the owner-selected hostname.
10. Release one Shopify app version that points production URLs at the Worker hostname. Keep client `d915bdc3b1b08393f68636970989c5e8`.
11. Confirm merchant admin, storefront registration, webhooks, files, and billing reads.
12. Keep Vercel deployed and reachable for rollback.

Required production Worker secrets, names only:

- `SHOPIFY_API_KEY`
- `SHOPIFY_API_SECRET`
- `APPROVEFY_ENCRYPTION_KEY`
- `APPROVEFY_RATE_LIMIT_PEPPER`
- `SUPABASE_URL`
- `SUPABASE_SECRET_KEY`

Optional until live email is verified: `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `DEEPL_AUTH_KEY`.  
`CRON_SECRET` only if cron is later enabled.

Production `SUPABASE_URL` must be the production project. Preview storage, preview allowlists, and preview billing flags must stay unset.

## Production configuration readiness audit (2026-12-26)

Status: **NOT READY**. Nothing below was changed in Cloudflare, DNS, Shopify, or Supabase.

### `npm run validate:cloudflare:production` blockers

The validator stops at the first failure. Against the committed `wrangler.jsonc`:

| Order | Failure | Cause | Owner action |
|---|---|---|---|
| 1 | `approvefy-production hostname is missing, unresolved, or invalid` | `env.production.vars.SHOPIFY_APP_URL` is `https://REPLACE_WITH_OWNER_SELECTED_PRODUCTION_HOSTNAME` | Choose an HTTPS origin on an owned zone (not `workers.dev`, not `approvefy-preview`, not `approvefy.vercel.app`), attach it to `approvefy-production`, set it without a trailing slash |
| 2 | `approvefy-production Hyperdrive binding is missing or invalid` | `env.production.hyperdrive[0].id` is `REPLACE_WITH_PRODUCTION_APPROVEFY_HYPERDRIVE_ID` (hidden until 1 is fixed) | Create `approvefy-production-db` against the production direct origin (`:5432`, `--caching-disabled --sslmode require`) and set its 32-hex ID |

With a synthetic hostname and a synthetic 32-hex ID substituted in memory, the validator passes, so there are no other file-level blockers. Keep both placeholders until the owner supplies real values.

### Runtime guard (`app/lib/cloudflare-production-guard.server.ts`)

The production Worker returns 403 for every request unless all of these hold:

- `APPROVEFY_RUNTIME=cloudflare`, `APPROVEFY_WORKER_NAME=approvefy-production`, `APPROVEFY_PREVIEW_BUILD` not true, `APPROVEFY_PREVIEW_BUILD_TARGET` not `preview`
- `SHOPIFY_APP_URL` is a real HTTPS origin (no placeholder, no `workers.dev`, no preview or Vercel host)
- `SHOPIFY_API_KEY` is the production client `d915bdc3b1b08393f68636970989c5e8`
- `SUPABASE_URL` is the production project `yxdupqvjaubmqrolppkx`
- The `HYPERDRIVE` connection is not preview, local staging, the `:6543` pooler, or the placeholder
- `APPROVEFY_PREVIEW_TEST_BILLING` and `APPROVEFY_PREVIEW_ALLOWED_SHOP` are unset
- `SKIP_APP_SUBSCRIPTION_REQUIREMENT`, `MERCHANT_PLAN_OVERRIDE`, and `SHOPIFY_APP_SUBSCRIPTION_TEST` are unset (each bypasses or fakes billing; the validator also rejects them in `wrangler.jsonc`)

### Environment by category

Committed Worker vars (`wrangler.jsonc` `env.production.vars`): `APPROVEFY_RUNTIME`, `NODE_ENV`, `SUPABASE_UPLOAD_BUCKET`, `SHOPIFY_APP_URL`, `SCOPES`, `APPROVEFY_DURABLE_RATE_LIMIT`, `APPROVEFY_WORKER_NAME`, `APPROVEFY_PREVIEW_BUILD`, `APPROVEFY_PREVIEW_BUILD_TARGET`. Binding: `HYPERDRIVE`.

Required secrets (values from the existing production deployment; do not rotate):

- `SHOPIFY_API_KEY`, `SHOPIFY_API_SECRET`
- `APPROVEFY_ENCRYPTION_KEY` (at least 32 chars; must equal the current production key or stored ciphertext becomes unreadable)
- `APPROVEFY_RATE_LIMIT_PEPPER` (at least 32 chars; production-like runtimes do not derive it, so durable rate limiting fails closed without it)
- `SUPABASE_URL`, `SUPABASE_SECRET_KEY` (legacy `SUPABASE_SERVICE_ROLE_KEY` is still read as a fallback)

Recommended dedicated peppers (otherwise derived from `APPROVEFY_RATE_LIMIT_PEPPER`, domain-separated): `APPROVEFY_ANALYTICS_PEPPER`, `APPROVEFY_UPLOAD_ATTEMPT_PEPPER`.

Feature-gated, off unless set: `RESEND_API_KEY` + `RESEND_FROM_EMAIL` (email), `DEEPL_AUTH_KEY` (translation), `CRON_SECRET` or `APPROVEFY_FLOW_OUTBOX_DRAIN_TOKEN` (only with `APPROVEFY_FLOW_OUTBOX_CRON_ENABLED=1` after Vercel is idle), `APPROVEFY_DIRECT_UPLOAD`, `APPROVEFY_OFFLINE_REFRESH_COORDINATOR` (requires its migration first). `SHOPIFY_REGISTRATION_EXTENSION_UID` and `CRISP_WEBSITE_ID` have built-in defaults.

Must stay unset in production: `SKIP_APP_SUBSCRIPTION_REQUIREMENT`, `MERCHANT_PLAN_OVERRIDE`, `SHOPIFY_APP_SUBSCRIPTION_TEST`, `APPROVEFY_PREVIEW_TEST_BILLING`, `APPROVEFY_PREVIEW_ALLOWED_SHOP`, `APPROVEFY_PREVIEW_DEVELOPER_IDS`, `APPROVEFY_DEV_ENV`, `APPROVEFY_DEV_ALLOWED_SHOP`, `APPROVEFY_DEV_RECOVERY_TOKEN`, `APPROVEFY_ISOLATED_TEST`, `APPROVEFY_LOCAL_STORAGE_DIR`, `APPROVEFY_DISABLE_OUTBOUND_EMAIL` (unless email is intentionally off). Do not set `DATABASE_URL` on the Worker; the `HYPERDRIVE` binding supplies the connection.

### Shopify configuration at cutover

- `shopify.app.toml` keeps `application_url`, auth redirects, webhooks, and app proxy on `https://approvefy.vercel.app` until the cutover release switches them to the new origin in one app version.
- Production `SCOPES` intentionally omit `read_validations`/`write_validations` and online-store navigation scopes (see `app/lib/app-scopes.server.ts`). Checkout Protection and native menu links stay "missing permission" in production until an owner-authorized scope expansion and merchant re-auth.

## Rollback

Keep the current Vercel production deployment available for the entire cutover window.

### Before Shopify URL change

1. Leave production Shopify URLs on `https://approvefy.vercel.app`.
2. Disable or delete only `approvefy-production`.
3. Keep additive schema in place. Current Vercel code ignores the new tables and defaulted columns.
4. Do not restore backups.

### After Shopify URL change

1. Release the previous Shopify app version that points application URL, redirects, webhooks, and app proxy back to Vercel.
2. Confirm Vercel is serving merchant traffic again.
3. Leave additive schema in place. Do not DROP tables or columns.
4. Keep `APPROVEFY_ENCRYPTION_KEY` and `SHOPIFY_API_SECRET` unchanged so existing ciphertext still decrypts.
5. If the Worker already wrote V2-only rows, prefer fix-forward on the Worker. URL rollback still serves existing merchant records stored in the original columns. V2-only columns and tables remain in PostgreSQL and are ignored by the current Vercel release until a later compatible deploy.
6. Keep Worker cron disabled during URL rollback so Vercel and the Worker cannot both drain jobs. Do not leave the same production webhook URI registered on both runtimes.

### Catastrophic data corruption only

Restore from the fresh encrypted backup only after separate restore authorization. Do not restore as a routine rollback.

## Manual preview QA checklist

Complete these yourself. Automated unsigned HTTP checks are not a substitute. Do not mark this list passed without owner confirmation.

Preview app: **Approvefy Preview** on `test-kqnmlfaz.myshopify.com`  
Preview origin: `https://approvefy-preview.nirojannirojan68.workers.dev`

1. Open the preview app from Shopify Admin and confirm the embedded home page loads.
2. Open Customers, Settings, Form Builder, and Pricing. Confirm existing preview data renders.
3. Unlock the password-protected test storefront and submit a registration through `/pages/customer-registration` and `/apps/customer-approval`.
4. Approve one registration and reject another. Confirm both Admin and storefront states update.
5. As an approved customer, hard-refresh the storefront and confirm the approved experience remains.
6. Upload a private registration file and confirm only an authorized merchant download succeeds.
7. Confirm preview billing simulation stays on the preview app and does not charge a live production plan.
8. Repeat the core Admin and storefront flows on mobile and desktop.
9. Confirm a second shop cannot use the preview Worker.
10. Confirm production Admin on a live merchant store still opens `https://approvefy.vercel.app`.
11. Confirm the live storefront Register menu is unchanged.
