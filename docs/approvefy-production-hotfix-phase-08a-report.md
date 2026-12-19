# Approvefy — Phase 08A Production Security Hotfix Preparation & Release Safety Report

> **Date:** 2026-12-04  
> **Phase:** Phase 08A — Urgent Production Security Hotfix Preparation & Release Safety Verification  
> **Authorization Scope:** Isolated local preparation & verification ONLY. Zero production deployment, zero production DB/Storage/Shopify/Vercel/env modifications, zero Git pushes or merges.  
> **Hotfix Branch / Worktree:** `hotfix/approvefy-production-security` at `D:\Code Project\shopify apps\Approvefy\Approvefy\_approvefy-hotfix-worktree`  
> **Preserved V2 Branch / Worktree:** `feature/approvefy-v2` at `d:\Code Project\shopify apps\Approvefy\Approvefy\b2b-customer-valid` (completely preserved; `178/178` tests still PASS)

---

## 1. Executive Summary

Phase 08A prepared and verified an independent, surgical, **26-migration-compatible** production security hotfix branch (`hotfix/approvefy-production-security`) branched directly from verified `main` / `origin/main` (`3b06b8042f8036f78a3751681fd55b03c0c2e764`).

This hotfix remediates all urgent live production vulnerabilities **without** merging V2 features, **without** requiring the Phase 03C 27th database migration, **without** adding Shopify OAuth scopes, and **without** activating Strict B2B Mode.

- **Local 26-Migration Schema Compatibility:** Verified on isolated PostgreSQL `17.9` (`127.0.0.1:55433/approvefy_hotfix_26m_staging`, exact `26/26` historical production migrations; `0` V2 tables).
- **Hotfix Verification Gates:**
  - `npm test` (10 integration & security suites): **10/10 PASS**
  - `npm run typecheck`: **PASS (`0` errors)**
  - Hotfix-modified files ESLint: **PASS (`0` errors, `0` warnings)** _(full-repo `npm run lint` reports `23` pre-existing untouched `main` baseline lint errors from `3b06b80`)_
  - `npx prisma validate`: **PASS**
  - `npm run build` (client + SSR): **PASS**
  - Dependency Audit (`--omit=dev`): **`0` critical, `0` runtime-reachable high** (`8` total build/CLI-only advisories; `42` total including devDependencies)
- **Independent V2 Branch Preserved:** `feature/approvefy-v2` untouched and reverified at **`178/178` PASS**.

---

## 2. Production Baseline & Git Isolation Verification

| Item | Verified Value | Notes |
|---|---|---|
| Local `main` HEAD | `3b06b8042f8036f78a3751681fd55b03c0c2e764` | `feat: declare storefront network access in shopify.app.toml` |
| Remote `origin/main` (`git ls-remote`) | `3b06b8042f8036f78a3751681fd55b03c0c2e764` | Matches local `main` byte-for-byte |
| Vercel Production Deployment Commit | **Owner Dashboard Check Required** | Must be verified in Vercel Dashboard -> Project -> Deployments before Phase 08B deploy |
| Hotfix Worktree | `D:\Code Project\shopify apps\Approvefy\Approvefy\_approvefy-hotfix-worktree` | Branch `hotfix/approvefy-production-security` |
| V2 Worktree | `d:\Code Project\shopify apps\Approvefy\Approvefy\b2b-customer-valid` | Branch `feature/approvefy-v2` (unmodified) |
| Isolated Hotfix PG Database | `127.0.0.1:55433/approvefy_hotfix_26m_staging` | PG `17.9`, exact `26/26` migrations |

---

## 3. Production Application Security Fixes Implemented (26-Migration Compatible)

