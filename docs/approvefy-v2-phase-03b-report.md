# Approvefy V2 — Phase 03B Report
## Isolated Local Staging Environment & Critical Security Remediation

- **Date:** 2026-12-04
- **Branch:** `feature/approvefy-v2` (branched from `main` at `3b06b8042f8036f78a3751681fd55b03c0c2e764`)
- **Production Safety Verification:** Zero production DB writes, zero production schema changes, zero production Storage changes, zero `.env` / `prisma/schema.prisma` / `prisma/migrations/*` / `vercel.json` / `Dockerfile` / `shopify.app*.toml` modifications (`PROTECTED_DIFF=0`).
- **Original Backups Integrity:** Re-verified unchanged (`pg-backup-2026-12-03T23-23-29Z` `3/3` SHA-256 OK; `storage-all-buckets-2026-12-04T08-50-44Z\b2b-uploads` `5/5` SHA-256 OK).
- **PITR Status:** `UNVERIFIED` (requires Supabase Dashboard confirmation by project owner).

---

## 1. Isolated Local Staging Environment & Safe Startup Instructions

### 1.1 Provisioned Architecture
An isolated local PostgreSQL `17.9` staging environment and separate shadow database were provisioned **outside the Git repository** under `D:\Code Project\shopify apps\Approvefy\Approvefy\_approvefy-v2-staging`:

| Component | Verified Value | Isolation Guarantee |
|---|---|---|
| PostgreSQL Engine | `PostgreSQL 17.9` (`127.0.0.1:55433`) | Dedicated data dir (`_approvefy-v2-staging\pgdata`), separate from default port `5432` and production Supabase PG `17.6` |
| Staging Database | `approvefy_v2_staging` | `26/26` existing Prisma migrations applied cleanly via `prisma migrate deploy` |
| Shadow Database | `approvefy_v2_shadow` | Empty dedicated shadow database (`SHADOW_DB_VERIFIED=true`) |
| Synthetic Tenants | `2` independent merchants (`merchant-alpha.myshopify.com`, `merchant-beta.myshopify.com`) | Synthetic `AppSettings`, `FormConfig`, and `Registration` rows only; `0` production `Session` rows; `0` `SmtpSettings` rows; zero production PII |
| Local Private Storage Adapter | `_approvefy-v2-staging\storage` | Isolated local filesystem adapter (`APPROVEFY_LOCAL_STORAGE_DIR`), zero connection to production Supabase Storage |
| Outbound Email Kill-Switch | `APPROVEFY_DISABLE_OUTBOUND_EMAIL=1` | Suppresses all real SMTP/approval/rejection emails in staging |
| Placeholder Template | `.env.staging.example` | Placeholders only; production `.env` untouched |
| Shopify Dev Template | `shopify.app.dev.example.toml` | Separate non-production dev app template; production `shopify.app*.toml` untouched |
| Destination Guard | `scripts/dev-safety-guard.cjs` | Fail-closed rejection of production PostgreSQL hosts, Supabase URLs, and production Shopify domains |

### 1.2 Safe Startup, Status & Teardown Commands
```bash
# Start isolated PG 17.9 staging server, verify shadow DB, apply migrations, and seed 2 synthetic tenants
node scripts/staging/setup-local-staging.cjs --start-and-seed

# Check staging server status
node scripts/staging/setup-local-staging.cjs --status

# Stop isolated PG 17.9 staging server
node scripts/staging/setup-local-staging.cjs --stop

# Run isolated build or tests without inheriting production credentials
node scripts/run-isolated.cjs npm run build
npm test
```

---

## 2. Security Vulnerability Remediation Matrix

Each finding is classified strictly as one of:
- **`FIXED AND VERIFIED IN STAGING`**
- **`PARTIALLY FIXED`**
- **`DEFERRED WITH JUSTIFICATION`**
- **`UNRESOLVED`**
- **`PRODUCTION REMEDIATION PENDING`**

