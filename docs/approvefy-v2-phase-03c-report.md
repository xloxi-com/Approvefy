# Approvefy V2 — Phase 03C Report
## Additive Database Architecture, Private Storage Foundation & B2B Persistence

- **Date:** 2026-12-04
- **Branch:** `feature/approvefy-v2` (branched from `main` at `3b06b8042f8036f78a3751681fd55b03c0c2e764`)
- **Target Executed:** Isolated local staging PostgreSQL `17.9` ONLY (`127.0.0.1:55433`, `approvefy_v2_staging` & `approvefy_v2_shadow`).
- **Production Safety Verification:** Zero production DB writes, zero production migrations, zero production Storage changes, zero `.env` / `vercel.json` / `Dockerfile` / `shopify.app*.toml` modifications, zero edits to any of the `26` historical migrations.
- **Original Backups Integrity:** Re-verified unchanged (`pg-backup-2026-12-03T23-23-29Z` `3/3` SHA-256 OK; `storage-all-buckets-2026-12-04T08-50-44Z\b2b-uploads` `5/5` SHA-256 OK).
- **PITR Status:** `UNVERIFIED` (requires Supabase Dashboard confirmation by project owner).

---

## 1. Exact Additive Schema Additions & Migration Identity

### 1.1 Canonical Schema Source of Truth
- **Authoritative:** `prisma/schema.prisma` + `prisma/migrations/*` (`27` total migrations: `26` untouched historical + `1` new Phase 03C additive migration).
- **Stale Legacy Reference Files (Not Overwritten, Must Not Be Executed):** `prisma/schema.sql` and `supabase/schema.sql` remain untouched as historical reference snapshots and are marked superseded by `prisma/schema.prisma`.

### 1.2 New Additive Migration
- **Migration Name:** `20261204153000_phase03c_additive_b2b_audit_and_files`
- **SHA-256 Checksum:** `c1e68fc9820921a3bab3e729f76c6b5820431ae2d398b9288f12103b036826a1`
- **SQL Review Result:** **ZERO destructive DDL detected.** No `DROP TABLE`, `DROP COLUMN`, `DROP INDEX`, `TRUNCATE`, `DELETE FROM`, `RENAME`, table rewrites, or `NOT NULL` columns without safe defaults.
- **Historical Migration Integrity:** All `26/26` prior migrations remain byte-for-byte unchanged (`git diff` empty; `27/27` exact checksum matches in `approvefy_v2_staging._prisma_migrations`).

### 1.3 Additive Fields on Existing Models (100% Backward Compatible)

#### `Registration` (all `16` existing columns, `status` values `"pending"|"approved"|"denied"`, `customerId`, `customData`, PK, and `12` existing indexes preserved)
| Column | Type | Default / Nullable | Purpose |
|---|---|---|---|
| `shopifyCompanyId` | `String?` | `NULL` | Structured Shopify `gid://shopify/Company/...` |
| `shopifyCompanyLocationId` | `String?` | `NULL` | Structured Shopify `gid://shopify/CompanyLocation/...` |
| `shopifyCompanyContactId` | `String?` | `NULL` | Structured Shopify `gid://shopify/CompanyContact/...` |
| `registrationType` | `String?` | `NULL` | Structured form/account type (`wholesale` / `multi_step` / `company`) |
| `approvalState` | `String?` | `NULL` | Phase 04 state machine (`not_started` / `in_progress` / `completed` / `partial_failure` / `failed`) |
| `approvalError` | `String?` | `NULL` | Sanitized non-secret diagnostic error summary |
| `approvalVerifiedAt` | `DateTime?` | `NULL` | Last Shopify customer/company/ordering verification timestamp |
| `approvalOperationId` | `String?` | `NULL` | Idempotent operation UUID for Phase 04 retry correlation |
| `approvalVersion` | `Int` | `0` (`NOT NULL DEFAULT 0`) | Optimistic concurrency version counter (metadata-only instant PG 17 add) |
| `approvalLeaseExpiresAt` | `DateTime?` | `NULL` | Concurrency lease expiry preventing overlapping approvals |

