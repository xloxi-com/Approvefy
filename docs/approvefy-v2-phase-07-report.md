# Approvefy V2 — Phase 07 Report
## Shopify API Modernization (`2026-10`), Complete REST Removal, Crash-Safe Checkout Grant Outbox, Dependency Security Remediation & Release Readiness

> **Date:** 2026-12-04
> **Branch:** `feature/approvefy-v2` (branched from `main` at `3b06b8042f8036f78a3751681fd55b03c0c2e764`, untouched)
> **Environment:** Isolated Local Staging ONLY (PostgreSQL `17.9` at `127.0.0.1:55433`, `approvefy_v2_staging` & `approvefy_v2_shadow`, `27/27` migrations, 0 new migrations)
> **Status:** **PHASE 07 LOCAL DEVELOPMENT & LOCAL VERIFICATION COMPLETE** — Production deployment & live external integrations remain **NOT RUN / NOT AUTHORIZED**.

---

## 1. Safety Preflight & Environment Integrity Verified

- Active Git branch: `feature/approvefy-v2`; `main` unchanged at `3b06b8042f8036f78a3751681fd55b03c0c2e764`.
- Protected files untouched: `.env`, `vercel.json`, `Dockerfile`, `shopify.app.toml`, `shopify.app.customer-b2b.toml`, all `27/27` `prisma/migrations/*`.
- Staging DB identity: local PostgreSQL `17.9` at `127.0.0.1:55433` (`approvefy_v2_staging`), `27/27` migrations up to date, synthetic test tenants only.
- Original encrypted off-repo backups re-verified via SHA-256:
  - `prod-db/pg-backup-2026-12-03T23-23-29Z`: `3/3` SHA-256 OK
  - `prod-storage/storage-all-buckets-2026-12-04T08-50-44Z/b2b-uploads`: `5/5` SHA-256 OK

---

## 2. Shopify API Version Modernization (`2026-10`)

Verified latest stable Shopify API versions via official Shopify Docs & Schema Validator (`validate.mjs`):
- **Admin GraphQL API target:** `2026-10` (`ApiVersion.October26`), centralized in `app/lib/shopify-api-version.ts`.
- **Cart & Checkout Validation Function API target:** `2026-10`, updated in `extensions/checkout-validation/shopify.extension.toml` and `shopify.app.staging-dev.toml`.
- **Updated configs:**
  - `app/lib/shopify-api-version.ts` (new central source of truth)
  - `app/shopify.server.ts` (`ApiVersion.October25` -> `SHOPIFY_ADMIN_API_VERSION` = `2026-10`)
  - `.graphqlrc.ts` (`ApiVersion.October25` -> `ApiVersion.October26`)
  - `extensions/checkout-validation/shopify.extension.toml` (`api_version = "2026-10"`)
  - `shopify.app.staging-dev.toml` (`api_version = "2026-10"`)
  - `app/components/CheckoutProtectionSection.tsx` (default fallback `"2026-10"`)
- **Breaking / Deprecation Review (`2026-10`):**
  - Validated Admin GraphQL operations (`shop.customerAccountsV2`, `customers`, `customer`, `customerCreate`, `customerGenerateAccountActivationUrl`, `customerEmailMarketingConsentUpdate`, `metafieldsSet` with `compareDigest`, `validationCreate`, `validationUpdate`, `companyCreate`) and Function input query (`functions_cart_checkout_validation` `2026-10`) — **ALL VALID**.
  - Noted non-breaking deprecation warnings on `ShopPlan.displayName` (`publicDisplayName`) and `Customer.email` (`defaultEmailAddress.emailAddress`) for future maintenance cleanup.
  - Rebuilt Rust WASM binary (`checkout-validation.wasm`, `46,283` bytes) and verified `6/6` Rust tests + official `function-runner-9.2.3.exe`.
- **Protected Production TOMLs (`shopify.app.toml`, `shopify.app.customer-b2b.toml`):** Untouched. Candidate patches are documented in `docs/approvefy-v2-production-rollout-and-rollback.md`.

---

## 3. Complete Removal of Deprecated REST Admin API Calls

### Final REST Dependency Inventory