| # | Vulnerability / Finding | Classification | Remediation Summary & Verification Evidence |
|---|---|---|---|
| 1 | **Cross-tenant authorization in registration mutations & reads** (`approveCustomer`, `denyCustomer`, `deleteCustomer`, `getCustomerNotificationRecipient`, detail/list/export) | **FIXED AND VERIFIED IN STAGING** | Enforced verified merchant `session.shop` parameter and tenant-scoped `where: { id, shop }` / `updateMany` / `deleteMany` across `app/models/approval.server.ts`, `app/lib/shopify-company.server.ts`, `app/routes/app.customers._index.tsx`, `app/routes/app.customers.$id.tsx`, and `app/routes/app.export-customers.tsx`. Verified with live two-tenant negative tests against `approvefy_v2_staging` (`merchant-alpha` vs `merchant-beta`). |
| 2 | **Unauthorized file access** (`app/routes/app.customer-file.$id.tsx`) | **FIXED AND VERIFIED IN STAGING** | Added mandatory `authenticate.admin(request)`, strict tenant query `{ id, shop }` / `{ customerId, shop }`, safe filename sanitization, `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store`, and support for both `storage://` / legacy public URLs (via authenticated server download) and legacy base64 data. |
| 3 | **Cross-tenant file download & arbitrary URL SSRF proxy** (`app/routes/app.download-file.ts`) | **FIXED AND VERIFIED IN STAGING** | Added mandatory `authenticate.admin(request)`, strict registration ownership check (`registrationRowsOwnFileRef` against authenticated merchant's registrations only), removed arbitrary `fetch(fileUrl)` proxying, routed downloads exclusively through `downloadFileFromStorage()` with path-traversal and host guards + `nosniff` + `private, no-store`. |
| 4 | **Spoofed storefront customer identity & guest registration overwrite** (`api.config.tsx`, `api.register.tsx`, `api.check-phone.tsx`) | **FIXED AND VERIFIED IN STAGING** | Removed all trust in client-supplied `customerShopifyId`, `customerEmail`, and `loggedInShopifyCustomerId`. Derived customer identity exclusively from Shopify App Proxy's HMAC-signed `logged_in_customer_id` when `authenticate.public.appProxy` verifies `session.shop`. Blocked unauthenticated guest overwrite of existing registration rows (`ownerForWrite = verifiedShopifyOwnerGid`) while preserving legitimate new guest registrations. Added sliding-window rate limiting on `api.config`, `api.register`, and `api.check-phone`. |
| 5 | **Sensitive response caching & CORS isolation** (`api.config.tsx`, `api.check-phone.tsx`, `api.register.tsx`, `app.export-customers.tsx`, `vercel.json`) | **PARTIALLY FIXED** / **PRODUCTION REMEDIATION PENDING** | **Application layer FIXED AND VERIFIED IN STAGING:** Removed `Access-Control-Allow-Origin: *` on sensitive/proxy endpoints, enforced `Cache-Control: private, no-cache, no-store, must-revalidate` + `Vary: Origin, Cookie` on customer-specific responses, and scoped public config `ETag` by `(shop, locale, formId, formType, settingsUpdatedAt, formUpdatedAt, merchantPlan)`. **Edge CDN pending:** Protected `vercel.json` still contains a blanket `/api/config` `Cache-Control: public, s-maxage=300, stale-while-revalidate=600` override; reviewed candidate patch prepared in Section 4 below for owner approval. |
| 6 | **Hardcoded `"fallback-secret-key"` & unauthenticated AES-256-CBC writes** (`smtp.server.ts`, `api.register.tsx`, `approval.server.ts`) | **FIXED AND VERIFIED IN STAGING** | Created `app/lib/crypto.server.ts`. Removed all `"fallback-secret-key"` literals. Fails closed when `APPROVEFY_ENCRYPTION_KEY` (or fallback `SHOPIFY_API_SECRET >= 16 chars`) is missing. All new writes use versioned authenticated **AES-256-GCM** (`enc:v2:<iv>:<tag>:<ct>`) with unique 12-byte random nonces and domain-separated scrypt keys (`smtp` vs `registration-pwd`). Backward-compatible decryption of existing legacy `enc:<iv>:<ct>` AES-CBC rows verified without bulk re-encryption. |
| 7 | **Unsafe company deletion & non-atomic company approval** (`approval.server.ts`, `shopify-company.server.ts`) | **PARTIALLY FIXED** (Phase 03B immediate safety fixed; full V2 state machine **DEFERRED WITH JUSTIFICATION** to Phase 03C/04) | **Immediate safety FIXED AND VERIFIED IN STAGING:** Removed blind `resolveCompanyIdsFromShopifyCustomer()` company deletion; added `isShopifyCompanySafeToDelete()` requiring `contactCount <= 1` and `orderCount === 0` (fail-closed on API error). Moved `ensureCompanyContactOrderingRole()` and required GID validation **before** marking a registration `"approved"`. Blocked email/tag-only auto-reconciliation for `company` registrations. **Deferred to Phase 03C/04:** Persistent DB approval state machine (`approvalState`, `lastApprovalError`, `ApprovalAuditLog`, `shopifyCompanyId` columns) requires Phase 03C additive Prisma schema migration. |
| 8 | **No-op / broken GDPR compliance webhooks** (`webhooks.compliance.tsx`, `api.webhooks.tsx`, `gdpr-compliance.server.ts`) | **FIXED AND VERIFIED IN STAGING** | Implemented shared raw-body HMAC-SHA256 verified, tenant-scoped, idempotent compliance processor handling `customers/data_request`, `customers/redact`, and `shop/redact` **post-uninstall without requiring an active `Session` row**, including safe deletion of tenant-owned Storage files. Both `webhooks.compliance.tsx` and `api.webhooks.tsx` now delegate to `handleShopifyComplianceRequest()`. |
| 9 | **Public Supabase Storage bucket & 4 wide-open `public` RLS policies (`b2b-uploads`) + missing upload validation** | **PARTIALLY FIXED** / **PRODUCTION REMEDIATION PENDING** | **Application layer FIXED AND VERIFIED IN STAGING:** Added decoded byte-size (`<= 25 MB`) and magic-byte (PNG/JPEG/PDF) validation, tenant-scoped object paths (`tenants/<shopHash>/registrations/<ts>-<uuid>.<ext>`), path-traversal guards, `downloadFileFromStorage()`, `createSignedStorageUrl(ref, 60)`, and isolated local private Storage adapter. **Production Supabase Storage & real RLS integration PENDING:** Production bucket `b2b-uploads` and its 4 public policies were NOT modified during Phase 03B; real Supabase RLS integration tests require an isolated non-production Supabase project. Urgent containment proposal prepared in Section 5. |
| 10 | **Additional hardening (SSRF logo fetch, HTML attribute injection, CSV formula injection, open billing redirect, raw error exposure, rate limits)** | **FIXED AND VERIFIED IN STAGING** | Added `assertSafePublicHttpUrl()` + `redirect: "error"` + 2 MB size cap on email logo fetch (`approval-email.server.ts`, `rejection-email.server.ts`), `sanitizeEmailAttributeUrl()` + HTML attribute escaping, `escapeCsvCellSafe()` in `app.export-customers.tsx`, `isAllowedShopifyBillingUrl()` in `open-billing-confirmation.client.ts`, safe generic client errors in `api.config.tsx`/`api.register.tsx`/`api.check-phone.tsx`, and sliding-window rate limits. |
| 11 | **Production npm dependency advisories (`npm audit --omit=dev`)** | **DEFERRED WITH JUSTIFICATION** | Read-only `npm audit --omit=dev` reported `43` vulnerabilities (`1` low, `9` moderate, `32` high, `1` critical — e.g., `proxy-addr`, `react-router`, `nodemailer`, `vite`, `prisma`/`@prisma/config`, `sharp`). Per Phase 03B rules, no blind upgrades or `npm audit fix --force` were executed; schedule controlled dependency upgrades in a dedicated maintenance window with full E2E regression testing. |

---

## 3. Exact Files Changed / Added in Phase 03B

### New Files Created
- `.env.staging.example` — Safe placeholder-only staging environment template.
- `scripts/staging/setup-local-staging.cjs` — Automated isolated local PostgreSQL `17.9` staging + shadow DB + synthetic two-tenant seeder + local private Storage initializer.
- `app/lib/crypto.server.ts` — Versioned AES-256-GCM encryption (`enc:v2:...`), fail-closed key validation, domain separation, legacy AES-256-CBC read compatibility.
- `app/lib/security.server.ts` — Magic-byte & decoded size validation, tenant-scoped Storage path helpers, ownership matching, CSV formula escaping, SSRF IP/DNS guard, email URL sanitizer, rate limiter, outbound email kill-switch.
- `app/lib/gdpr-compliance.server.ts` — Raw-body HMAC-SHA256 verified, tenant-scoped, idempotent, post-uninstall GDPR compliance processor.
- `tests/security/phase03b-security-remediation.test.mjs` — `18` new security regression tests (including live two-tenant PostgreSQL `17.9` staging isolation verification).
- `docs/approvefy-v2-phase-03b-report.md` — This report.

### Existing Application Files Remediated
- `app/lib/supabase.server.ts` — Local private Storage adapter, decoded byte-size & magic-byte validation, tenant-scoped paths, `parseStorageReference()`, `downloadFileFromStorage()`, `createSignedStorageUrl()`, recursive `extractFileUrlsFromCustomData()` cleanup.
- `app/lib/smtp.server.ts` — Migrated to `crypto.server.ts` (no fallback key, AES-256-GCM writes, legacy CBC reads) + outbound email kill-switch.
- `app/lib/approval-email.server.ts` — SSRF-guarded logo fetch (`assertSafePublicHttpUrl`, `redirect: "error"`, 2 MB cap), sanitized HTML attribute URLs, outbound email kill-switch.
- `app/lib/rejection-email.server.ts` — SSRF-guarded logo fetch, sanitized HTML attribute URLs, outbound email kill-switch.
- `app/lib/shopify-company.server.ts` — Enforced `ensureCompanyContactOrderingRole()` and required GID checks **before** marking registration `"approved"`; tenant-scoped `updateMany`.
- `app/lib/checkout-guard-theme.server.ts` — Hardened client redirect helper `go()` against protocol-relative `//`, `/\`, and non-`http(s):` schemes.
- `app/lib/open-billing-confirmation.client.ts` — Added `isAllowedShopifyBillingUrl()` restricting billing redirects to HTTPS Shopify domains.
- `app/models/approval.server.ts` — Removed `"fallback-secret-key"`, required verified `shop` on `approveCustomer`, `denyCustomer`, `deleteCustomer`, `getCustomerNotificationRecipient`, and `tagOnlyApproveLinkedRegistration`; removed blind `resolveCompanyIdsFromShopifyCustomer()` deletion; added `isShopifyCompanySafeToDelete()`; blocked company auto-reconciliation via email/tags.
- `app/routes/app.customer-file.$id.tsx` — Added `authenticate.admin(request)`, strict tenant query, safe MIME/filename, `nosniff`, `private, no-store`.
- `app/routes/app.download-file.ts` — Added `authenticate.admin(request)`, tenant registration ownership check, removed SSRF arbitrary URL fetch, routed through `downloadFileFromStorage()`.
- `app/routes/app.customers._index.tsx` & `app/routes/app.customers.$id.tsx` — Passed verified merchant `shop` to `denyCustomer()` and `deleteCustomer()`.
- `app/routes/app.export-customers.tsx` — Applied `escapeCsvCellSafe()`, `Cache-Control: private, no-store, max-age=0`, `X-Content-Type-Options: nosniff`.
- `app/routes/api.config.tsx` — Switched to HMAC-signed App Proxy `logged_in_customer_id` exclusively (removed spoofable `customerShopifyId`/`customerEmail`), removed wildcard CORS, added rate limiting, tenant/locale/form-scoped ETag, safe generic error responses.
- `app/routes/api.register.tsx` — Migrated to `encryptSecretV2`, switched to signed App Proxy `logged_in_customer_id` exclusively, prevented unauthenticated guest overwrite of existing rows, passed `{ shop }` to Storage upload, added rate limiting, removed raw internal error exposure.
- `app/routes/api.check-phone.tsx` — Added rate limiting, `401` on unauthorized App Proxy, `private, no-cache, no-store, must-revalidate`, removed wildcard CORS and verbose errors.
- `app/routes/webhooks.compliance.tsx` & `app/routes/api.webhooks.tsx` — Wired to `handleShopifyComplianceRequest()`.
- `docs/approvefy-v2-checkpoint.md` — Updated with Phase 03B completion status.

---

## 4. Reviewed Candidate Patch for Protected `vercel.json` (NOT Applied)

`vercel.json` was **not modified** during Phase 03B (`PROTECTED DIFF: 0`). However, lines 28–33 of `vercel.json` currently set a blanket `Cache-Control: public, s-maxage=300, stale-while-revalidate=600` on `/api/config`, which overrides application-level `private, no-store` headers on Vercel's Edge CDN when customer-specific pending state is returned.

**Candidate Patch (Requires Explicit Owner Approval Before Applying):**
```diff
--- a/vercel.json
+++ b/vercel.json
@@ -25,12 +25,6 @@
         { "key": "Cache-Control", "value": "public, max-age=31536000, immutable" }
       ]
     },