- **New Indexes & Constraints on `Registration`:**
  - `UNIQUE ("id", "shop")` (`Registration_id_shop_key`) — guaranteed 100% unique on all `481` historical rows because `id` is already PK; enables DB-enforced tenant composite foreign keys!
  - `INDEX ("shop", "shopifyCompanyId")` (`Registration_shop_shopifyCompanyId_idx`)
  - `INDEX ("shop", "approvalState")` (`Registration_shop_approvalState_idx`)
  - `INDEX ("shop", "registrationType")` (`Registration_shop_registrationType_idx`)

#### `AppSettings` (all `13` existing columns, merchant plans, and settings preserved)
| Column | Type | Default / Nullable | Purpose |
|---|---|---|---|
| `b2bAccessSettings` | `Json?` | `NULL` | Opt-in V2 B2B access config; **`strictB2bMode` defaults to `false`** when `NULL`/unset |
| `customerAccountsVersion` | `String?` | `NULL` | Cached Shopify Customer Accounts mode (`classic` / `new` / `unknown`) |

### 1.4 New Additive Tables, Relationships & Indexes

#### `ApprovalAuditLog` (Append-Only Tenant-Scoped Audit Trail)
- Columns: `id`, `shop`, `registrationId?`, `operationId`, `eventType`, `previousState?`, `newState?`, `outcome`, `errorCode?`, `actorType`, `actorId?`, `metadata?`, `createdAt`.
- Constraints & Indexes:
  - `UNIQUE ("shop", "operationId", "eventType")` (`ApprovalAuditLog_shop_operationId_eventType_key`) — guarantees idempotency for Phase 04 retries.
  - `INDEX ("shop", "createdAt" DESC)`
  - `INDEX ("shop", "registrationId", "createdAt" DESC)`
  - `INDEX ("shop", "operationId")`
- No unsafe cascading delete; nullable `registrationId` supports both shop-level events and GDPR erasure (`redactApprovalAuditLogsForGdpr`).

#### `RegistrationFile` (Tenant-Scoped Private File Metadata)
- Columns: `id`, `shop`, `registrationId`, `fieldKey`, `storageProvider` (`'supabase_private'`), `bucket`, `objectPath`, `originalFilename`, `mimeType`, `byteSize`, `sha256?`, `migrationStatus` (`'active'`), `createdAt`, `deletedAt?`.
- Constraints & Indexes:
  - **Composite Foreign Key:** `FOREIGN KEY ("registrationId", "shop") REFERENCES "Registration"("id", "shop") ON DELETE RESTRICT ON UPDATE CASCADE` — makes it **mathematically impossible at the PostgreSQL database level** for a `RegistrationFile` owned by one merchant to reference another merchant's `Registration`, and blocks accidental blind cascading deletes.
  - `UNIQUE ("bucket", "objectPath")` (`RegistrationFile_bucket_objectPath_key`)
  - `INDEX ("shop", "registrationId")`
  - `INDEX ("shop", "createdAt" DESC)`
  - `INDEX ("shop", "migrationStatus")`

---

## 2. Tenant Authorization, Data Access & Private Storage Integration

### 2.1 New & Updated Persistence Modules
- **`scripts/staging/run-staging-prisma.cjs`**: Fail-closed Prisma CLI wrapper locked exclusively to `127.0.0.1:55433` (`approvefy_v2_staging` / `approvefy_v2_shadow`). Overrides `DATABASE_URL`, `DIRECT_URL`, `SHADOW_DATABASE_URL`, `SHOPIFY_API_KEY`, `SUPABASE_URL`, and scrubs `PG*`/`SMTP*`/`SHOPIFY_FLAG_*` so Prisma can never silently read production credentials from `.env`.
- **`app/lib/b2b-persistence.server.ts`**:
  - `readRegistrationCompanyIds()` & `readRegistrationType()` — dual-read structured V2 columns first, falling back safely to legacy `_shopifyCompanyId`, `_shopifyCompanyLocationId`, `_shopifyCompanyContactId`, `_approvefyFormType` keys.
  - `normalizeShopifyCustomerIdentifiers()` — supports both numeric Shopify customer IDs and GIDs.
  - `parseB2bAccessSettings()`, `getB2bAccessSettingsForShop()`, `saveB2bAccessSettingsForShop()` — Strict B2B Mode always defaults to `false`.
  - `dualWriteRegistrationB2bPersistence()` — tenant-scoped dual-write preserving all unrelated `customData` keys.
  - `acquireRegistrationApprovalLease()` & `releaseRegistrationApprovalLease()` — optimistic concurrency (`approvalVersion`) & lease management for Phase 04.
