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
- `workers_dev`: `true`
- `preview_urls`: `false`
- `SHOPIFY_APP_URL`: `https://approvefy-production.nirojannirojan68.workers.dev`
- Routes / custom domains: none
- Hyperdrive: `approvefy-production-db` (`34c1e8a0cceb4244bac22898f8407995`)

Production uses Cloudflare's free `workers.dev` subdomain. The planned `approvefy-app.xloxi.com` custom domain was dropped, so no DNS, nameserver, or `xloxi.com` zone change is required for this cutover. `approvefy.xloxi.com` (legal pages) is unaffected.

At cutover, use `https://approvefy-production.nirojannirojan68.workers.dev` for Shopify `application_url`, auth redirects, webhook URIs, and app proxy URL in one app version.

`npm run validate:cloudflare:production` fails closed unless `workers_dev` is `true`, no `route`/`routes`/`custom_domain` is declared, and `SHOPIFY_APP_URL` is exactly `https://approvefy-production.nirojannirojan68.workers.dev` (no path, trailing slash, preview host, other `workers.dev` subdomain, or placeholder). It also rejects a placeholder, preview, or malformed Hyperdrive ID. The runtime guard returns 403 for any other `workers.dev` origin, including other accounts, other subdomains, and non-default ports. The validator must pass before any production deploy.

Moving to a custom domain later requires a separate change to `wrangler.jsonc`, the validator, the runtime guard, and a new Shopify app version.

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
2. Confirm `SHOPIFY_APP_URL` is `https://approvefy-production.nirojannirojan68.workers.dev` and `npm run validate:cloudflare:production` passes.
3. Take and verify fresh encrypted DB and storage backups.
4. Confirm Vercel is still serving. Keep the current Vercel production deployment.
5. Apply additive Prisma migrations to production direct URL only. Confirm 36 migrations and unchanged merchant counts: 23 shops, 526 registrations, 26 form configs, existing sessions, files, and plans.
6. Create production Hyperdrive `approvefy-production-db` and put its ID in `wrangler.jsonc`.
7. Set production Worker secrets from the existing production values. Do not rotate keys.
8. Build with `npm run build:cloudflare:production` and deploy `approvefy-production` only.
9. Smoke the Worker on `https://approvefy-production.nirojannirojan68.workers.dev`.
10. Release one Shopify app version that points production URLs at `https://approvefy-production.nirojannirojan68.workers.dev`. Keep client `d915bdc3b1b08393f68636970989c5e8`.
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

The validator stops at the first failure. The committed `wrangler.jsonc` passes with `workers_dev: true`, no routes, `SHOPIFY_APP_URL` `https://approvefy-production.nirojannirojan68.workers.dev`, and Hyperdrive `34c1e8a0cceb4244bac22898f8407995`. It fails closed on `workers_dev` not `true`; any `route`, `routes`, or `custom_domain`; a placeholder, preview, pathful, or any other hostname; and a placeholder, preview, or malformed Hyperdrive ID.

### Remaining blockers (2026-12-28, `workers.dev` hostname)

DNS, nameservers, and the `xloxi.com` zone are no longer blockers. Done: encrypted DB and storage backups verified (production data unchanged since), `workers.dev` subdomain enabled, production build and Wrangler dry run pass, Shopify cutover patch prepared off-repo. Still required, each only after owner authorization:

1. Owner acceptance of the unresolved credential risks below (rotation is not authorized).
2. Manual preview QA items that need a signed-in browser (below).
3. Additive Prisma migrations applied to production.
4. Production Worker secrets uploaded from the current production values with the first deploy, then smoke `https://approvefy-production.nirojannirojan68.workers.dev`.
5. One Shopify app version switching `application_url`, auth redirects, webhooks, and app proxy to that origin.

### Backup passphrase escrow (no password manager)

The passphrase key file is sealed (scrypt N=2^17, AES-256-GCM) under a generated 160-bit recovery code. Sealed copies: Google Drive (`My Drive\Approvefy-Escrow`, off-machine) and `I:\Approvefy-Escrow\sealed` (separate physical disk). The recovery code is in an owner-only file on `I:` and must also be copied to paper kept away from the computer. Both sealed copies verified MATCH against the key file on 2026-12-28. To verify or restore, use the bundled `approvefy-passphrase-escrow.cjs` (`verify` / `restore`); see `RECOVERY-README.txt` next to the sealed file.

### Credential exposure risk register (2026-12-28)

Values appeared in local AI-assistant transcripts (and so reached the assistant provider). Rotation is not authorized; values are unchanged.

| Credential | Mitigated | Unresolved |
|---|---|---|
| Database password | Removed from local transcripts; no unexpected roles, triggers, functions, publications or sessions; row counts unchanged; Worker reaches the DB only through Hyperdrive | Provider-side copy; full database access if misused |
| Supabase secret key | Removed from local transcripts; bucket private, object count and bytes unchanged | Provider-side copy; full storage and RLS-bypass access |
| Shopify client secret | Removed from local transcripts | Provider-side copy; could forge App Proxy, webhook and session-token signatures. Rotation plan above needs dual-secret verification first |
| Resend key (original, full access) | Removed from local transcripts; Worker uses a new sending-only key that was never exposed; no unexpected sends | Still used by Vercel; revoke after cutover |
| DeepL key | Removed from local transcripts; usage negligible | Quota misuse only |
| Encryption key and peppers (new) | Never written outside `.env`; not used for any ciphertext yet | Seen by the assistant session on 2026-12-28 |

`.env` is owner-only (protected ACL). Production secret values are absent from git history, the working tree, build output and logs.

