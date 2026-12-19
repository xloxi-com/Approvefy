# Approvefy V2 — Phase 03A Report
## Database Migration History, Schema Drift, Security Readiness & Staging / Additive V2 Architecture

> **Date:** 2026-12-04
> **Status:** **PHASE 03A COMPLETE** (Read-Only Audit, Verification & Planning Only)
> **Active Branch:** `feature/approvefy-v2` (branched from `main` at `3b06b8042f8036f78a3751681fd55b03c0c2e764`)
> **Production Writes / Schema Changes / Migrations / Deploys Performed:** **NONE (`0`)**
> **PITR / Supabase Dashboard Plan & Retention:** **UNVERIFIED** (requires owner check in Supabase Dashboard)

---

## 1. Checkpoint & Safety Verification (Verified Facts)

- **Git Branch & Baseline:** `feature/approvefy-v2`; `main` unchanged at `3b06b8042f8036f78a3751681fd55b03c0c2e764`.
- **Protected Production Files Diff:** `0` (`prisma/schema.prisma`, `prisma/migrations/*`, `shopify.app.toml`, `shopify.app.approvefy.toml`, `shopify.app.customer-b2b.toml`, `vercel.json`, `Dockerfile` all untouched).
- **Tracked Credentials / Backups in Git:** `0` (`.env` is untracked/ignored; only placeholder `.env.example` is tracked; `0` `.afyenc` or `_approvefy-v2-backups` paths tracked).
- **Original Encrypted Stage B Backups Intact:**
  - PostgreSQL (`prod-db\pg-backup-2026-12-03T23-23-29Z`): `SHA256SUMS.txt` **`3/3` PASS**.
  - Storage (`prod-storage\storage-all-buckets-2026-12-04T08-50-44Z\b2b-uploads`): `SHA256SUMS.txt` **`5/5` PASS**.
- **Stage C Restoration Rehearsal:** Verified complete (`8/8` tables, exact row parity, `26/26` migration checksums, `3/3` Storage objects / `78,172` bytes restored, disposable DB dropped, temporary plaintext cleaned).

---

## 2. Production Database Read-Only Audit (Verified Facts)

Executed strictly inside `BEGIN TRANSACTION READ ONLY; SET LOCAL statement_timeout = '10s';` against verified project ref `yxdu***kx` (`DIRECT_URL` matches `SUPABASE_URL`; zero credentials printed):

- **PostgreSQL Server Version:** `17.6` (`14,871,699 bytes` ≈ `14.18 MB` total DB size).
- **Public Tables & Exact Row Counts (8 tables total):**

| Table | Exact Rows | Columns | Primary Key | RLS Enabled | `anon` / `authenticated` Privileges |
|---|---:|---:|---|---|---|
| `AppSettings` | `22` | `13` | `AppSettings_pkey` (`id`) | `false` | `false` (`SELECT/INSERT/UPDATE/DELETE`) |
| `B2BSettings` | `0` | `7` | `B2BSettings_pkey` (`id`) | `false` | `false` |
| `EmailTemplate` | `16` | `9` | `EmailTemplate_pkey` (`id`) | `false` | `false` |
| `FormConfig` | `25` | `14` | `FormConfig_pkey` (`id`) | `false` | `false` |
| `Registration` | `481` | `16` | `Registration_pkey` (`id`) | `false` | `false` |
| `Session` | `22` | `18` | `Session_pkey` (`id`) | `false` | `false` |
| `SmtpSettings` | `2` | `11` | `SmtpSettings_pkey` (`id`) | `false` | `false` |
| `_prisma_migrations` | `26` | `8` | `_prisma_migrations_pkey` (`id`) | `false` | `false` |