- **`app/lib/approval-audit.server.ts`**: Append-only `appendApprovalAuditLog()`, recursive credential/PII metadata scrubber (`sanitizeAuditMetadata`), tenant-scoped readers, idempotency on `(shop, operationId, eventType)`, and GDPR erasure (`redactApprovalAuditLogsForGdpr`).
- **`app/lib/registration-files.server.ts`**: `uploadAndRecordRegistrationFile()` (verifies tenant ownership before upload, validates decoded byte size `<= 25 MB` & PNG/JPEG/PDF magic bytes, computes SHA-256, writes tenant-scoped path, rolls back Storage object if DB insert fails so zero orphans remain), `downloadOwnedRegistrationFileById()`, `findOwnedRegistrationFileByRef()`, `createSignedUrlForOwnedRegistrationFile()`, and `deleteRegistrationFilesForRegistrations()` (cleans Storage + DB metadata before parent `Registration` deletion to satisfy `ON DELETE RESTRICT`).
- **Updated Existing Callers:**
  - `app/lib/gdpr-compliance.server.ts` — `customers/redact` and `shop/redact` now also erase `RegistrationFile` (Storage objects + DB rows prior to `Registration` delete) and `ApprovalAuditLog` idempotently.
  - `app/models/approval.server.ts` — `deleteCustomer()` cleans owned `RegistrationFile` objects/rows before `prisma.registration.deleteMany`.
  - `app/routes/app.download-file.ts` — supports `?fileId=<id>` and checks `RegistrationFile` ownership before falling back to legacy `Registration.customData`.
  - `app/lib/shopify-company.server.ts` — dual-writes structured B2B company IDs and `approvalState = "completed"` alongside legacy `customData`.
- **`scripts/staging/backfill-v2-metadata.cjs`**: Controlled, idempotent, **dry-run-by-default** legacy backfill utility enforcing `dev-safety-guard.cjs`, reporting aggregate counts only, preserving `customData`, and refusing production destinations.

### 2.2 Reviewed Private Supabase Storage Bucket & Policy Template (For Future Non-Prod Integration Testing)
```sql
-- Target: Isolated NON-PRODUCTION Supabase project ONLY (never execute against prod without explicit approval)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'b2b-uploads-private',
  'b2b-uploads-private',
  false,
  26214400,
  ARRAY['image/png', 'image/jpeg', 'application/pdf']
)
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = 26214400;

-- Deny-by-default: zero permissive policies for anon or authenticated roles on storage.objects for this bucket.
-- All uploads, signed URLs, and server-side downloads run exclusively through authenticated server routes
-- using SUPABASE_SERVICE_ROLE_KEY after verifying RegistrationFile(shop, registrationId) ownership.
```
- **Production Reconciliation Preserved Untouched:** Missing historical references (`2`) and unreferenced Storage objects (`3`) in production `b2b-uploads` were NOT modified or deleted.

---

## 3. RLS, Grants & Database Access Security (Local PG vs Real Supabase)

- **Migration SQL Enforcement (Day 1 on New Tables):**
  - `ALTER TABLE "ApprovalAuditLog" ENABLE ROW LEVEL SECURITY;`
  - `ALTER TABLE "RegistrationFile" ENABLE ROW LEVEL SECURITY;`
  - `REVOKE ALL ON TABLE "ApprovalAuditLog", "RegistrationFile" FROM PUBLIC;` (and conditionally from `anon` & `authenticated` when present in `pg_roles`).
  - Zero permissive policies for `anon`/`authenticated` -> denies 100% of direct unauthorized Data API access while preserving trusted Prisma server-side owner access.