Once deployed, the `workers.dev` URL is publicly reachable before the Shopify switch. The runtime guard still returns 403 until every production secret and identity check passes.

### Runtime guard (`app/lib/cloudflare-production-guard.server.ts`)

The production Worker returns 403 for every request unless all of these hold:

- `APPROVEFY_RUNTIME=cloudflare`, `APPROVEFY_WORKER_NAME=approvefy-production`, `APPROVEFY_PREVIEW_BUILD` not true, `APPROVEFY_PREVIEW_BUILD_TARGET` not `preview`
- `SHOPIFY_APP_URL` is a real HTTPS origin (no placeholder, no preview or Vercel host, and no `workers.dev` origin other than exactly `https://approvefy-production.nirojannirojan68.workers.dev`)
- `SHOPIFY_API_KEY` is the production client `d915bdc3b1b08393f68636970989c5e8`
- `SUPABASE_URL` is the production project `yxdupqvjaubmqrolppkx`
- The `HYPERDRIVE` connection is not preview, local staging, the `:6543` pooler, or the placeholder
- `APPROVEFY_PREVIEW_TEST_BILLING` and `APPROVEFY_PREVIEW_ALLOWED_SHOP` are unset
- `SKIP_APP_SUBSCRIPTION_REQUIREMENT`, `MERCHANT_PLAN_OVERRIDE`, and `SHOPIFY_APP_SUBSCRIPTION_TEST` are unset (each bypasses or fakes billing; the validator also rejects them in `wrangler.jsonc`)

### Environment by category

Committed Worker vars (`wrangler.jsonc` `env.production.vars`): `APPROVEFY_RUNTIME`, `NODE_ENV`, `SUPABASE_UPLOAD_BUCKET`, `SHOPIFY_APP_URL`, `SCOPES`, `APPROVEFY_DURABLE_RATE_LIMIT`, `APPROVEFY_WORKER_NAME`, `APPROVEFY_PREVIEW_BUILD`, `APPROVEFY_PREVIEW_BUILD_TARGET`. Binding: `HYPERDRIVE`.

Required secrets (production values only; never copy preview values):

- `SHOPIFY_API_KEY`, `SHOPIFY_API_SECRET`
- `APPROVEFY_ENCRYPTION_KEY` (at least 32 chars). Vercel never had one: the pre-V2 release derives its SMTP key from `SHOPIFY_API_SECRET`, and V2 still decrypts those legacy `enc:` rows with `SHOPIFY_API_SECRET`. The key was generated on 2026-12-28 and protects every `enc:v2:` value written after cutover. Escrow it with the backup passphrase and never regenerate it.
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
5. SMTP passwords saved on the Worker are `enc:v2:` and the pre-V2 release cannot read them. With the production `DIRECT_URL`, `APPROVEFY_ENCRYPTION_KEY`, and `SHOPIFY_API_SECRET` in the environment, run `node scripts/db-rollback/smtp-v2-to-legacy.cjs` (read-only dry run). Then run `APPROVEFY_ALLOW_SMTP_ROLLBACK_REENCRYPT=1 node scripts/db-rollback/smtp-v2-to-legacy.cjs --execute --confirm-vercel-rollback`. The script converts only `SmtpSettings` rows. It verifies each new value with the pre-V2 algorithm, updates a row only if it is unchanged, and changes nothing if any row fails to decrypt. This is the only V2 ciphertext the pre-V2 release reads (`gdpr-dsar` values live in a V2-only table).
6. For other V2-only rows, prefer fix-forward on the Worker. URL rollback still serves existing merchant records stored in the original columns. V2-only columns and tables remain in PostgreSQL and are ignored by the current Vercel release until a later compatible deploy.
7. Keep Worker cron disabled during URL rollback so Vercel and the Worker cannot both drain jobs. Do not leave the same production webhook URI registered on both runtimes.

### Shopify client secret rotation (after cutover; separate approval)

`SHOPIFY_API_SECRET` currently does three jobs: Shopify OAuth and request verification, the key for legacy `enc:` SMTP rows, and the fallback key for `enc:v2:`. Shopify's documented zero-downtime rotation ([Manage your app credentials](https://shopify.dev/docs/apps/build/authentication-authorization/manage-credentials)) works like this. The new secret is created alongside the old one, and both stay active. Webhooks are signed with the oldest unrevoked secret until it is revoked. Every stored access token stays pinned to the old secret until it is refreshed or exchanged. Revoking early makes merchants lose access. Order:

1. Re-encrypt every legacy `enc:` `SmtpSettings` password to `enc:v2:` under `APPROVEFY_ENCRYPTION_KEY`. Then confirm no stored ciphertext depends on `SHOPIFY_API_SECRET`. After this step, Vercel rollback needs the converter above.
2. Ship verification that accepts both the old and new secrets (webhook HMAC, App Proxy signature, session-token JWT) and logs which secret verified each request. Neither `@shopify/shopify-app-react-router` nor this app supports two secrets today, so this is a code change with tests.
3. Dev Dashboard → Apps → Approvefy → Settings → Credentials → Rotate → Generate new secret. Do not revoke the old one.
4. Set the new secret as `SHOPIFY_API_SECRET` on the Worker. Keep the old one only in the dual-verification secret.
5. Re-pin every store's offline token (`expiringOfflineAccessTokens` is on): run a `grant_type=refresh_token` pass per store, or let the refresh cycle and token exchange finish. Confirm every `Session` row was refreshed after the rotation time.
6. Revoke the old secret. Keep accepting it for at least one hour, until the logs show no requests verifying with it. Then remove it.

Vercel cannot be used as a rollback target once step 4 starts, unless it gets the same secret and dual verification.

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