- **Constraints, Indexes, Triggers, Functions & Extensions:**
  - **Constraints:** `8` primary-key constraints (`p:8`); `0` foreign-key constraints; `0` check constraints; uniqueness enforced via `5` unique indexes (`AppSettings_shop_key`, `B2BSettings_shop_key`, `EmailTemplate_shop_slug_key`, `SmtpSettings_shop_key`, plus PK indexes).
  - **Indexes:** `32` total in `public` (exact match to `prisma/schema.prisma`).
  - **Triggers & Functions in `public`:** `0` triggers, `0` functions (notably, `public.set_updated_at()` and `set_updatedAt_*` triggers from `supabase/schema.sql` do **not** exist in production).
  - **Extensions:** `pg_stat_statements` (`1.11`, `extensions`), `pgcrypto` (`1.3`, `extensions`), `plpgsql` (`1.0`, `pg_catalog`), `supabase_vault` (`0.3.1`, `vault`), `uuid-ossp` (`1.1`, `extensions`).
- **Supabase Data API Exposure (`public` schema vs `storage.objects`):**
  - **`public` schema:** `has_schema_privilege(role, 'public', 'USAGE')` is **`false`** for `anon`, `authenticated`, and `service_role`, and table privileges are **`false`** across all `8` tables. PostgREST cannot read/write `public.*` with the `anon` key today; however, RLS is disabled (`false`) on all `8` tables, so enabling RLS + explicit deny-all policies for `anon`/`authenticated` remains recommended defense-in-depth in V2.
  - **`storage.objects` (CRITICAL EXPOSURE):** Live `pg_policies` confirms **4 wide-open `public` RLS policies** on `storage.objects`:
    - `Public Access` (`roles: [public]`, `cmd: SELECT`)
    - `Allow Uploads` (`roles: [public]`, `cmd: INSERT`)
    - `Allow Updates` (`roles: [public]`, `cmd: UPDATE`)
    - `Allow Deletes` (`roles: [public]`, `cmd: DELETE`)
- **`B2BSettings` Table State:** Present in production with `0` rows, `7` columns (`id`, `shop`, `approvalTag`, `orderMinimum`, `orderMaximum`, `createdAt`, `updatedAt`), `B2BSettings_pkey`, and `B2BSettings_shop_key`. Must be preserved untouched (zero destructive drops).
- **Duplicate Registrations by `(shop, lower(trim(email)))` (Aggregate Only):**
  - `duplicate_groups`: **`0`**
  - `total_rows_in_duplicate_groups`: **`0`**
  - `extra_duplicate_rows`: **`0`**
  - `max_group_size`: **`0`**

---

## 3. Migration History Reconciliation & Schema Drift Matrix (Verified Facts)

### 3.1 Resolution of the "27 vs 26" Migration Count Discrepancy
- `prisma/migrations/` contains **`27` filesystem entries total**:
  - **`26` migration directories** (each containing `migration.sql`)
  - **`1` top-level `migration_lock.toml` file**
- The earlier Phase 01 count of `27` counted all entries in `prisma/migrations/` including `migration_lock.toml`.
- **Reconciliation against production `_prisma_migrations`:**
  - Local migration directories: **`26`**
  - Applied production migrations: **`26`**
  - Exact SHA-256 checksum matches: **`26 / 26`**
  - Pending migrations: **`0`**
  - Failed migrations (`finished_at IS NULL`): **`0`**
  - Rolled-back migrations (`rolled_back_at IS NOT NULL`): **`0`**
  - Checksum mismatches: **`0`**

### 3.2 Historical Migration Anomalies (Do NOT Edit Applied Migrations!)
1. **Duplicate Timestamp Prefix (`20260302100000`):**
   - `20260302100000_add_email_settings` (no-op placeholder)
   - `20260302100000_form_config_multiple_forms`
   - Prisma sorts lexicographically by full directory name, so both apply deterministically and match production checksums. **Never rename or edit either folder.**
2. **Historical Empty / No-Op Migrations (`3`):**
   - `20260302100000_add_email_settings` (`96` bytes comment-only placeholder)
   - `20260308000000_add_email_preset_ids` (`96` bytes comment-only placeholder)
   - `20260412140000_app_settings_login_to_see_price` (`124` bytes comment-only placeholder)
   - All three are recorded in production `_prisma_migrations` with matching checksums and must remain untouched to avoid checksum drift.