- **Local PostgreSQL `17.9` Role/RLS Tests (EXECUTED & PASSED):**
  - Verified `pg_tables.rowsecurity = true` on `ApprovalAuditLog` and `RegistrationFile`.
  - Created an isolated non-superuser role `approvefy_phase03c_unpriv` (`NOLOGIN NOSUPERUSER NOBYPASSRLS`) in `approvefy_v2_staging` and verified:
    1. Direct `SELECT` without `GRANT` fails with PostgreSQL `insufficient_privilege` (`42501`).
    2. Even with a temporary `GRANT SELECT` inside a rolled-back test block, deny-by-default RLS returns **`0` rows** (`rls_zero_audit = 0`, `rls_zero_files = 0`).
    3. Trusted Prisma server queries continue working unaffected.
- **Real Supabase RLS / PostgREST / Storage Integration Tests:** **NOT RUN** (no isolated non-production Supabase project provisioned; production Supabase untouched). We explicitly distinguish local PostgreSQL role/RLS verification from live Supabase PostgREST/Storage RLS integration testing.

---

## 4. Encryption & Credential Compatibility Review

- **AES-256-GCM Preserved:** `app/lib/crypto.server.ts` continues writing versioned `enc:v2:<iv>:<tag>:<ct>` with random 12-byte nonces, domain-separated scrypt keys (`smtp` vs `registration-pwd`), tamper rejection, and fail-closed behavior when keys are absent.
- **Zero-Downtime Key Transition Plan (No Bulk Re-Encryption):**
  1. Keep `SHOPIFY_API_SECRET` configured in production.
  2. Add dedicated server-side `APPROVEFY_ENCRYPTION_KEY` (>= 32 random chars) in Vercel production env.
  3. All new SMTP/secret writes immediately encrypt under `APPROVEFY_ENCRYPTION_KEY` (`enc:v2:...`).
  4. Existing legacy `enc:<iv>:<ct>` rows continue decrypting seamlessly via `decryptSecretCompat()` using `SHOPIFY_API_SECRET` — verified by automated test in Phase 03C.
  5. Optional gradual re-encryption happens naturally whenever a merchant saves SMTP settings; zero bulk production migration required.
- **Customer Passwords:** Phase 03C introduces zero new reversible password storage (`Registration.passwordHash` untouched for legacy Classic Customer Account compatibility only).

---

## 5. Automated Test & Verification Evidence (Separated by Category)