| Former REST Call | Location | Action Taken | Status |
|---|---|---|---|
| `PUT /admin/api/.../customers/{id}.json` (email marketing consent fallback) | `app/models/approval.server.ts` | Removed; replaced exclusively by GraphQL `customerEmailMarketingConsentUpdate` | **REMOVED** |
| Hardcoded `["2026-07", "2026-04", "unstable", ...]` version fallback loop | `app/models/approval.server.ts` | Removed; unified on stable `admin.graphql` (`2026-10`) | **REMOVED** |
| `GET /admin/api/.../customers/search.json` | `app/models/approval.server.ts` | Removed; replaced exclusively by GraphQL `customers(first: 20, query: ...)` | **REMOVED** |
| `PUT /admin/api/.../customers/{id}.json` (legacy company password write) | `app/models/approval.server.ts` | Removed; Classic customers activate directly on Shopify via official activation URL | **REMOVED** |
| `POST /admin/api/.../customers.json` (customer creation with password) | `app/models/approval.server.ts` | Removed; replaced exclusively by GraphQL `customerCreate` + `customerGenerateAccountActivationUrl` | **REMOVED** |
| `PUT /admin/api/.../themes/{id}/assets.json` | `app/lib/theme-rest-asset.server.ts` | Removed; fails cleanly with guidance to use Theme App Extension deep links or GraphQL `themeFilesUpsert` | **REMOVED** |

**Reachable REST Admin API calls remaining across `app/`:** **`0`** (enforced by automated AST/regex regression test in `tests/security/phase07-modernization-and-crash-safety.test.mjs`).

---

## 4. Crash-Safe Commit-Before-Grant Checkout Authorization Architecture

Closed the Phase 06 §4 residual `SIGKILL`/`OOM` premature grant publication gap **without requiring any new database migration**:

1. **Commit-Before-Grant Ordering (`app/lib/b2b-approval-engine.server.ts`):**
   - **Step 12 (PostgreSQL Prerequisite & Outbox Commit FIRST):** After Shopify Company/Location/Contact/Ordering Role verification (Step 10) and settings application (Step 11), fenced `advanceFencedApprovalOperation` durably commits `approvalState: "grant_sync_pending"` (keeping `status: "pending"`) and writes a monotonic `grantOutbox` record (`{ opId, action: "publish", grantRevision, customerGid, companyGid, locationGid, contactGid, tagsToApply, committedAt }`) into `Registration.customData._approvefyV2Workflow` **BEFORE any remote checkout grant write occurs**.
   - **Invariant:** An uncommitted approval can **NEVER** produce usable checkout authorization, even under `SIGKILL`/`OOM`.
2. **Generation-Aware `compareDigest` CAS + Monotonic Revocation Tombstones (`app/lib/checkout-validation-config.ts`, `app/lib/b2b-checkout-grants.server.ts`):**
   - Grants carry strictly monotonic `rev` integers alongside compact `tombstones` (`{ cust, c, l, ct?, rev }`) in `$app:approvefy.b2b_checkout_grants` (100% transparent to Rust WASM `json_parse.rs`).
   - `publishVerifiedCheckoutApprovalGrant(..., { expectedRevision })` refuses writes whenever Shopify already holds a grant or tombstone with `rev >= expectedRevision` (`staleRevisionBlocked: true`), preventing delayed/stale approval workers from resurrecting revoked grants.
   - `revokeCheckoutApprovalGrantInShopify(..., { revocationRevision })` removes ONLY matching grants with `rev <= revocationRevision` (NEVER deleting a newer valid approval with `rev > revocationRevision`!) and records a monotonic tombstone at `revocationRevision`.
3. **Durable Crash-Recovery Outbox Worker (`syncPendingCheckoutGrantOutbox`):**
   - Safely resumes any registration left in `grant_sync_pending` after process termination, reclaims expired lease via fencing, publishes the pending grant idempotently via `expectedRevision`, transitions to `verified_approved`, and dispatches the approval notification **ONLY AFTER** both grant verification and final DB commit succeed.
4. **Honest Distributed-Systems Boundary:** PostgreSQL and Shopify do not share a two-phase distributed transaction; however, Commit-Before-Grant + monotonic revisions + Shopify-side tombstones + `compareDigest` CAS + idempotent outbox recovery eliminate premature grant creation, stale resurrection, concurrent overwrite, and false-positive email notifications.

---

## 5. Theme App Extension Modernization & `write_themes` Retirement Plan