3. **`B2BSettings` Historical Drop / Recreation Lifecycle (`5` migrations):**
   - `20260219221240_init`: created `B2BSettings`
   - `20260223120000_remove_b2b_settings`: dropped `B2BSettings`
   - `20260223150000_restore_b2b_settings`: recreated `B2BSettings`
   - `20260223160000_remove_b2b_settings_final`: dropped `B2BSettings` again
   - `20260629210419_perf_indexes`: recreated `B2BSettings` (final active state in production and `prisma/schema.prisma`)

### 3.3 Schema Drift Matrix (Risk-Classified)

| Comparison | Drift Detected | Specific Differences | Risk Level | Action |
|---|---|---|---|---|
| **Production DB vs `prisma/schema.prisma`** | **NONE (`0`)** | All `7` Prisma models (`8` tables incl. `_prisma_migrations`), columns, types (`TIMESTAMP(3)` / `JSONB` / `TEXT` / `BOOL` / `INT4` / `INT8`), defaults, nullability, `8` PKs, and `32` indexes match `100%`. | **LOW (Clean)** | Maintain strictly forward-only Prisma migrations. |
| **Production DB vs `prisma/schema.sql`** | **YES (Stale Reference File)** | Missing `AppSettings.merchantPlan`, `FormConfig.showProgressBar`, `FormConfig.storefrontHeading`, `FormConfig.storefrontDescription`, `FormConfig.storefrontSubmitButtonText`, `FormConfig.customerTags`, and `15+` performance/lookup indexes (`Session`, `FormConfig`, `Registration`). | **MEDIUM** | Treat as deprecated/stale; regenerate or mark deprecated in Phase 03B+ after staging verification — never execute manually against prod. |
| **Production DB vs `supabase/schema.sql`** | **YES (High-Risk Stale File)** | Uses `TIMESTAMPTZ` instead of Prisma `TIMESTAMP(3)`, defines `public.set_updated_at()` + `6` triggers that do not exist in prod, includes extra index `Registration_shop_phone_idx` not in prod, and misses `AppSettings.shopCountryCode`, `AppSettings.merchantPlan`, `FormConfig` storefront columns, and `Session`/`Registration` perf indexes. | **HIGH (if run manually)** | Do **not** run in Supabase SQL Editor; archive or replace with Prisma-sourced DDL documentation in Phase 03B+. |

### 3.4 Non-Destructive Migration Strategy
- **Never** edit, rename, squash, or delete any of the `26` applied migration directories in `prisma/migrations/`.
- All V2 schema changes must be strictly **additive, forward-only Prisma migrations** (`prisma migrate dev` against dedicated staging/shadow DB only; `prisma migrate deploy` in staging/production only after verification and backups).
- Use strictly increasing UTC timestamps (`YYYYMMDDHHMMSS_*`) verified against the latest applied migration (`20260705100000_*`). *(Note: existing migration timestamps extend to `20260705100000`; new V2 migrations created in Dec 2026 naturally sort strictly after `20260705100000`.)*

---

## 4. Verified Security Status Matrix (Phase 01 Critical Findings Re-Verified)

All 9 priority areas were re-verified directly against current `feature/approvefy-v2` source code and live read-only production PostgreSQL catalogs. **Phase 02 backup/restoration hardening did NOT fix application-layer security vulnerabilities.**