| Category | Scope / Command | Result |
|---|---|---|
| **Existing Automated Tests (`96` tests)** | `npm test` (onboarding, checkout guard, backup guards, dev safety guards, redirect parity, Liquid serialize, storefront assets, Phase 03B security suite) | **PASS (`96/96`, `0` fail, `0` skip)** |
| **Phase 03C Application & Unit Tests (`6` tests)** | `tests/security/phase03c-additive-db-and-persistence.test.mjs` §1 (zero destructive SQL, dual-read & numeric/GID normalization, Strict B2B default `false`, audit metadata secret/PII scrubbing, legacy CBC + dedicated key transition, production destination rejection) | **PASS (`6/6`)** |
| **Phase 03C Mocked Integration Tests (`1` test)** | `tests/security/phase03c-additive-db-and-persistence.test.mjs` §2 (Storage object rollback when `RegistrationFile` DB insert fails — zero orphans) | **PASS (`1/1`)** |
| **Phase 03C Real Local PG `17.9` DB Integration Tests (`2` multi-assertion suites)** | `tests/security/phase03c-additive-db-and-persistence.test.mjs` §3: (a) Fresh DB bootstrap `27/27` + repeat idempotency + existing DB upgrade `26->27` preserving legacy `Registration`/`AppSettings`/`customData` + dry-run & idempotent backfill; (b) Live staging two-tenant dual-write, concurrency leases, append-only idempotent `ApprovalAuditLog`, DB-level composite FK (`P2003`) & `ON DELETE RESTRICT`, private Storage + `RegistrationFile`, GDPR `customers/redact` & `shop/redact` on new tables, and isolated non-superuser local PG RLS test | **PASS (`2/2`)** |
| **Total Test Suite** | `npm test` | **PASS (`105/105`, `0` fail, `0` skip)** |
| **Prisma Schema Validation** | `node scripts/staging/run-staging-prisma.cjs validate` | **PASS** |
| **Prisma Client Generation** | `node scripts/run-isolated.cjs node scripts/prisma-generate-safe.cjs --force` | **PASS** |
| **Migration Status** | `node scripts/staging/run-staging-prisma.cjs migrate status` | **PASS (`27/27` applied, up to date)** |
| **Schema Parity** | `node scripts/staging/run-staging-prisma.cjs migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma --exit-code` | **PASS (`EXACT_MATCH` / `0` drift)** |
| **TypeScript Check** | `npm run typecheck` | **PASS (`0` errors)** |
| **ESLint Check** | `npm run lint` | **PASS (`0` errors, `0` warnings)** |
| **Isolated Production Build** | `node scripts/run-isolated.cjs npm run build` | **PASS** (client `5.93s`, SSR server `2.28s`) |

---

## 6. Production Security Follow-Up & Dependency Advisory Reachability Analysis

### 6.1 Urgent Production Containment Release (Prioritize Ahead of Phase 07)
Do **not** postpone confirmed production security exposures until Phase 07. Recommended separate urgent containment release (requires explicit owner approval before execution):
1. **Immediate Zero-Downtime Step 1:** Drop the 3 public write/update/delete RLS policies (`INSERT`, `UPDATE`, `DELETE`) on production `storage.objects` for `b2b-uploads` (zero impact on existing reads).
2. **Pre-Deploy Env Step:** Set `APPROVEFY_ENCRYPTION_KEY` (>= 32 random chars) and verify `SUPABASE_SERVICE_ROLE_KEY` in Vercel production environment variables.
3. **Code + `vercel.json` Deploy:** Deploy Phase 03B/03C authenticated download routes + owner-approved `vercel.json` patch removing the static `/api/config` `public, s-maxage=300` header override.
4. **Immediate Post-Deploy Step 2:** Drop the public `SELECT` policy and execute `UPDATE storage.buckets SET public = false WHERE id = 'b2b-uploads';`, then validate unauthenticated direct URL rejection and authenticated merchant downloads.
5. **Provision Non-Prod Supabase Project (Recommended):** Run real Supabase PostgREST + Storage RLS integration tests prior to final V2 rollout.

### 6.2 Read-Only Production Dependency Audit Analysis (`npm audit --omit=dev`)
Fresh read-only run reported **`44` vulnerabilities** (`1` critical, `33` high, `9` moderate, `1` low; `0` newly introduced in Phase 03C; no forced upgrades executed):