- All new storefront onboarding uses official Theme App Extension App Blocks (`registration-form.liquid`), App Embeds (`registration-form-embed.liquid`), and Shopify Theme Editor deep links (`buildAppEmbedThemeEditorUrl`, `theme-setup-status.server.ts`).
- Deprecated REST Theme Asset API (`putThemeAssetViaRest`) has been removed.
- **Backward-Compatible `write_themes` Retirement Strategy:**
  1. **Current Release (V2.0):** Keep `write_themes` optional/non-blocking (already gracefully skipped when Shopify denies theme-files exemption; never blocks app install or merchant onboarding). Preserve existing merchant registration pages and installed app blocks.
  2. **Transition Window (V2.1):** Migrate remaining legacy template-setup callers (`checkout-guard-theme.server.ts`, `theme-registration-template.server.ts`) to 100% Theme Editor deep links + read-only `read_themes` verification.
  3. **Retirement (V2.2):** Remove `write_themes` from OAuth scopes after merchant telemetry confirms zero remaining legacy template-write dependencies (no merchant reauthorization disruption during V2.0).

---

## 6. Original Feature Completeness Audit (Including Missing Feature Review)

| Original Requirement | Status | Notes |
|---|---|---|
| Standard / Multi-Step / B2B Company Registration | **IMPLEMENTED & VERIFIED** | Password-free for New Customer Accounts; zero new reversible passwords |
| Form Builder, Appearance, Custom Fields, File Uploads, Translations | **IMPLEMENTED & VERIFIED** | Private tenant-scoped Storage adapter & `RegistrationFile` metadata |
| Email Templates, SMTP, Billing Plans & Limits, Analytics | **IMPLEMENTED & VERIFIED** | Key-rotation compatible AES-256-GCM (`APPROVEFY_ENCRYPTION_KEY` + legacy fallback) |
| Auto & Manual Approval, Safe Retry, Company Reconciliation, Revocation | **IMPLEMENTED & VERIFIED** | 11-state machine with lease fencing & crash-safe Commit-Before-Grant outbox |
| Native Checkout Validation (Off, Legacy Tag, Opt-In Strict B2B) | **IMPLEMENTED & VERIFIED (LOCAL WASM)** | `2026-10` Rust WASM (`46,283` B); Strict B2B disabled by default |
| Custom Login/Register Tabs, Official Shopify OTP, Classic Compatibility | **IMPLEMENTED & VERIFIED (LOCAL)** | Safe redirect policy, `<shopify-account>` fixed, real local Chromium fixture verified |
| GDPR Compliance Webhooks | **IMPLEMENTED & VERIFIED** | Raw-body HMAC, post-uninstall resilient, cleans `RegistrationFile` + `ApprovalAuditLog` |
| **Login to See Price** | **NOT IMPLEMENTED (DEFERRED SUB-STAGE)** | Identified in Phase 01 audit; NOT implemented in V2.0. Note: Theme-level price hiding is UX-only and NOT confidential price protection because `/products/*.js` & Storefront API still expose catalog prices; confidential B2B pricing requires Shopify Plus B2B Catalogs / Markets price lists. Acceptance criteria & sub-stage scope documented in `docs/approvefy-v2-release-readiness.md`. |
| **Login/Approval-Based Add to Cart Visibility** | **UX PARTIAL (CHECKOUT ENFORCED)** | Checkout completion is authoritatively blocked by native WASM Checkout Validation; storefront theme-level Add-to-Cart hiding for unapproved customers is UX-only and documented for a separate optional sub-stage if requested. |

---

## 7. Dependency Security Remediation Results

Controlled upgrades applied with **ZERO `--force` and ZERO `--legacy-peer-deps`**:
- Removed unmaintained Puppeteer scraper `api-translator` from `package.json` & `app/lib/translate.server.ts` (pure-HTTP LibreTranslate + MyMemory preserved; removed entire `puppeteer`/`tar-fs`/`extract-zip`/`ws` chain).
- Applied safe non-breaking `npm audit fix` (eliminated all 3 critical advisories: `cross-spawn`, `proxy-addr`, `shell-quote`).
- Upgraded `react-router`, `@react-router/node`, `@react-router/dev`, `@react-router/fs-routes`, `@react-router/serve` -> `^7.18.7`, `sharp` -> `^0.35.6`, `nodemailer` -> `^10.6.3`.