| # | Vulnerability Class | Files Modified / Added (Hotfix Branch) | Remediation Verified |
|---|---|---|---|
| 1 | Unauthenticated & cross-tenant file downloads | `app/routes/app.customer-file.$id.tsx` | Added mandatory `authenticate.admin(request)`, strict `shop` query filter, sanitized `Content-Disposition`, `Cache-Control: private, no-store, max-age=0`, and Storage-backed fallback via `downloadFileFromStorage`. |
| 2 | Arbitrary URL proxy / Cross-tenant IDOR / SSRF | `app/routes/app.download-file.ts`, `app/routes/app.customers.$id.tsx` | Removed raw `fetch(fileUrl)`. Enforced `authenticate.admin(request)`, strict `parseStorageReference`, PostgreSQL tenant ownership verification (`registrationRowsOwnFileRef`), and server-side service-role Storage download supporting BOTH new `storage://` refs AND legacy `https://.../object/public/b2b-uploads/...` URLs. Updated Admin customer detail View/Thumbnail/Download to route through `/app/download-file`. |
| 3 | Cross-tenant approval, denial, deletion & notification leaks | `app/models/approval.server.ts`, `app/routes/app.customers._index.tsx`, `app/routes/app.customers.$id.tsx` | Enforced strict `shop` ownership checks in `approveCustomer`, `denyCustomer`, `deleteCustomer`, `getRegistrationEmail`, and `getCustomerNotificationRecipient` (fail-closed when shop context missing or mismatched). |
| 4 | Unsafe existing Shopify Company deletion | `app/models/approval.server.ts` | Added pre-delete GraphQL check `inspectCompanyBeforeDelete` (`contactCount`, `ordersCount { count }`). Refuses `companyDelete` if `contactCount > 1` or `ordersCount > 0`. |
| 5 | Storefront identity spoofing & unauthenticated registration overwrite | `app/routes/api.config.tsx`, `app/routes/api.register.tsx`, `app/routes/api.check-phone.tsx` | Removed client-spoofable `customerShopifyId` / `customerEmail` query params and untrusted `formData.get("loggedInShopifyCustomerId")`. Exclusively uses Shopify App Proxy HMAC-signed `logged_in_customer_id`. Blocked unauthenticated guest overwrite of existing/orphan registrations. Added sliding-window rate limiting to `/api/register` and `/api/check-phone`. |
| 6 | Vercel CDN & customer-specific cache leakage | `vercel.json`, `app/routes/api.config.tsx` | Replaced static `/api/config` `public, s-maxage=300, stale-while-revalidate=600` override with `private, no-store, max-age=0`. Added `private, no-store, max-age=0` to `/api/register`, `/api/check-phone`, `/app/download-file`, `/app/customer-file/(.*)`, `/app/export-customers`. Scoped config ETag by `shop`, `formId`, `locale`, `settingsUpdatedAt`, `formConfigUpdatedAt`, `merchantPlan` and removed public CDN caching. |
| 7 | Hardcoded encryption fallback key & unauthenticated AES-CBC | `app/lib/crypto.server.ts`, `app/lib/smtp.server.ts`, `app/models/approval.server.ts`, `app/routes/api.register.tsx` | Removed ALL `"fallback-secret-key"` occurrences. Introduced dedicated `APPROVEFY_ENCRYPTION_KEY` (fail-closed if missing or `< 16` chars), versioned authenticated AES-256-GCM (`enc:v2:`) for new writes, and zero-downtime decryption compatibility for legacy `enc:` AES-CBC and prior `enc:v2:` records under `SHOPIFY_API_SECRET`. |
| 8 | Broken post-uninstall GDPR webhooks & missing redaction | `app/lib/gdpr-compliance.server.ts`, `app/routes/webhooks.compliance.tsx`, `app/routes/api.webhooks.tsx` | Strict raw-body HMAC-SHA256 verification without requiring an active `Session` row (works 48h post-uninstall for `shop/redact`). Idempotent tenant-scoped redaction across ONLY 26-migration tables (`Registration`, `FormConfig`, `EmailTemplate`, `SmtpSettings`, `AppSettings`, `Session`) + owned Storage cleanup. |
| 9 | Unvalidated uploads, flat public Storage paths & anon-key fallback | `app/lib/supabase.server.ts`, `app/lib/security.server.ts` | Removed `SUPABASE_ANON_KEY` / `SUPABASE_PUBLISHABLE_KEY` fallback — strictly requires server-side `SUPABASE_SERVICE_ROLE_KEY` / `SUPABASE_SECRET_KEY`. Enforced magic-byte signature validation (JPEG/PNG/PDF), 25 MB limit, traversal prevention, and tenant-scoped private paths (`tenants/<shopHash>/registrations/<ts>-<uuid>.<ext>` returning `storage://b2b-uploads/...`). |
| 10 | Email logo SSRF & HTML attribute injection | `app/lib/approval-email.server.ts`, `app/lib/rejection-email.server.ts` | Added `assertSafePublicHttpUrl` (blocks loopback, RFC1918, `169.254.169.254`, `::1`, localhost, DNS rebinding, redirects) and `sanitizeEmailAttributeUrl`. |
| 11 | Open redirect on billing confirmation | `app/lib/open-billing-confirmation.client.ts` | Enforced strict HTTPS Shopify host allowlist (`admin.shopify.com`, `*.myshopify.com`, `shopify.com`). |
| 12 | CSV formula injection | `app/routes/app.export-customers.tsx` | Neutralized leading `=`, `+`, `-`, `@`, `\t`, `\r` via `escapeCsvCellSafe` and enforced `Cache-Control: private, no-store, max-age=0`. |
| 13 | Sensitive error & log exposure | `app/lib/security.server.ts`, routes & server libs | Added `sanitizeErrorForLog` redacting Postgres URLs, Bearer tokens, Shopify `shpat_` tokens, Supabase `sb_secret_` keys, JWTs, and `enc:` ciphertexts. |