| Priority / Chain | Severity | Runtime Reachability in Vercel Production | Available Fix & Compatibility Risk |
|---|---|---|---|
| `proxy-addr` (via `@react-router/express` -> `express`) | **Critical** | **Low on Vercel Serverless** (Vercel routes requests via `@vercel/react-router`, not local `react-router-serve`/Express); **Reachable if self-hosted via Docker/Node `npm start`**. | Non-breaking `npm audit fix` (minor/patch update). Safe candidate for maintenance PR. |
| `react-router` / `@react-router/node` / `@react-router/dev` | **High** | **Directly reachable at runtime** (SSR routing, redirects, error deserialization, CSRF checks). | Non-breaking `npm audit fix` within React Router 7.x (`>=7.18.5`). High priority for controlled maintenance PR with full E2E verification. |
| `nodemailer` (`^8.0.1`) | **High** | **Directly reachable at runtime** for merchants using custom SMTP (`2` production merchants). | SemVer major (`10.6.3`) — requires SMTP regression testing (including TLS/header/envelope behavior). |
| `sharp` (`^0.34.5`) | **High** | **Reachable only if image processing is invoked on untrusted uploads** (currently uploads validate magic bytes without transforming untrusted images via sharp on storefront). | SemVer major (`0.35.6`) — verify native binary compatibility on Vercel (`rhel-openssl-3.0.x`). |
| `api-translator` -> `puppeteer` / `puppeteer-core` / `tar-fs` / `extract-zip` / `ws` | **High** | **Conditional / translation workflow only** (`api-translator` pulls headless browser packages into prod dependencies). | **No upstream fix** (`fix: false`). Recommend replacing `api-translator` with a lightweight HTTP translation API in a dedicated maintenance PR. |
| `prisma` (`^6.19.2`) -> `@prisma/config` (`deepmerge-ts`, `effect`) | **High** | **Build/CLI time only** (not in SSR request runtime; `@prisma/client` executes queries). | SemVer major (`prisma@7.10.1` — breaking change affecting `@shopify/shopify-app-session-storage-prisma`). Defer until Shopify session storage adapter officially supports Prisma 7. |
| `vite`, `rollup`, `postcss`, `browserslist`, `source-map-js`, `brace-expansion`, `picomatch`, `js-yaml`, `lodash`, `nanoid`, `defu` | **High** | **Build-time / dev-server tooling only** (not exposed to production storefront HTTP requests). | Mostly non-breaking `npm audit fix`; apply in controlled maintenance PR and re-run build + E2E. |

---

## 7. Expand-and-Contract Rollout & Non-Destructive Rollback Strategy

### 7.1 Safe Production Rollout (Expand-and-Contract — Future Authorized Phase)
1. **Expand (Zero Downtime):** Apply `20261204153000_phase03c_additive_b2b_audit_and_files` via `prisma migrate deploy` against production (after fresh verified PG backup). Because every column is nullable or `DEFAULT 0` and both new tables are additive, existing production code (`main`) continues operating with zero downtime.
2. **Deploy Dual-Read / Dual-Write Code:** Deploy Phase 03B + 03C code. Legacy records work immediately via dual-read; new writes dual-write both V2 columns and legacy `customData` keys; Strict B2B Mode stays OFF (`false`) by default.
3. **Optional Controlled Backfill:** Only if needed later, run `backfill-v2-metadata.cjs` in dry-run first, then apply idempotently without modifying `customData`.
4. **Contract (Not in Phase 03C/04):** Never drop legacy `customData` keys until full V2 stability is proven across all merchants.

### 7.2 Non-Destructive Rollback Procedure
- **Application rollback:** Revert Vercel deployment to the prior release. Because Phase 03C kept all `16` `Registration` columns, all `13` `AppSettings` columns, all legacy `customData` keys, and all existing indexes intact, **older application code continues running cleanly against the upgraded database without dropping any new column or table!**
- **Never run destructive rollback DDL** (`DROP TABLE "ApprovalAuditLog"`, `DROP TABLE "RegistrationFile"`, `DROP COLUMN ...`) on a database containing production audit or file records.

---

## 8. Exact Phase 04 Requirements (Awaiting Explicit Owner Authorization)

Phase 04 must NOT start until explicitly authorized. Scope for Phase 04:
1. Build the deterministic, idempotent, lease-protected **B2B Company Approval State Machine** using Phase 03C's `approvalState`, `approvalError`, `approvalVerifiedAt`, `approvalOperationId`, `approvalVersion`, `approvalLeaseExpiresAt`, and `ApprovalAuditLog`.
2. Wire safe retry UI and structured diagnostics in Admin customer detail/list views (preserving Classic Customer Account & legacy wholesale behavior).
3. Implement opt-in **Strict B2B Mode** controls backed by `AppSettings.b2bAccessSettings` (defaulting `false` for all existing and new merchants until explicitly enabled).
4. Add end-to-end staging tests covering partial Shopify API failures, ordering role failures, idempotent retries, and audit trail verification.