| Scope | Before Phase 07 | After Phase 07 | Notes |
|---|---|---|---|
| **All Dependencies (`npm audit`)** | `93` (`3` critical, `80` high, `9` moderate, `1` low) | `42` (`0` critical, `38` high, `4` moderate, `0` low) | Remaining 38 high are dev/codegen/Prisma-CLI-only (`eslint`, `@graphql-codegen/*`, `prisma` CLI) |
| **Production Dependencies (`--omit=dev`)** | `16+` (`0` crit after fix, `13` high, `3` mod) | `9` (`0` critical, `6` high, `3` moderate) | 5 Prisma CLI/config (`prisma`, `@prisma/config`, `effect`, `deepmerge-ts`, session-storage peer), 1 build-only `lodash`, 3 Vercel config (`ajv`) |
| **Runtime-Reachable Critical** | `0` (dev-only before; `3` total) | **`0`** | Verified clean |
| **Runtime-Reachable High** | `6` (`react-router`, `sharp`, `nodemailer`, `puppeteer` chain) | **`0`** | All runtime-reachable highs patched & regression-tested |

---

## 8. Legacy Credential Safety (`app/lib/crypto.server.ts`, `app/routes/api.register.tsx`)

- **Zero new reversible customer passwords:** `api.register.tsx` no longer encrypts or stores customer passwords in `Registration.passwordHash` on any path (New or Classic).
- **Zero-downtime encryption key rotation fix:** Upgraded `decryptSecretCompat` in `app/lib/crypto.server.ts` so configuring a dedicated `APPROVEFY_ENCRYPTION_KEY` seamlessly decrypts BOTH legacy `enc:` AES-CBC and prior `enc:v2:` AES-GCM SMTP records created under `SHOPIFY_API_SECRET`, while encrypting all new secrets under `APPROVEFY_ENCRYPTION_KEY`.
- Historical `Registration.passwordHash` rows and the two missing Storage references / three unreferenced objects remain untouched pending explicit owner cleanup authorization.

---

## 9. Exact Changed Files in Phase 07

- **Created:**
  - `app/lib/shopify-api-version.ts`
  - `tests/security/phase07-modernization-and-crash-safety.test.mjs`
  - `docs/approvefy-v2-phase-07-report.md`
  - `docs/approvefy-v2-release-readiness.md`
  - `docs/approvefy-v2-production-containment-plan.md`
  - `docs/approvefy-v2-live-integration-test-plan.md`
  - `docs/approvefy-v2-production-rollout-and-rollback.md`
- **Modified:**
  - `app/shopify.server.ts`, `.graphqlrc.ts`, `extensions/checkout-validation/shopify.extension.toml`, `shopify.app.staging-dev.toml`, `app/components/CheckoutProtectionSection.tsx`
  - `app/models/approval.server.ts`, `app/lib/theme-rest-asset.server.ts`, `app/routes/api.register.tsx`
  - `app/lib/checkout-validation-config.ts`, `app/lib/b2b-checkout-grants.server.ts`, `app/lib/b2b-approval-state.ts`, `app/lib/b2b-approval-engine.server.ts`, `app/lib/storefront-auth.ts`
  - `app/lib/crypto.server.ts`, `app/lib/translate.server.ts`
  - `package.json`, `package-lock.json`
  - `tests/security/phase04-b2b-approval-engine.test.mjs` (updated state count `10` -> `11` for `"grant_sync_pending"`)
  - `docs/approvefy-v2-checkpoint.md`

---

## 10. Verification Summary

- `npm test`: **178/178 PASS** (`171` existing + `7` new Phase 07 tests, `0` fail, `0` skip)
- Rust `cargo test`: **6/6 PASS**; rebuilt `2026-10` WASM `46,283` bytes verified via official `function-runner-9.2.3.exe`
- Real Local Chromium Fixture Verification (`cursor-ide-browser`): **PASS** (verified `<shopify-account>` visible, `/customer_authentication/login` non-interception, desktop & `390x844` mobile zero overflow — distinct from live Shopify storefront E2E)
- `npm run typecheck`: **PASS (0 errors)**
- `npm run lint`: **PASS (0 errors)**
- `node scripts/build-storefront-assets.mjs --check`: **PASS**
- Prisma validate & staging migrate status: **PASS (`27/27`, 0 new migrations)**
- `node scripts/run-isolated.cjs npm run build`: **PASS**
- **Real Shopify B2B / Checkout / OTP & Real Supabase RLS Tests:** **NOT RUN** (require separately authorized isolated Shopify Plus dev store & non-prod Supabase project).