| # | Vulnerability Area | Current Verified Status | Verified Evidence (Code / Live DB) | Severity | Must Fix Before V2 / Prod? |
|---|---|---|---|---|---|
| 1 | **Cross-tenant registration access** | **UNRESOLVED** | `approveCustomer()` (`app/models/approval.server.ts:1681–1699`) queries `findUnique({ where: { id } })` without verifying `reg.shop === shopDomain`. `deleteCustomer()` (`app/models/approval.server.ts:2905–2975`) takes **no `shop` parameter at all** and deletes matching rows + Storage files across tenants. `app/routes/app.customer-file.$id.tsx:22–25` has no `shop` filter. (`getRegistrationDetails` & `updateRegistrationDetails` do scope by `shop`.) | **CRITICAL** | **YES — BLOCKER** |
| 2 | **Unauthenticated customer file downloads** | **UNRESOLVED** | `app/routes/app.customer-file.$id.tsx:4–76` has **zero `authenticate.admin(request)` call** — publicly serves registration file payloads by `id` + `field`. | **CRITICAL** | **YES — BLOCKER** |
| 3 | **Cross-tenant file downloads** | **UNRESOLVED** | `app/routes/app.download-file.ts:11–58` checks `authenticate.admin(request)` and `parsedUrl.hostname === supabaseHost`, but **never verifies the URL belongs to `session.shop`** (any merchant can download any other merchant's Storage file). `app.customer-file.$id.tsx` also lacks tenant checks. | **CRITICAL** | **YES — BLOCKER** |
| 4 | **Spoofed storefront customer identity** | **UNRESOLVED** | `app/routes/api.config.tsx:146–153, 184–223` trusts client-supplied `customerShopifyId` and `customerEmail` query parameters instead of Shopify App Proxy's HMAC-signed `logged_in_customer_id`, allowing arbitrary enumeration of `loggedInCustomerHasPendingRegistration` and `storefrontCustomerTags`. *(Verified against official Shopify docs: `Authenticate every request` & `Authenticate app proxies`.)* | **CRITICAL** | **YES — BLOCKER** |
| 5 | **Public caching of customer-specific information** | **PARTIALLY MITIGATED** | `app/routes/api.config.tsx:40–56, 188, 771–786` applies `Cache-Control: private, no-cache, no-store, must-revalidate` when `doPendingRegistrationLookup` is true. Remaining gap: `Access-Control-Allow-Origin: *` is still sent on customer-specific responses, and `buildConfigEtag()` omits `shop`, `locale`, `formId`, and `formType` while non-customer responses emit `Cache-Control: public, max-age=0, must-revalidate, stale-while-revalidate=30`. | **MEDIUM–HIGH** | **YES (Phase 03B/Hotfix)** |
| 6 | **Hardcoded encryption fallback keys** | **UNRESOLVED** | `app/lib/smtp.server.ts:19` and `app/routes/api.register.tsx:151` both use `process.env.SHOPIFY_API_SECRET || "fallback-secret-key"` with unauthenticated `aes-256-cbc` and static salts (`b2b-smtp-salt`, `b2b-pwd-salt`). | **CRITICAL** | **YES — BLOCKER** |
| 7 | **Unsafe company approval & deletion** | **UNRESOLVED** | `deleteCustomer()` (`app/models/approval.server.ts:2956–2966`) resolves all companies attached to a customer and blindly executes `companyDelete` on every one (even pre-existing merchant companies or multi-contact companies), without tenant validation. `approveCompanyRegistration()` (`app/lib/shopify-company.server.ts:913–1064`) performs multi-step mutations while swallowing partial failures in `catch` blocks with no dedicated `approvalState`/`approvalError` state machine. | **HIGH–CRITICAL** | **YES — BLOCKER** |
| 8 | **GDPR compliance webhook handling** | **UNRESOLVED** | `app/routes/webhooks.compliance.tsx:61–70` requires an active `Session` row (returning `401` on `shop/redact` 48h post-uninstall!) and performs **zero** data export/redaction. `app/routes/api.webhooks.tsx:39–48` has an empty `switch (topic)` doing nothing for `customers/data_request`, `customers/redact`, and `shop/redact`. *(Verified against official Shopify `Privacy law compliance` docs.)* | **CRITICAL** | **YES — BLOCKER** |
| 9 | **Public Storage exposure & upload validation** | **UNRESOLVED** | Live DB confirms `b2b-uploads` is `public: true` (`file_size_limit: null`) with 4 `public` RLS policies (`SELECT/INSERT/UPDATE/DELETE` open to anyone). `app/lib/supabase.server.ts:39` stores flat non-tenant paths (`registrations/<ts>-<name>`) as public URLs. `app/routes/api.register.tsx:355–414` trusts client-supplied `file.type` and `file.size` without magic-byte or decoded `Buffer.byteLength` validation. | **CRITICAL** | **YES — BLOCKER** |

**Summary:** `0` of `9` critical Phase 01 security issues are fully resolved (`1` partially mitigated, `8` fully unresolved). **Security hotfixes MUST be executed and verified in staging before any V2 feature rollout or production deployment.**

---

## 5. Storage Reconciliation Review & Private Storage Migration Strategy

### 5.1 Live Read-Only Storage Verification (Confirmed Unchanged Since Stage C)
- **Bucket:** `b2b-uploads` (`public: true`, `file_size_limit: null`)
- **Live Object Count & Total Size:** `3` objects, `78,172 bytes` (exact match with Stage B/C backup)
- **Redacted Forensic Inspection of the 3 Backed-Up Objects (Zero PII):**
  1. `registrations/` object #1: `0 bytes`, `application/octet-stream`, `2026-03-04T18:59:32Z` (empty folder placeholder object).
  2. `registrations/` object #2: `39,086 bytes`, `image/png`, `2026-11-12T08:04:18Z`.
  3. `registrations/` object #3: `39,086 bytes`, `image/png`, `2026-11-13T12:43:51Z`.
- **Stage C DB-to-Storage Reconciliation Findings (Unchanged, Zero Data Modified):**
  - Matched Storage URL references: `0`
  - Missing referenced objects in `Registration.customData`: `2`
  - Unreferenced recovered objects in `b2b-uploads`: `3`
  - Legacy base64 records: `0`
  - Malformed Storage URLs: `0`
- **Likely Root Causes (Evidence-Based):**
  1. **Upload-before-DB-write ordering:** `app/routes/api.register.tsx:404–440` uploads files to Supabase Storage *before* `saveRegistration()` commits the DB row; if validation, duplicate check, or quota fails afterward (or a test registration is later deleted directly in DB), uploaded objects remain orphaned (`objects #2 & #3` have identical `39,086`-byte PNG sizes on consecutive days, characteristic of repeated test uploads).
  2. **Dashboard placeholder:** `0`-byte `application/octet-stream` object from `2026-03-04` matches Supabase Dashboard's `.emptyFolderPlaceholder`.
  3. **Wide-open `Allow Deletes` (`public`) RLS policy & manual cleanup:** Because `b2b-uploads` permits anonymous `DELETE` and manual Dashboard deletions, the `2` missing referenced Storage URLs likely refer to previously deleted test uploads (not backup/restore loss — `b2b-uploads` had zero changes between `2026-11-13` and `2026-12-04`).

### 5.2 Backward-Compatible Private Storage Migration Strategy (Proposal Only)
1. **New Private Bucket (Staging First, Then Production):**
   - Create a dedicated private bucket (`b2b-uploads-private`, `public: false`, explicit `file_size_limit: 26214400` [25 MB], restricted `allowed_mime_types: ['image/jpeg', 'image/png', 'application/pdf']`).
   - Apply **deny-all `public`/`anon`/`authenticated` RLS policies** on `storage.objects` for the new bucket; access strictly server-side using `SUPABASE_SECRET_KEY` / `service_role`.
2. **Tenant-Scoped Object Paths & Metadata Table:**
   - Store all new uploads at `{sanitizedShopHash}/{registrationId}/{uuid}.{ext}` (never user-controlled filenames in the Storage key) and record ownership in proposed `RegistrationFile` table (`shop`, `registrationId`, `bucket`, `objectPath`, `sha256`, `byteSize`, `mimeType`).
   - Upload *after* DB validation passes (or clean up uploaded object in a compensating `catch` block if DB insert fails).
3. **Strict Upload Validation (Server-Side):**
   - Decode base64 (or stream multipart) first, then validate **decoded `buffer.byteLength <= MAX_FILE_SIZE`** (never trust client `file.size`).
   - Validate **file magic bytes** (`%PDF-` for PDF, `\x89PNG\r\n\x1a\n` for PNG, `\xFF\xD8\xFF` for JPEG) rather than client-supplied `file.type`.
4. **Authenticated Server-Side File Access & Legacy Compatibility:**
   - Replace/lock `app.download-file.ts` and `app.customer-file.$id.tsx` behind `authenticate.admin(request)` + **strict `shop === session.shop` ownership lookup** via `RegistrationFile` (or verified `Registration.customData` for legacy rows).
   - For legacy public URLs in `b2b-uploads`, keep read compatibility **only through the tenant-verified server-side proxy** (fetching via server credentials after verifying the URL belongs to a `Registration` owned by `session.shop`), or issue short-lived signed URLs (`createSignedUrl(path, 60)` — 60s TTL, `Cache-Control: private, no-store`).
5. **Migration & Rollback Procedure:**
   - **Phase 1 (Dual-Read):** Write all new uploads to `b2b-uploads-private` + `RegistrationFile`; read both `RegistrationFile` and legacy `Registration.customData` URLs through tenant-verified proxy.
   - **Phase 2 (Controlled Backfill & Lockdown):** After verified backup, copy any active referenced legacy objects into `b2b-uploads-private`, remove the 4 wide-open `public` RLS policies on `b2b-uploads`, and set `b2b-uploads` to `public: false`.
   - **Rollback:** Because legacy `Registration.customData` URLs are preserved unmodified and `b2b-uploads` objects are never deleted during Phase 1, reverting the feature flag immediately restores legacy read paths without data loss.

---

## 6. Dedicated Staging Environment Plan (Proposal Only)

### 6.1 Verified Local Tooling Inventory
- **Installed:** Node `v22.15.0`, npm `11.5.2`, **PostgreSQL `17.9`** (`C:\Program Files\PostgreSQL\17\bin` — matches production PostgreSQL `17.6` major version `17`), **Shopify CLI** (`shopify.ps1`).
- **Not Installed:** `docker`, `supabase` CLI.

### 6.2 Recommended Safest Staging Architecture (Zero Production Blast Radius)
1. **Isolated Local Staging PostgreSQL `17.9` Database (Immediate, Zero Cloud Cost):**
   - Run a dedicated local PostgreSQL `17.9` staging database (`approvefy_v2_staging`) + shadow database (`approvefy_v2_shadow`) on `127.0.0.1` with dedicated non-superuser role, using existing fail-closed `scripts/dev-safety-guard.cjs` (`APPROVEFY_DEV_ENV=local`).
   - Apply all `26` existing migrations via `prisma migrate deploy` to verify clean bootstrap from scratch, then seed **synthetic / sanitized test records only** (zero production `Session` tokens, zero production `SmtpSettings`, zero customer PII).
2. **Isolated Staging Private Storage:**
   - **Option A (Recommended for Staging/UAT without Docker):** Dedicated **free-tier non-production Supabase staging project** (`approvefy-v2-staging`) containing only a private Storage bucket (`b2b-uploads-staging`, `public: false`, zero public RLS policies) and separate staging `SUPABASE_URL` / `SUPABASE_SECRET_KEY`.
   - **Option B (Fully Offline Local Dev):** Local filesystem-backed private Storage adapter behind an interface in `app/lib/supabase.server.ts` when `APPROVEFY_DEV_ENV=local` and `APPROVEFY_LOCAL_STORAGE_DIR` is set (or install Docker Desktop + Supabase CLI for local Supabase emulation).
3. **Separate Shopify Development Store & App Configuration:**
   - Dedicated Shopify Partner Development Store (Plus sandbox / B2B-enabled dev store for testing Shopify B2B Company APIs) and dedicated untracked `shopify.app.dev.toml` copied from `shopify.app.dev.example.toml` with a **separate non-production `client_id`**.
4. **Disabled External Side Effects & Fail-Closed Guardrails:**
   - Outbound SMTP/Resend email delivery routed to a local sink / no-op transport (`APPROVEFY_DISABLE_OUTBOUND_EMAIL=1`) in local & staging unless explicitly testing a whitelisted dev inbox.
   - Mandatory fail-closed env validation (`scripts/dev-safety-guard.cjs`): refuses to start if `DATABASE_URL`/`DIRECT_URL`/`SUPABASE_URL` matches production ref `yxdu***kx` or if `shopify.app.toml` production `client_id` is detected.
   - Zero production `Session`, `SmtpSettings`, or customer PII rows ever loaded into runnable staging.

---

## 7. Proposed Additive V2 Database Architecture (PROPOSAL ONLY — No Edits Made)

> **Strict Rule:** Do **not** edit `prisma/schema.prisma` or create migrations during Phase 03A. All changes below are proposed for **Phase 03B/03C** in staging only.

### 7.1 Additive Columns on Existing Tables (All Nullable / Safe Defaults)

1. **`Registration` (preserve all `16` existing columns, `status` values `"pending" | "approved" | "denied"`, `customerId`, and `customData` JSON):**
   - `shopifyCompanyId String?` — Shopify `gid://shopify/Company/...`
   - `shopifyCompanyLocationId String?` — Shopify `gid://shopify/CompanyLocation/...`
   - `shopifyCompanyContactId String?` — Shopify `gid://shopify/CompanyContact/...`
   - `approvalState String?` — explicit idempotent state machine (`null` for legacy rows; `"not_started" | "in_progress" | "completed" | "partial_failure" | "failed"`)
   - `approvalError String?` — last redacted/non-secret approval sync error message for safe retry UI
   - `approvalVerifiedAt DateTime?` — timestamp when Shopify customer/company/role/tag state was last verified
   - **Proposed Tenant-Safe Indexes:**
     - `@@index([shop, shopifyCompanyId], map: "Registration_shop_shopifyCompanyId_idx")`
     - `@@index([shop, approvalState], map: "Registration_shop_approvalState_idx")`
   - **Backward-Compatible Dual-Read / Dual-Write:**
     - **Dual-Read:** Read `reg.shopifyCompanyId ?? readB2bCompanyAdminSettings(reg.customData).shopifyCompanyId` (same for location & contact IDs) so all `481` existing records continue working seamlessly without mandatory backfill.
     - **Dual-Write:** New approvals write both the dedicated columns AND legacy `customData` keys during the transition period so rollbacks remain safe.

2. **`AppSettings` (preserve all `13` existing columns and merchant plans/settings):**
   - `b2bAccessSettings Json?` — structured opt-in V2 B2B access config (e.g., `{ strictB2bMode: false, requireCompanyAssociation: false, ... }`); **Strict B2B Mode MUST default to `false` (opt-in only)** when `null` or unset.
   - `customerAccountsVersion String?` — cached detected Shopify customer accounts mode (`"classic" | "new" | "unknown"`), nullable so existing `22` merchant rows require zero migration rewrite.

### 7.2 Proposed New Tables (Additive Only)

1. **`ApprovalAuditLog` (immutable tenant-scoped audit trail for approvals, denials, retries, deletions, and GDPR redactions):**
   - `id String @id @default(cuid())`
   - `shop String`
   - `registrationId String?` (nullable so logs can outlive redacted/deleted registrations or track shop-level actions)
   - `actorType String` (`"merchant_admin" | "auto_approval" | "webhook" | "system"`)
   - `actorId String?` (redacted staff/session identifier — never access tokens)
   - `action String` (`"approve_started" | "approve_completed" | "approve_failed" | "deny" | "company_sync" | "delete" | "gdpr_redact"`)
   - `previousStatus String?`
   - `newStatus String?`
   - `metadata Json?` (strictly non-PII/non-secret diagnostic metadata)
   - `createdAt DateTime @default(now())`
   - **Indexes:** `@@index([shop, createdAt(sort: Desc)])`, `@@index([shop, registrationId, createdAt(sort: Desc)])`

2. **`RegistrationFile` (tenant-scoped private file metadata replacing unverified public URLs):**
   - `id String @id @default(cuid())`
   - `shop String`
   - `registrationId String`
   - `fieldKey String`
   - `storageProvider String @default("supabase_private")`
   - `bucket String`
   - `objectPath String`
   - `originalFilename String`
   - `mimeType String`
   - `byteSize Int`
   - `sha256 String`
   - `createdAt DateTime @default(now())`
   - `deletedAt DateTime?`
   - **Indexes & Constraints:** `@@unique([bucket, objectPath])`, `@@index([shop, registrationId])`, `@@index([shop, createdAt(sort: Desc)])`

### 7.3 RLS, Grants & Data API Exposure Plan for New & Existing Tables
- Keep `REVOKE ALL ON SCHEMA public FROM anon, authenticated;` and `REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;` enforced (matching current production isolation).
- Enable `ALTER TABLE ... ENABLE ROW LEVEL SECURITY;` on all new V2 tables (`ApprovalAuditLog`, `RegistrationFile`) from creation day 1 (with no permissive `anon`/`authenticated` policies, so PostgREST denies all client access by default while Prisma's direct DB owner/service connection continues unaffected), and stage enabling RLS on existing `public.*` tables after verifying Prisma role bypass/ownership in staging.

---

## 8. Remaining Risks, Blockers & Exact Phase 03B Requirements

### Blockers Before V2 Feature Rollout / Production Deployment
1. **8 Unresolved Critical Security Vulnerabilities** (Section 4): cross-tenant `approveCustomer`/`deleteCustomer`, unauthenticated `app.customer-file.$id.tsx`, cross-tenant `app.download-file.ts`, spoofed `customerShopifyId`/`customerEmail` in `api.config.tsx`, hardcoded `"fallback-secret-key"` in `smtp.server.ts` & `api.register.tsx`, unsafe blind `companyDelete`, no-op GDPR compliance webhooks (`webhooks.compliance.tsx` + `api.webhooks.tsx`), and wide-open `public` RLS policies on `storage.objects` (`b2b-uploads`).
2. **PITR & Supabase Dashboard Plan / Retention:** Remains **`UNVERIFIED`** (requires owner check in Supabase Dashboard).
3. **Staging Provisioning:** Dedicated staging PostgreSQL `17.9` database, private staging Storage bucket, and Shopify Partner Dev Store (`shopify.app.dev.toml`) have not yet been initialized.

### Exact Next Phase (Phase 03B) Requirements (Awaiting Explicit Owner Authorization)
1. Provision the isolated local PostgreSQL `17.9` staging + shadow databases (`approvefy_v2_staging`, `approvefy_v2_shadow`), apply all `26` historical migrations via `prisma migrate deploy` cleanly, and seed synthetic-only test data.
2. Remediate all **critical security vulnerabilities** from Section 4 in `feature/approvefy-v2` with comprehensive automated unit/security regression tests (tenant isolation, signed App Proxy `logged_in_customer_id`, fail-closed encryption key requirement + authenticated AES-256-GCM migration path, safe company deletion guards, real GDPR compliance handlers, magic-byte & decoded byte-size upload checks).
3. Clean up/deprecate stale `prisma/schema.sql` and `supabase/schema.sql` documentation without touching applied `prisma/migrations/*`.
4. Do **not** apply any changes to production until Phase 03B passes full staging verification and receives explicit owner authorization.