---

## 4. Vercel Cache Security & Post-Deployment Invalidation

- **Root Cause Removed:** `main` (`3b06b80`) had a static `vercel.json` header override setting `Cache-Control: public, s-maxage=300, stale-while-revalidate=600` on `/api/config`, which could force Vercel's Edge Network to cache customer-specific responses (`loggedInCustomerHasPendingRegistration`, `storefrontCustomerTags`) and leak them across shoppers or merchants.
- **Hotfix `vercel.json`:** Explicitly enforces `Cache-Control: private, no-store, max-age=0` on `/api/config`, `/api/register`, `/api/check-phone`, `/app/download-file`, `/app/customer-file/(.*)`, and `/app/export-customers`.
- **Cache Invalidation & Verification (for Phase 08B after deploy):**
  1. New Vercel production deployment automatically invalidates prior deployment edge caches; additionally run Vercel Dashboard -> Project -> Settings -> Caches -> **Purge Data/CDN Cache** (if enabled) immediately post-deploy.
  2. Verify with `curl -sI "https://<prod-host>/api/config?shop=<test-shop>"` that `cache-control` contains `private, no-store, max-age=0` and `x-vercel-cache` is `MISS` / `BYPASS` (NEVER `HIT`!).
  3. Verify two consecutive requests for different customers/merchants return distinct non-cached responses with zero shared ETag collision.

---

## 5. Supabase Storage Private-Bucket Transition Strategy (Official Behavior Verified)

### Critical Official Supabase Storage Invariant
Per official Supabase Storage architecture:
- When `storage.buckets.public = true`, the public endpoint `/storage/v1/object/public/<bucket>/<path>` serves objects **without evaluating `storage.objects` RLS `SELECT` policies**.
- Therefore, **dropping the public `SELECT` RLS policy alone DOES NOT protect objects in a public bucket!**
- Conversely, flipping `storage.buckets.public = false` **BEFORE** deploying the authenticated server-side `/app/download-file` proxy would break merchant viewing/downloading of all existing legacy `https://<project>.supabase.co/storage/v1/object/public/b2b-uploads/...` URLs!

### Exact Safe Transition Sequence (Detailed SQL in Deployment Checklist)
1. **Verify Vercel has `SUPABASE_SERVICE_ROLE_KEY` (or `SUPABASE_SECRET_KEY`) set server-side** (never exposed via `VITE_*` or client bundles).
2. **Deploy Hotfix Application Code FIRST:**
   - All admin View/Thumbnail/Download links now route through `/app/download-file`, which parses **both** legacy `https://.../object/public/b2b-uploads/registrations/...` URLs AND new `storage://b2b-uploads/tenants/...` references and downloads bytes server-side via the authenticated `service_role` Storage client.
   - All new uploads automatically write to private tenant-scoped paths (`tenants/<shopHash>/registrations/<ts>-<uuid>.<ext>`) and store `storage://b2b-uploads/...` references.
3. **Drop the 4 Overly Permissive `storage.objects` Policies (`b2b-uploads`)** (stops anonymous uploads, updates, deletes, and bucket listing immediately).
4. **Flip `UPDATE storage.buckets SET public = false WHERE id = 'b2b-uploads';`** (immediately blocks direct anonymous `/storage/v1/object/public/b2b-uploads/...` retrieval!).
5. **Legacy & Cached URL Handling:**
   - Direct anonymous HTTP fetches to legacy `.../object/public/b2b-uploads/...` URLs immediately return `400/404` once CDN edge cache expires (Supabase Storage CDN cache TTL defaults to `3600s` for previously cached public URLs; any already-exposed sensitive URL should be considered exposed until cache expiry or object rotation if ever required).
   - Existing `Registration.customData` legacy URLs continue to work **100% seamlessly** for authenticated merchants via `/app/download-file` because `parseStorageReference()` extracts `(bucket, objectPath)` and fetches via `service_role` `storage.from(bucket).download(objectPath)`.
   - Historical **2 missing file references** and **3 unreferenced Storage objects** are preserved untouched unless separately authorized for cleanup.

