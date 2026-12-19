# Approvefy V2 — Phase 05 Completion Report
## Native Shopify Cart & Checkout Validation Function & Opt-In Strict B2B Enforcement

> **Completed:** 2026-12-04 (Isolated Local Staging ONLY)
> **Branch:** `feature/approvefy-v2` (branched from `main` at `3b06b8042f8036f78a3751681fd55b03c0c2e764`, unchanged)
> **Staging Database:** Local PostgreSQL `17.9` at `127.0.0.1:55433` (`approvefy_v2_staging` & `approvefy_v2_shadow`, `27/27` migrations up to date — **0 new DB migrations required in Phase 05**)
> **Production Modifications:** **NONE** (zero production DB, Storage, Shopify, TOML, `.env`, theme, or deployment changes)

---

## 1. Executive Summary

Phase 05 implements authoritative, server-side **Shopify Cart & Checkout Validation** in Rust/WASM (`extensions/checkout-validation/`), backed by versioned app-owned Shopify metafields (`$app:approvefy`), deterministic integration with the Phase 04 approval and revocation engine, idempotent Shopify validation lifecycle management, and an opt-in Polaris Web Components **Checkout Protection** Admin UI in Settings.

Key guarantees verified in isolated local staging:
- **Strict B2B Mode remains opt-in and disabled by default** (`checkoutProtectionMode = "off"`, `strictB2bMode = false`). Existing merchants experience zero behavioral change.
- **No direct DB, HTTP, or credential access in the Function:** the compiled Rust WASM binary (`46,283` bytes = `45.2 KiB`) executes purely on Shopify's official `cart.validations.generate.run` input payload.
- **Approved tags alone NEVER bypass Strict B2B Mode:** Strict B2B requires an authenticated Shopify customer, valid `purchasingCompany` context (`company.id`, `location.id`, `contact.id`), AND an exact matching Approvefy-verified approval grant inside the customer's app-owned `$app:approvefy / b2b_checkout_grants` metafield.
- **Fail-closed safety:** missing, malformed, or unsupported configuration/grant payloads fail closed (`$.cart` validation error) and never silently downgrade Strict B2B to Legacy Tag mode.
- **Real Shopify live checkout integration tests:** **NOT RUN** (no isolated Shopify development store connected/authorized in Phase 05; all local WASM tests ran on Shopify's official `function-runner-9.2.3.exe`, and all lifecycle/engine tests ran against real local PostgreSQL `17.9` + mocked Shopify Admin GraphQL).

---

## 2. Official Shopify Function API, Schema & Platform Verification

All GraphQL operations and Function schemas were validated against official Shopify `2026-01` documentation and schemas using Shopify Dev tooling (`validate.mjs` & Shopify CLI `5.2.0`):

| Surface / Artifact | Official Version / Value | Validation Status |
|---|---|---|
| Shopify CLI | `5.2.0` (`function-runner-9.2.3.exe`) | Verified |
| Rust Toolchain | Official Rustup `1.29.3`, `rustc 1.100.1`, `cargo 1.100.1`, target `wasm32-unknown-unknown` | Verified |
| Function Extension Target | `cart.validations.generate.run` (export `cart_validations_generate_run`) | Verified (`2026-01`) |
| Function Input Query | `extensions/checkout-validation/src/cart_validations_generate_run.graphql` | **1/1 VALID** (`functions_cart_checkout_validation`, `2026-01`) |
| Phase 05 Admin GraphQL Ops | `checkout-validation-lifecycle.server.ts` + `b2b-checkout-grants.server.ts` | **9/9 VALID** (`admin`, `2026-01`) |
| Phase 04 Admin GraphQL Ops | `b2b-approval-engine.server.ts` + `shopify-b2b-capabilities.server.ts` | **23/23 VALID** (`admin`, `2026-01`) |
| Existing Production Admin API Version | **Unchanged** (not modified in Phase 05) | Verified |

### Confirmed Official Shopify Function Limits (`2026-01`)
- **Compiled WASM binary size:** `<= 256 KiB` (`262,144` bytes)
- **Linear memory usage:** `<= 10 MiB` (`10,240 KiB`)
- **Stack size:** `<= 512 KiB`
- **Instruction count:** `<= 11,000,000` instructions per execution
- **STDERR logs:** `<= 1 KiB`

---

## 3. Native Rust Validation Function Architecture (`extensions/checkout-validation/`)

### Files Created
- `extensions/checkout-validation/shopify.extension.toml` — `api_version = "2026-01"`, `handle = "approvefy-checkout-validation"`, `target = "cart.validations.generate.run"`, target-level `input_variables = { namespace = "$app:approvefy", key = "checkout_validation_config" }`, `export = "cart_validations_generate_run"`.
- `extensions/checkout-validation/locales/en.default.json`
- `extensions/checkout-validation/Cargo.toml` — single crate dependency (`shopify_function = "2.3.0"`), release size optimization (`lto = true`, `opt-level = "z"`, `strip = true`, `codegen-units = 1`, `panic = "abort"`).
- `extensions/checkout-validation/schema.graphql` — `2026-01` Cart & Checkout Validation GraphQL SDL.
- `extensions/checkout-validation/src/cart_validations_generate_run.graphql` — queries `buyerJourney.step`, `cart.buyerIdentity.{isAuthenticated, customer.{id, hasAnyTag(tags: $approvedTags), approvalGrants}, purchasingCompany.{company.id, location.id, contact.id}}`, and `validation.config`.
- `extensions/checkout-validation/src/json_parse.rs` — zero-dependency, panic-free, recursion-bounded RFC 8259 JSON parser (eliminates `serde_json` WASM bloat).
- `extensions/checkout-validation/src/cart_validations_generate_run.rs` — deterministic policy evaluator + 6 Rust unit tests.
- `extensions/checkout-validation/src/main.rs` — Function entry point.
- `extensions/checkout-validation/fixtures/01..07*.json` — 7 official fixture files covering all 3 modes and fail-closed edge cases.

### Measured Function Build & Resource Usage (`function-runner-9.2.3.exe`)
- **Compiled WASM binary:** **`46,283` bytes (`45.2 KiB`)** — **`17.6%`** of the `256 KiB` limit.

| Fixture | Outcome | Memory (`<= 10,240 KiB`) | Instructions (`<= 11,000,000`) |
|---|---|---|---|
| `01-mode-off-guest-allowed.json` | 0 errors (Allowed) | `1,152 KiB` (`11.2%`) | `118,544` (`1.08%`) |
| `02-legacy-guest-blocked.json` | 1 error (Blocked) | `1,152 KiB` (`11.2%`) | `227,724` (`2.07%`) |
| `03-legacy-approved-tag-allowed.json` | 0 errors (Allowed) | `1,152 KiB` (`11.2%`) | `230,346` (`2.09%`) |
| `04-strict-b2b-tag-only-rejected.json` | 1 error (Blocked) | `1,152 KiB` (`11.2%`) | `232,562` (`2.11%`) |
| `05-strict-b2b-verified-allowed.json` | 0 errors (Allowed) | `1,152 KiB` (`11.2%`) | `357,833` (`3.25%`) |
| `06-strict-b2b-mismatched-company-rejected.json` | 1 error (Blocked) | `1,152 KiB` (`11.2%`) | `358,148` (`3.26%`) |
| `07-malformed-config-fails-closed.json` | 1 error (Blocked) | `1,152 KiB` (`11.2%`) | `34,938` (`0.32%`) |

---

## 4. Checkout Protection Modes & Decision Matrix

| Scenario | Mode A — `off` | Mode B — `legacy_tag` | Mode C — `strict_b2b` |
|---|---|---|---|
| Guest shopper (`isAuthenticated = false`) | **Allow** | **Block** (if `requireAuthentication = true`) | **Block** |
| Authenticated customer, no approved tag, no company | **Allow** | **Block** (if `approvedTags` non-empty) | **Block** |
| Authenticated customer with approved tag, no purchasing company | **Allow** | **Allow** | **Block** (tag alone NEVER suffices) |
| B2B company member WITHOUT Approvefy approval grant | **Allow** | Depends on tag only | **Block** |
| B2B company member approved for Company A, checking out as Company B | **Allow** | Depends on tag only | **Block** |
| B2B company member approved for Location 1, checking out for Location 2 | **Allow** | Depends on tag only | **Block** |
| B2B company member with mismatched `contact.id` (when `requireCompanyContact = true`) | **Allow** | Depends on tag only | **Block** |
| B2B company member with revoked grant (`s != "approved"` or removed) | **Allow** | Depends on tag only | **Block** |
| Valid Approvefy-verified `(customer, company, location, contact)` tuple | **Allow** | **Allow** (if tagged) | **Allow** |
| Missing, malformed, or unsupported config schema (`v != 1`) | **Block** (fail-closed) | **Block** (fail-closed) | **Block** (fail-closed) |

---

## 5. Trusted App-Owned Metafield Architecture

All authorization data lives exclusively in **app-owned Shopify metafields** (`$app:approvefy`), which customers and storefront scripts CANNOT write or tamper with. Cart attributes and customer-editable inputs are NEVER trusted.

1. **Validation Configuration Metafield (Validation owner):**
   - Namespace / Key: `$app:approvefy` / `checkout_validation_config` (type `json`)
   - Bound via target-level `input_variables` so `$approvedTags` dynamically injects the merchant's approved tags into `hasAnyTag(tags: $approvedTags)`.
   - Fields: `schemaVersion` (`1`), `mode` (`"off" | "legacy_tag" | "strict_b2b"`), `requireAuthentication`, `approvedTags`, `requireCompanyApproval`, `requireCompanyContact`, `blockedGuestMessage`, `blockedUnapprovedMessage`, `blockedStrictB2bMessage`, `enabled`, `configRevision`.
   - Zero secrets, tokens, or PII stored.

2. **Trusted Customer Checkout Approval Grants Metafield (Customer owner):**
   - Namespace / Key: `$app:approvefy` / `b2b_checkout_grants` (type `json`)
   - Metafield Definition access controls (`ensureCheckoutGrantsMetafieldDefinition`):
     - `admin: MERCHANT_READ` (merchant can inspect, app owns writes — prevents accidental merchant tampering)
     - `customerAccount: NONE` (invisible and uneditable by customers)
     - `storefront: NONE` (never exposed via Storefront API)
   - Compact schema (`v: 1`, bounded to last 50 active tuples within Function input limits):
     ```json
     {
       "v": 1,
       "grants": [
         {
           "cust": "gid://shopify/Customer/...",
           "c": "gid://shopify/Company/...",
           "l": "gid://shopify/CompanyLocation/...",
           "ct": "gid://shopify/CompanyContact/...",
           "s": "approved",
           "rev": 1
         }
       ]
     }
     ```
   - Multi-company safe: a customer belonging to multiple companies holds separate per-tuple grants; approving or revoking Company A never grants or revokes Company B.

---

## 6. Integration with Phase 04 Approval & Revocation Engine

- **`executeVerifiedCompanyApproval` (`app/lib/b2b-approval-engine.server.ts`):**
  1. Step 10 independently verifies customer, company, location, and ordering-capable role in Shopify.
  2. Step 11 configures location settings & tax settings.
  3. **Step 12A (Fenced before grant publish):** calls `persistProgressFenced("before_checkout_grant_publish")` to verify this worker still holds its active lease (blocks stale workers and concurrent revocations BEFORE touching Shopify metafields), then calls `publishVerifiedCheckoutApprovalGrant` (writes `$app:approvefy / b2b_checkout_grants` and independently re-queries Shopify to verify persistence).
  4. On grant publish failure -> throws `CHECKOUT_GRANT_SYNC_FAILED` (`recoverable_failure`), keeps `status = "pending"`, sends **0** approval emails, records sanitized `ApprovalAuditLog`.
  5. Step 12B applies approval tags and Step 13 performs fenced DB commit (`verified_approved`, `checkoutGrantSynced: true`).
- **`reconcileCompanyRegistration`:**
  - Read-only `verifyCustomerCheckoutGrantInShopify` check detects `MISSING_CHECKOUT_GRANT` on historical or drifted approved company registrations **without** auto-backfilling or granting checkout access.
- **`executeRejectionOrRevocation`:**
  - Revokes Approvefy-managed company contact roles, removes managed approval tags, and calls `revokeCheckoutApprovalGrantInShopify` ONLY for the targeted `(customer, company, location, contact)` tuple, preserving unrelated company grants and unrelated Shopify permissions.
  - Independently re-queries Shopify to verify the grant was removed. If removal cannot be verified, persists `approvalState = "revocation_failed"`, sets `checkoutGrantRevocationIncomplete: true`, sends **0** rejection emails, logs `revocation.failed` audit entry, and surfaces the security risk.

---

## 7. Validation Lifecycle Management & `blockOnFailure` Trade-Off

Implemented in `app/lib/checkout-validation-lifecycle.server.ts`:
- **Ownership safety:** queries `shopifyFunctions(apiType: "cart_checkout_validation")` and filters `validations(first: 50)` strictly to Approvefy's own Function ID — **never** modifies or deletes third-party app validations.
- **Idempotency & duplicate prevention:** re-queries live Approvefy validations right before mutating; updates existing primary validation instead of creating duplicates; safely disables (`enable: false`, `blockOnFailure: false`) any duplicate Approvefy instances.
- **Timeout reconciliation:** if `validationCreate` times out after succeeding remotely, status becomes `pending_activation` (`SHOPIFY_MUTATION_TIMEOUT`); retry discovers the remote validation and reconciles cleanly via `validationUpdate` without creating a duplicate.
- **Independent read-back verification:** never reports `active_verified` until a fresh `validations` query confirms `enabled`, `blockOnFailure`, valid config JSON, matching `mode`, and `remoteConfigRevision >= desiredRevision`.
- **State separation:** desired local configuration (`AppSettings.b2bAccessSettings`) is stored separately from actual verified remote snapshot (`checkoutValidationRemote`).
- **`blockOnFailure` availability trade-off:**
  - `Off` & `Legacy Tag`: `blockOnFailure: false`.
  - `Strict B2B` (opt-in only, requires explicit confirmation modal): `blockOnFailure: true`.
  - **Trade-off documented in Admin UI & modal:** if the Shopify Function encounters an unexpected runtime error while `blockOnFailure: true`, Shopify will fail closed and temporarily block checkout until disabled via Approvefy Settings (**Emergency disable**) or Shopify Admin → Settings → Checkout → Checkout rules.

---

## 8. Shopify Access Scopes & Reviewed Production TOML Patch

### Required Scopes
- `read_validations`
- `write_validations`

### Non-Production Development Config Created (No Production TOML Modified)
- `shopify.app.staging-dev.toml` — isolated non-production CLI config (`client_id = "REPLACE_WITH_DEDICATED_DEV_APP_CLIENT_ID"`, `api_version = "2026-01"`, includes `read_validations,write_validations`).
- Production TOML files (`shopify.app.toml`, `shopify.app.customer-b2b.toml`) remain **100% unchanged**.

### Reviewed Production TOML Scope Patch (Prepared for Future Authorized Release ONLY)
When production release of Phase 05 is explicitly authorized in a later phase, add `read_validations,write_validations` to `[access_scopes]` in the production TOML (using Shopify Managed Installation / optional scopes or incremental re-authorization so existing merchants continue operating seamlessly without broken OAuth sessions; missing scopes are detected at runtime and prompt re-authorization cleanly):
```toml
# Proposed additive scope delta (DO NOT APPLY until explicitly authorized):
# Under [access_scopes], append:
#   read_validations,write_validations
# Existing merchants who have not yet re-authorized will see "Missing permission"
# in Settings -> Checkout Protection with zero disruption to existing storefront or approval flows.
```

---

## 9. Merchant Capability & Checkout Surface Compatibility Matrices

### Merchant Capability Matrix (Verified Against Official Shopify `2026-01` Docs)

| Merchant Configuration | Public App Store Distribution | Custom App Distribution | Legacy Tag Mode | Strict B2B Mode |
|---|---|---|---|---|
| Basic / Grow / Advanced + Classic Accounts | Functions supported | Not supported (Plus required for custom app Functions) | **Supported** (once scopes & Function installed) | **Not supported** (requires Plus + New Accounts) |
| Basic / Grow / Advanced + New Accounts | Functions supported | Not supported | **Supported** | **Not supported** (requires Plus B2B) |
| Shopify Plus + Classic Accounts | Functions supported | Functions supported | **Supported** | **Not supported** (B2B Companies require New Accounts) |
| Shopify Plus + New Accounts + B2B Companies | Functions supported | Functions supported | **Supported** | **Supported (Opt-In)** |

### Supported Checkout Surfaces & Official Limitations (`2026-01`)
- **Supported by Shopify Cart & Checkout Validation Functions:**
  - Online Store standard checkout (including direct checkout links & cart permalinks that resolve through Online Store cart/checkout)
  - Storefront API carts & checkouts
  - Storefront Accelerated Checkout (Shop Pay, Apple Pay, Google Pay, etc. where Shopify invokes Cart & Checkout Validation)
  - Shopify Admin (where applicable per Shopify checkout validation rules)
- **NOT Supported / Explicit Limitations (per official Shopify docs):**
  - Shopify POS
  - Pre-order / Try Before You Buy checkouts
  - Subscriptions (Recurring Orders)
  - Draft Orders converted outside standard cart validation flow and third-party external sales channels are **not** claimed as enforced by this Function.

---

## 10. Existing Theme Checkout Guard Compatibility & Future `write_themes` Retirement Plan

- Reviewed `extensions-src/registration-form/guest-checkout-guard.js`, `extensions/registration-form/snippets/checkout-guard-early.liquid`, `app/lib/checkout-guard-metafield.server.ts`, `app/lib/checkout-guard-theme.server.ts`, and `app/lib/theme-registration-template.server.ts`.
- **Current Compatibility:** All existing Theme App Extension checkout guards and metafields are preserved untouched; live merchant themes were NOT mutated. The Theme App Extension remains an **early storefront UX layer** (redirecting guests to login/registration, displaying pending-approval banners). It is explicitly documented as UX-only and NOT a server-side security boundary.
- **Future `write_themes` Retirement Plan (for post-Phase 05 authorization):**
  1. Migrate all merchants using legacy direct theme snippet injection (`checkout-guard-theme.server.ts` / `themeFilesUpsert`) to the Theme App Embed block (`registration-form-embed.liquid`) + Native Shopify Checkout Validation Function.
  2. Replace direct theme JSON template writes (`theme-registration-template.server.ts`) with Shopify Theme Editor deep links (already built in onboarding).
  3. Once telemetry confirms zero active reliance on direct theme file mutations, remove `checkout-guard-theme.server.ts` / `theme-rest-asset.server.ts` and drop `write_themes` from app scopes.

---

## 11. Admin Checkout Protection UI (`app/components/CheckoutProtectionSection.tsx` & `app/routes/app.settings.tsx`)

Added a Polaris Web Components **Checkout Protection** section inside `Settings`:
- Mode selector: **Off**, **Legacy Tag Protection**, **Strict B2B Mode (Opt-In)** (disabled with explanation when store capabilities do not support Strict B2B).
- Approved customer tag input, require authentication toggle, require company contact toggle, and custom blocked messages.
- Live readiness cards displaying: Shopify plan & B2B capability status, required permissions status, Function installation status, configuration synchronization status (desired vs verified remote revision), actual verified remote activation status, `blockOnFailure` status, and last verified timestamp.
- Distinct badges & banners for all 7 lifecycle states: `Not configured`, `Missing permission`, `Unsupported merchant configuration`, `Pending activation`, `Active and verified`, `Configuration mismatch`, `Activation failed`.
- Safe actions: **Save & Sync to Shopify**, **Refresh status**, **Retry sync**, **Emergency disable**.
- Explicit **Confirmation `<s-modal>`** before activating Strict B2B Mode detailing exactly which customers will be blocked and explaining the `blockOnFailure: true` availability trade-off.

---

## 12. Test & Build Verification Results (Tiers Strictly Separated)

| Verification Tier | Command / Scope | Result |
|---|---|---|
| **Rust Unit Tests** | `cargo test` (`extensions/checkout-validation`) | **6 / 6 PASSED** |
| **Official Shopify WASM Build** | `shopify app function build --config staging-dev --path extensions/checkout-validation` | **PASS** (`46,283` B = `45.2 KiB`) |
| **Tier 1 — Local Official WASM Execution** | `function-runner-9.2.3.exe` (`tests/security/phase05-checkout-validation.test.mjs` Tier 1 + 7 fixtures) | **15 / 15 PASSED** (max `1,152 KiB` mem, max `358,148` instr) |
| **Tier 2 — Real Local PG 17.9 + Mocked Shopify Admin API** | `tests/security/phase05-checkout-validation.test.mjs` Tier 2 | **13 / 13 PASSED** |
| **Existing Automated Test Suite** | Phases 01–04 + onboarding + storefront + security | **123 / 123 PASSED** |
| **Total `npm test` Suite** | `npm test` | **151 / 151 PASSED (`0` failed)** |
| **Real Shopify Live Checkout Integration Tests** | Live Shopify Plus development store checkout | **NOT RUN** (no live dev store authorized in Phase 05) |
| **Function GraphQL Input Query Validation** | `validate.mjs --api functions_cart_checkout_validation --version 2026-01` | **1 / 1 VALID** |
| **Phase 05 Admin GraphQL Validation** | `validate.mjs --api admin --version 2026-01` | **9 / 9 VALID** |
| **TypeScript Check** | `npm run typecheck` | **PASS** |
| **ESLint Check** | `npm run lint` | **PASS** |
| **Prisma Validation & Migrations** | `node scripts/staging/run-staging-prisma.cjs validate` & `migrate status` | **VALID, 27/27 UP TO DATE (0 new migrations)** |
| **Isolated Application Build** | `node scripts/run-isolated.cjs npm run build` | **PASS** |
| **Original Off-Repo Encrypted Backups** | SHA-256 verification (`prod-db` & `prod-storage`) | **3/3 & 5/5 SHA-256 OK (unchanged)** |

---

## 13. Exact Files Changed / Created in Phase 05

### New Files
- `extensions/checkout-validation/shopify.extension.toml`
- `extensions/checkout-validation/locales/en.default.json`
- `extensions/checkout-validation/Cargo.toml`
- `extensions/checkout-validation/Cargo.lock`
- `extensions/checkout-validation/.gitignore`
- `extensions/checkout-validation/schema.graphql`
- `extensions/checkout-validation/src/cart_validations_generate_run.graphql`
- `extensions/checkout-validation/src/main.rs`
- `extensions/checkout-validation/src/json_parse.rs`
- `extensions/checkout-validation/src/cart_validations_generate_run.rs`
- `extensions/checkout-validation/fixtures/01-mode-off-guest-allowed.json`
- `extensions/checkout-validation/fixtures/02-legacy-guest-blocked.json`
- `extensions/checkout-validation/fixtures/03-legacy-approved-tag-allowed.json`
- `extensions/checkout-validation/fixtures/04-strict-b2b-tag-only-rejected.json`
- `extensions/checkout-validation/fixtures/05-strict-b2b-verified-allowed.json`
- `extensions/checkout-validation/fixtures/06-strict-b2b-mismatched-company-rejected.json`
- `extensions/checkout-validation/fixtures/07-malformed-config-fails-closed.json`
- `shopify.app.staging-dev.toml` (non-production CLI dev config with placeholder client ID)
- `app/lib/checkout-validation-config.ts`
- `app/lib/b2b-checkout-grants.server.ts`
- `app/lib/checkout-validation-lifecycle.server.ts`
- `app/components/CheckoutProtectionSection.tsx`
- `tests/security/phase05-checkout-validation.test.mjs`
- `docs/approvefy-v2-phase-05-report.md`

### Modified Files
- `app/lib/b2b-persistence.server.ts` (additive Checkout Protection fields & remote snapshot inside existing `b2bAccessSettings` JSON — zero DB migration)
- `app/lib/b2b-approval-state.ts` (added `CHECKOUT_GRANT_SYNC_FAILED`, `CHECKOUT_GRANT_REVOCATION_FAILED`, and grant sync workflow metadata fields)
- `app/lib/b2b-approval-engine.server.ts` (integrated fenced checkout grant publication, read-only reconciliation check, and verified scoped grant revocation)
- `app/routes/app.settings.tsx` (added Checkout Protection tab, loader readiness check, and sync/refresh/disable actions)
- `docs/approvefy-v2-checkpoint.md`

### Protected Files Verified Unchanged
- `.env`, `vercel.json`, `Dockerfile`, `shopify.app.toml`, `shopify.app.customer-b2b.toml`, all `27/27` `prisma/migrations/*`, and `main` (`3b06b8042f8036f78a3751681fd55b03c0c2e764`).

---

## 14. Safe Rollback & Emergency Disable Runbook

1. **Instant Merchant-Level Emergency Disable (Fastest — < 5 seconds):**
   - In Approvefy Admin → **Settings → Checkout Protection**, click **Emergency disable** (sets remote Shopify validation `enable: false`, `blockOnFailure: false`, `mode: "off"` and verifies via read-back), OR
   - In Shopify Admin → **Settings → Checkout → Checkout rules**, toggle **Approvefy Checkout Protection** off directly.
2. **Code Rollback (Zero Schema Rollback Needed):**
   - Phase 05 added **zero** database migrations. Reverting Phase 05 application commits leaves PostgreSQL `27/27` migrations and existing merchant data completely intact.

---

## 15. Remaining Production Security Release Blockers (Preserved & Prioritized)

Before ANY production release of Approvefy V2, the separately authorized urgent production security containment plan remains mandatory:
1. Unsafe public `/api/config` CDN caching override in production `vercel.json` (`public, s-maxage=300`).
2. Four overly permissive production Supabase Storage (`b2b-uploads`) RLS policies (`public = true` + open write/read policies).
3. Dedicated production `APPROVEFY_ENCRYPTION_KEY` configuration in Vercel (preserving legacy CBC decryption via `SHOPIFY_API_SECRET`).
4. Real non-production Supabase RLS & Storage integration tests.
5. `44` pre-existing npm dependency security advisories (`1` critical, `33` high, `9` moderate, `1` low).
6. Unverified Supabase PITR retention status.
7. Real live Shopify Plus B2B & Checkout Validation integration tests on a separately authorized isolated Shopify development store.

---

## 16. Exact Phase 06 Requirements

Phase 06 has **not** started and requires explicit owner authorization. Phase 06 should cover:
1. Isolated Shopify Plus B2B development store setup & live end-to-end verification (real B2B company approval, revocation, reconciliation, and live Cart & Checkout Validation Function testing across Online Store checkout, accelerated checkout, and Storefront API carts).
2. Real non-production Supabase project RLS & private Storage integration tests.
3. Controlled dependency remediation audit for the 44 npm advisories.
4. Separate urgent production security containment release execution (when explicitly authorized by owner).