-    {
-      "source": "/api/config",
-      "headers": [
-        { "key": "Cache-Control", "value": "public, s-maxage=300, stale-while-revalidate=600" }
-      ]
-    },
     {
       "source": "/app/api/analytics",
       "headers": [
```
**Why:** Removing the static `/api/config` header override lets `app/routes/api.config.tsx` control caching dynamically: `Cache-Control: private, no-cache, no-store, must-revalidate` + `Vary: Origin, Cookie` for logged-in customer responses, and tenant/locale/form-ETag revalidated caching for anonymous public config responses.

---

## 5. Urgent Production Supabase Storage Containment Proposal (Owner Approval Required)

> **Status:** PROPOSAL ONLY — **ZERO production Storage bucket, policy, or object modifications were executed during Phase 03B.**

### 5.1 Confirmed Production Exposure (from Phase 03A)
- Bucket: `b2b-uploads` (`public = true`)
- 4 overly permissive `public` RLS policies on `storage.objects`:
  - Public `SELECT` (unauthenticated read/enumeration of all customer uploads)
  - Public `INSERT` (unauthenticated arbitrary file upload)
  - Public `UPDATE` (unauthenticated overwrite of existing merchant files)
  - Public `DELETE` (unauthenticated deletion of merchant files)
- Existing objects: `3` (`78,172` bytes; encrypted backup verified `5/5` SHA-256 OK).

### 5.2 Compatibility Impact Assessment
- **Prerequisite:** Deploy Phase 03B application code (`app/lib/supabase.server.ts`, `app/routes/app.customer-file.$id.tsx`, `app/routes/app.download-file.ts`) with `SUPABASE_SERVICE_ROLE_KEY` (server-side only) configured in Vercel **before** flipping `b2b-uploads` to private.
- **Backward Compatibility:** Existing `Registration.customData` records containing legacy `https://<ref>.supabase.co/storage/v1/object/public/b2b-uploads/...` URLs will continue to download seamlessly through authenticated server routes (`app.download-file.ts` and `app.customer-file.$id.tsx`), because `parseStorageReference()` parses legacy public URLs and fetches them server-side via the service-role client.
- **Breaking impact if applied before code deploy:** Direct browser links to `object/public/b2b-uploads/...` will return `400`/`404` once the bucket is private. Wait until Phase 03B app code is deployed to production before flipping `public = false`, OR apply Step 1 (drop `INSERT`/`UPDATE`/`DELETE` public policies immediately — zero impact on reads!).

### 5.3 Recommended Two-Step Rollout SQL (Execute ONLY After Explicit Owner Approval)
```sql
-- STEP 1 (Immediate zero-downtime containment — safe even before app deploy):
-- Drop anonymous write/update/delete policies while preserving read compatibility until code deploy.
DROP POLICY IF EXISTS "Allow public uploads to b2b-uploads" ON storage.objects;
DROP POLICY IF EXISTS "Allow public updates to b2b-uploads" ON storage.objects;
DROP POLICY IF EXISTS "Allow public deletes to b2b-uploads" ON storage.objects;
-- (Replace policy names with exact pg_policies.policyname values observed in Phase 03A audit.)

-- STEP 2 (Immediately after deploying Phase 03B authenticated download routes with SUPABASE_SERVICE_ROLE_KEY):
-- Drop public SELECT policy and set bucket to private (deny-by-default; server uses service_role key).
DROP POLICY IF EXISTS "Allow public reads from b2b-uploads" ON storage.objects;
UPDATE storage.buckets SET public = false WHERE id = 'b2b-uploads';
```

### 5.4 Post-Rollout Validation
1. Verify unauthenticated `GET`, `POST`, `PUT`, and `DELETE` against `https://<prod-ref>.supabase.co/storage/v1/object/public/b2b-uploads/<key>` all return `400`/`401`/`403`/`404`.
2. Verify authenticated merchant download via `/app/download-file` and `/app/customer-file/:id` succeeds for the merchant's own registration and returns `403`/`404` for another merchant's file.
3. Verify new storefront file upload saves under `storage://b2b-uploads/tenants/<shopHash>/registrations/...` and downloads cleanly in Admin.

### 5.5 Rollback Instructions
If an unforeseen client requires temporary read restoration:
```sql
UPDATE storage.buckets SET public = true WHERE id = 'b2b-uploads';
-- Never restore public INSERT/UPDATE/DELETE policies.
```

---

## 6. Storage Integration Verification Status (Honest Distinction)

- **Private Storage Application Tests (Local Adapter):** **PASSED.** Verified upload magic-byte/decoded-size enforcement, tenant-scoped `tenants/<shopHash>/registrations/...` paths, `downloadFileFromStorage()`, legacy URL parsing, cross-tenant ownership rejection, and GDPR/delete cleanup using `APPROVEFY_LOCAL_STORAGE_DIR`.
- **Real Supabase RLS Policy Integration Tests:** **NOT RUN (requires an isolated non-production Supabase project).** We explicitly do **not** claim real Supabase Storage RLS enforcement has been tested against a live Supabase Storage server because no free non-production Supabase instance was provisioned in Phase 03B and production Supabase was strictly untouched.

---

## 7. Automated Test, Build & Audit Evidence

| Check | Command | Result |
|---|---|---|
| Existing Tests (`78` tests) | `npm test` | **PASS (`78/78`)** — zero regressions |
| New Phase 03B Security Tests (`18` tests) | `npm test` (`tests/security/phase03b-security-remediation.test.mjs`) | **PASS (`18/18`)**, `0` skipped (includes live two-tenant isolation query against local PG `17.9` `approvefy_v2_staging`) |
| Combined Test Total | `npm test` | **PASS (`96/96`, `0` fail, `0` skip)** |
| TypeScript Check | `npm run typecheck` | **PASS (`0` errors)** |
| ESLint Check | `npm run lint` | **PASS (`0` errors, `0` warnings)** |
| Isolated Production Build | `node scripts/run-isolated.cjs npm run build` | **PASS** (client `6.54s`, SSR server `2.50s`) |
| Read-Only Production Dependency Audit | `npm audit --omit=dev` | **43 pre-existing advisories** (`1` low, `9` moderate, `32` high, `1` critical); `0` newly introduced; no blind upgrades run |

---

## 8. Backward Compatibility Verification

- **Database tables & columns:** `prisma/schema.prisma` and all `26` `prisma/migrations/*` are **100% unchanged**.
- **Existing merchants, plans, forms, translations, emails, Classic Customer Accounts:** Preserved; `78/78` existing tests (storefront assets, redirect parity, Liquid serialization, checkout guard, onboarding setup, backup/dev guards) pass without modification.
- **Legacy SMTP & password ciphertext:** `decryptSecretCompat()` decrypts existing `enc:<iv>:<ct>` AES-CBC rows using `SHOPIFY_API_SECRET` even when a new `APPROVEFY_ENCRYPTION_KEY` is configured — zero forced re-encryption.
- **Legacy Storage URLs & base64 uploads:** Preserved through authenticated, tenant-verified server download endpoints.
- **Strict B2B Mode:** Not enabled automatically (additive V2 schema deferred to Phase 03C).

---

## 9. Rollback Instructions (Phase 03B)

Because zero commits, pushes, deploys, DB migrations, or production changes were performed:
1. To stop and remove the isolated local staging server:
   ```bash
   node scripts/staging/setup-local-staging.cjs --stop
   ```
   (Optionally delete `D:\Code Project\shopify apps\Approvefy\Approvefy\_approvefy-v2-staging`.)
2. To revert any Phase 03B code changes on `feature/approvefy-v2`, restore from the off-repo Phase 02C checkpoint (`approvefy-phase02c-checkpoint-20261204-043303`) or `git checkout -- <file>`. `main` remains untouched at `3b06b8042f8036f78a3751681fd55b03c0c2e764`.

---

## 10. Exact Phase 03C Requirements (Awaiting Explicit Owner Authorization)

Phase 03C must NOT start until explicitly authorized. Scope for Phase 03C:
1. **Additive V2 Prisma Schema Migration** (strictly additive — zero destructive drops/renames, default `strictB2bMode = false`):
   - `Registration`: `approvalState`, `lastApprovalError`, `shopifyCompanyId`, `shopifyCompanyLocationId`, `shopifyCompanyContactId`, `approvalAttemptedAt`
   - `AppSettings`: `strictB2bMode` (`Boolean @default(false)`), `defaultCompanyOrderingRole`
   - New additive tables: `ApprovalAuditLog` and `RegistrationFile` (tracking private Storage objects, bucket, tenant-scoped path, MIME, byte size, SHA-256)
   - Migrate and test against `approvefy_v2_staging` + `approvefy_v2_shadow` first (`prisma migrate dev`), verifying zero drift and full backward compatibility.
2. **Owner-Approved Production Remediation Prerequisites (Optional/Parallel):**
   - Approve & apply `vercel.json` candidate patch (Section 4) to eliminate CDN caching of `/api/config`.
   - Approve & execute two-step production `b2b-uploads` Storage containment (Section 5) and provision an isolated non-production Supabase project if live RLS integration testing is required before production rollout.
   - Confirm Supabase Dashboard plan and **PITR** status.
   - Configure dedicated `APPROVEFY_ENCRYPTION_KEY` in production Vercel environment variables prior to deploying Phase 03B.