---

## 6. Production Encryption Key Preparation (`APPROVEFY_ENCRYPTION_KEY`)

- **Key Generation & Handling Rule:** Generate exclusively on the owner's trusted local workstation during Phase 08B and paste directly into Vercel Dashboard -> Environment Variables (`Production`, Sensitive/Encrypted) — **NEVER** print to shared chat, commit to Git, save in documentation, or pass via shell command-line arguments.
- **Secure Local Generation (Clipboard-Only, Zero Terminal Print):**
  - PowerShell (copies 64-hex-char 256-bit key directly to Windows clipboard without printing):
    ```powershell
    node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('hex'))" | Set-Clipboard
    ```
  - Immediately clear clipboard after pasting into Vercel (`Set-Clipboard -Value ""`) and back up the key ONLY in the owner's password manager / encrypted off-repo vault.
- **Verified Rotation & Backward Compatibility (Tested in Test #7):**
  - Existing production `enc:` (AES-256-CBC under `SHOPIFY_API_SECRET`) SMTP passwords & registration records: **DECRYPTABLE** with zero DB migration.
  - Prior `enc:v2:` (AES-256-GCM under `SHOPIFY_API_SECRET`) records: **DECRYPTABLE** via secondary key fallback.
  - New writes after setting `APPROVEFY_ENCRYPTION_KEY`: **AES-256-GCM (`enc:v2:`)** encrypted exclusively with `APPROVEFY_ENCRYPTION_KEY` (cannot be decrypted by `SHOPIFY_API_SECRET` alone).

---

## 7. Hotfix Dependency Security Audit (Section 7)

| Metric | Production Baseline (`3b06b80`) | Hotfix (`hotfix/approvefy-production-security`) |
|---|---|---|
| `api-translator` / Puppeteer chain | Present (high/critical transitive CVEs) | **Removed** (LibreTranslate & MyMemory preserved) |
| `react-router` / `@react-router/*` | `7.12.0` | **`^7.18.7`** |
| `sharp` | `0.34.5` | **`^0.35.6`** |
| `nodemailer` | `8.0.1` | **`^10.6.3`** |
| `prisma` / `@prisma/client` | Mismatched (`6.16.3` / `6.19.2`) | **Synced (`^6.19.2` / `^6.19.2`)** |
| `npm audit --omit=dev` Total | High/Critical runtime advisories | **`8` total (`0` critical, `5` high, `3` moderate)** |
| `npm audit` (All incl. devDeps) | Unremediated | **`42` total (`0` critical, `37` high, `5` moderate)** |
| **Runtime-Reachable Critical** | Present | **`0`** |
| **Runtime-Reachable High** | Present | **`0`** |

**Breakdown of Remaining `8` Production-Tree (`--omit=dev`) Advisories (Zero Runtime Reachability):**
1. `prisma`, `@prisma/config`, `effect`, `@shopify/shopify-app-session-storage-prisma` (`5` high / `1` moderate): Prisma v6 CLI / config loader only — NOT imported by runtime React Router SSR bundle (`@prisma/client` runtime engine only). Upgrading to Prisma v7/v8 is a breaking major change excluded from a minimal security hotfix.
2. `@vercel/react-router`, `@vercel/static-config`, `deepmerge-ts`, `ajv` (`2` moderate): Vercel build-time route config bundler (`ajv` schema validation runs at build time on static route config, NOT on untrusted user requests at runtime).

Node.js version verified: `v22.15.0` (matches `"engines": { "node": "22.x" }`). Lockfile regenerated cleanly without `--force`.

---

## 8. Backup & Recovery Readiness + PITR Status (Section 8)

- **Original Off-Repo Encrypted Backups Re-Verified (Unchanged):**
  - PostgreSQL: `D:\Code Project\shopify apps\Approvefy\Approvefy\_approvefy-v2-backups\prod-db\pg-backup-2026-12-03T23-23-29Z` (`3/3` SHA-256 OK)
  - Storage (`b2b-uploads`): `D:\Code Project\shopify apps\Approvefy\Approvefy\_approvefy-v2-backups\prod-storage\storage-all-buckets-2026-12-04T08-50-44Z\b2b-uploads` (`5/5` SHA-256 OK)
- **Important:** The Dec 3–4 snapshots are **NOT** sufficient as the final pre-deployment backup. A **fresh encrypted PostgreSQL + Supabase Storage backup with SHA-256 checksums and object reconciliation** MUST be executed immediately prior to Phase 08B (exact runbook in `docs/approvefy-production-hotfix-deployment-checklist.md`).
- **PITR Status:** **`UNVERIFIED`** (requires owner confirmation in Supabase Dashboard -> Project Settings -> Database -> Backups).
  - **If PITR is Unavailable (e.g., Free/Pro without PITR add-on):**
    1. Enforce a brief maintenance/freeze window immediately after capturing the fresh encrypted `pg_dump` + Storage snapshot.
    2. Note that Phase 08B makes **ZERO schema migrations** and **ZERO production row/object modifications** — only application deployment, Storage policy/visibility hardening, and `APPROVEFY_ENCRYPTION_KEY` addition.
    3. Require explicit owner risk acceptance of the RPO gap (time between fresh pre-deploy snapshot and any catastrophic failure) before proceeding without PITR.

---

## 9. V2 Release Blocker Verification — Durable Grant Recovery Execution (Section 10)

Reviewed `feature/approvefy-v2` (`app/lib/b2b-approval-engine.server.ts`, `app/lib/b2b-checkout-grants.server.ts`, `vercel.json`):

| Check | Status | Honest Assessment |
|---|---|---|
| Pending grant operations survive process restarts | **VERIFIED (Local PG 17.9)** | `grant_sync_pending` + `grantOutbox` persisted in PostgreSQL before any remote Shopify checkout grant write. |
| Remote Shopify grants cannot bypass uncommitted approval prerequisites | **VERIFIED (Local PG 17.9 + Mocked GraphQL)** | Commit-Before-Grant invariant enforced; transaction failure leaves 0 grants. |
| Stale workers cannot restore revoked authorization | **VERIFIED (Local PG 17.9 + Mocked GraphQL)** | Monotonic `revocationRevision` tombstones + `compareDigest` CAS block stale replays across repeated approve/revoke cycles. |
| Notification ambiguity handled honestly | **VERIFIED (Local PG 17.9)** | Emails never sent prior to durable commit + grant verification; ambiguous failures recorded distinctly without silent success. |
| **Reliable automated recovery worker execution on Vercel serverless** | **BLOCKER IDENTIFIED (UNWIRED)** | `syncPendingCheckoutGrantOutbox` is implemented and tested locally, **but NO scheduled Vercel Cron endpoint (`vercel.json` `crons` + authenticated `/api/internal/grant-outbox-reconcile` route) or admin manual retry button currently invokes it automatically in production!** |
| Real Shopify Plus B2B / WASM / OTP / non-prod Supabase integration | **NOT RUN (MANDATORY V2 GATE)** | Mocked & local PG `17.9` tests do NOT substitute for real Shopify and Supabase runtime verification (scheduled for Phase 08C). |

> **Action for Phase 08C/08D (V2 only — NOT part of Phase 08A/08B hotfix):** Wire a bounded, authenticated Vercel Cron route (`CRON_SECRET`) + observable metrics + admin "Retry Pending Grants" action calling `syncPendingCheckoutGrantOutbox` before Phase 09 V2 release.

---

## 10. Separated Test Results (Mocked vs Local DB vs Real Integration)

| Test Category | Scope / Environment | Result |
|---|---|---|
| **Hotfix Local PG 17.9 + Local Private Storage Integration** (`tests/hotfix-security.test.mjs`) | Real isolated PG `17.9` at `26/26` migrations (`approvefy_hotfix_26m_staging`), real local disk private storage, mocked Shopify Admin GraphQL | **10/10 PASS** (`0` fail, `0` skipped) |
| **Hotfix TypeScript (`npm run typecheck`)** | `_approvefy-hotfix-worktree` | **PASS (`0` errors)** |
| **Hotfix Lint (modified files)** | `npx eslint` on all 17 hotfix TS/TSX files | **PASS (`0` errors, `0` warnings)** _(full-repo `npm run lint` has 23 pre-existing untouched `main` errors)_ |
| **Hotfix Prisma Validation** | `npx prisma validate` + `migrate status` (`26/26`) | **PASS** |
| **Hotfix Production Build** | `npm run build` (Vite client + React Router SSR) | **PASS** |
| **V2 Independent Branch Regression (`feature/approvefy-v2`)** | Local PG `17.9` (`27/27`), local private storage, real `2026-10` WASM, mocked Shopify GraphQL | **178/178 PASS** (`0` fail) |
| **Real Live Shopify & Real Non-Production Supabase Integration** | Live Shopify Dev Store + Non-Prod Supabase Project | **NOT RUN** (Reserved for Phase 08C) |
