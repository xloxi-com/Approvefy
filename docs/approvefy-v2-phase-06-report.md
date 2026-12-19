# Approvefy V2 — Phase 06 Report
## Custom Storefront Login & Registration Experience, Official Shopify OTP Authentication, Classic Account Compatibility & Phase 05 Grant Safety Hardening

> **Date:** 2026-12-04
> **Branch:** `feature/approvefy-v2` (branched from `main` at `3b06b8042f8036f78a3751681fd55b03c0c2e764`, untouched)
> **Environment:** Isolated Local Staging ONLY (PostgreSQL `17.9` at `127.0.0.1:55433`, `approvefy_v2_staging`, `27/27` migrations, 0 new migrations)
> **Status:** **PHASE 06 COMPLETE (Local Isolated Verification)** — Live Shopify Dev Store OTP/Checkout integration & production deployment remain **NOT RUN / NOT AUTHORIZED**.

---

## 1. Original Roadmap Correction Preserved

Per the original Phase 01 roadmap and Phase 06 authorization, **Phase 06** is restored as:
- **Custom Storefront Login & Registration Experience, Official Shopify OTP Authentication, and Classic Account Compatibility** (plus the mandatory Phase 05 checkout grant publication concurrency & rollback security review).
- Live Shopify dev-store integration testing (B2B approval, native checkout validation, real Shopify-hosted OTP), real non-production Supabase RLS testing, and dependency remediation are preserved as **Phase 07 / separate production release tasks**.

---

## 2. Official Shopify Authentication Documentation & Schema Validation

Verified against official Shopify Admin GraphQL API `2026-01` and current Shopify storefront authentication docs:
- **GraphQL `shop.customerAccountsV2` (`ApprovefyShopCustomerAccountsConfig`):** Validated via `validate.mjs --api admin --version 2026-01` (`CustomerAccountsVersion`: `NEW_CUSTOMER_ACCOUNTS`, `CLASSIC`, plus `loginLinksVisibleOnStorefrontAndCheckout`, `loginRequiredAtCheckout`, `url`).
- **GraphQL `metafieldsSet` CAS (`ApprovefyCustomerCheckoutGrants` & `ApprovefySetCheckoutMetafields`):** Validated `Metafield.compareDigest` and `MetafieldsSetInput.compareDigest` on Admin API `2026-01`.
- **Official Storefront Login Routes:**
  - New Customer Accounts (passwordless OTP): `routes.storefront_login_url` / `/customer_authentication/login` with safe relative `return_to` and URL-encoded `login_hint` email parameter. Shopify hosts the 6-digit verification code email, verification, and session establishment.
  - Classic Customer Accounts: `routes.account_login_url` / `/account/login` with safe relative `return_to`. Passwords are submitted directly to Shopify; Approvefy never intercepts, logs, or stores customer login passwords or OTP codes.
- **Classic Accounts Deprecation Notice:** Classic (legacy) customer accounts are deprecated by Shopify and do not support Shopify B2B Company Profiles, passwordless OTP sign-in, or Strict B2B native checkout validation. Merchants on Classic accounts are shown a clear warning in Admin Settings and are never auto-migrated.

---

## 3. Architecture & Implemented Capabilities

### 3.1 Customer Account Version Detection (`app/lib/shopify-customer-accounts.server.ts`)
- Queries `shop.customerAccountsV2` via Admin GraphQL (`2026-01`), classifies into `"new" | "classic" | "disabled" | "unknown"`, persists to the existing Phase 03C `AppSettings.customerAccountsVersion` column, and caches per tenant with TTL (`10m`).
- On API errors or unknown configurations, gracefully returns `"unknown"` and **never** falls back to password collection (`shouldCollectRegistrationPassword("unknown") === false`).
- Never modifies a merchant's Shopify customer account settings.

### 3.2 Shared Redirect Security Policy & Official OTP Handoff (`app/lib/storefront-auth.ts`)
- `sanitizeSafeReturnToPath`: Allows validated relative storefront paths (`/`, `/products/...`, `/collections/...`, `/cart`, `/checkout`, `/pages/...`, locale-prefixed `/fr/...`, `/en-ca/...`), while rejecting:
  - External URLs (`https://...`, `http://...`)
  - Protocol-relative & backslash bypasses (`//evil.com`, `/\evil.com`, `\/evil.com`)
  - Single- and double-encoded bypasses (`/%2f%2f`, `/%5c`, `/%252f%252f`)
  - Executable schemes (`javascript:`, `data:`, `vbscript:`) and control characters
  - Path traversal (`..`) and oversized URLs (`> 2048` chars)
  - Auth endpoints (`/account/login`, `/customer_authentication/login`, `/account/logout`, `/account/authorize`, `/account/recover`) to guarantee zero login redirect loops.
- `buildOfficialShopifyLoginUrl`: Generates `/customer_authentication/login?return_to=...&login_hint=...` for New Customer Accounts (preserving `locale`/`region_country`/`ui_hint` from `routes.storefront_login_url`) and `/account/login?return_to=...` for Classic accounts.

### 3.3 Custom Storefront Login / Register UI & Guest Checkout Guard Repair
- **`extensions-src/registration-form/registration-form.js` & `extensions/registration-form/assets/registration-form.css`:**
  - Added keyboard-accessible (`role="tablist"`, `ArrowLeft`/`ArrowRight`/`Home`/`End`) **Login** and **Register** tabs integrated with merchant branding, appearance settings, and translations.
  - **Login tab (New Customer Accounts):** Validates email syntax locally, marks `window.__approvefyBypassGuestCheckoutGuard = true`, and hands off to Shopify's official `/customer_authentication/login` OTP flow with safe `return_to` and `login_hint`.
  - **Login tab (Classic Accounts):** Provides a direct official `/account/login?return_to=...` button so passwords go straight to Shopify.
  - **Authenticated Status Cards:** Displays branded status views for verified server states (`approval_processing`, `manual_review_required`, `rejected`, `revocation_incomplete`, `approved_b2b_verified`).
- **`extensions-src/registration-form/guest-checkout-guard.js`:**
  - Removed CSS rules that hid `<shopify-account>` modals/dialogs (`approvefy-hide-shopify-account-ui`) and removed click hijacking of `<shopify-account>`.
  - Added `isIntentionalSignInElement` and `isIntentionalShopifyLoginHref` so `/account/login`, `/customer_authentication/login`, `<shopify-account>`, and `.approvefy-login-panel` links are never intercepted or looped.
- Storefront assets rebuilt and verified via `npm run build:storefront && node scripts/build-storefront-assets.mjs --check`.

### 3.4 Signed Identity, Password Handling & Legacy `passwordHash` Retirement Strategy
- **`app/routes/api.config.tsx`:** Strips `type: "password"` fields from storefront form schemas whenever `!shouldCollectRegistrationPassword(accountVersion)`. Computes `customerAuth` (`experienceState` across all 9 states) **exclusively** from the HMAC-signed Shopify App Proxy `logged_in_customer_id` scoped to the verified merchant `shop`. Unauthenticated visitors always receive `experienceState: "guest"` (zero email/account enumeration).
- **`app/routes/api.register.tsx`:** Reads tenant `customerAccountsVersion`; when password collection is disabled (`"new" | "disabled" | "unknown"`), silently discards any unexpected `password` field without logging its contents and skips `coreReq.password` validation.
- **Legacy `passwordHash` Retirement Strategy (Separate Authorized Task):** Historical `Registration.passwordHash` rows are **not** altered or deleted in Phase 06. After all active merchants on Classic accounts migrate to New Customer Accounts (or after merchant opt-in), a separate authorized maintenance task should: (1) verify zero pending Classic registrations require activation, (2) null out `passwordHash` for `status IN ('approved', 'denied')` and for all `customerAccountsVersion = 'new'` tenants in batched transactions, and (3) remove the column only in a later major migration after full backup verification.

### 3.5 Admin Authentication Settings (`app/components/CheckoutProtectionSection.tsx`, `app/routes/app.settings.tsx`)
- Added **Storefront Customer Authentication & Login Handoff** card inside Checkout Protection settings displaying:
  - Detected Customer Account version badge (`New Customer Accounts`, `Classic`, `Disabled`, `Unknown`)
  - Official Shopify OTP explanation & Classic deprecation warning
  - Safe post-login destination (`postLoginRedirectPath`) validated by `sanitizeSafeReturnToPath`
  - Live `Refresh account version` action (`refreshCheckoutValidation` calls `detectShopifyCustomerAccountsVersion(..., { forceRefresh: true })`).

---

## 4. Mandatory Phase 05 Security Regression Review (Section 13 Findings & Fixes)

Audit of Phase 05 checkout grant publication (`b2b-checkout-grants.server.ts` & `b2b-approval-engine.server.ts`) identified two concurrency/atomicity gaps, both now hardened and regression-tested:

1. **Concurrent Multi-Company Grant Updates (`app/lib/b2b-checkout-grants.server.ts`):**
   - **Finding:** Without optimistic concurrency control, two workers simultaneously approving Company A and Company B for the same customer could read the same `$app:approvefy.b2b_checkout_grants` JSON and overwrite each other's grant.
   - **Fix:** Upgraded `readCustomerCheckoutApprovalGrants` to fetch `Metafield.compareDigest` and `writeCustomerCheckoutApprovalGrants` to send `MetafieldsSetInput.compareDigest` with up to `3` automatic CAS retries on `COMPARE_DIGEST_MISMATCH` / `CONCURRENT_MODIFICATION` in both publish and revoke paths.
2. **Premature Grant Publication on Failed Final DB Commit or Mid-Flight Stale Worker (`app/lib/b2b-approval-engine.server.ts`):**
   - **Finding:** Step 12A published the checkout grant before Step 13 committed `verified_approved` in PostgreSQL. If Step 13 threw a DB error or returned `STALE_WORKER_FENCED`, the grant could remain active in Shopify.
   - **Fix:** Wrapped Step 13 (and any failure after Step 12A grant publication) with `compensateUncommittedGrant`, which immediately executes `revokeCheckoutApprovalGrantInShopify` and writes `approval.grant_compensated` (or `approval.grant_compensation_failed`) to `ApprovalAuditLog`.
3. **Honest Distributed-Systems Residual Risk (Documented Production Release Blocker):**
   - Because PostgreSQL and Shopify Admin GraphQL do not share a two-phase distributed transaction, a **hard process crash (SIGKILL / OOM)** occurring in the narrow millisecond window *after* `metafieldsSet` succeeds on Shopify and *before* either Step 13 commits OR `compensateUncommittedGrant` runs could leave an uncommitted grant until reconciled.
   - **Mitigation:** Lease expiry + idempotent reconciliation/revocation detects and clears any orphaned grant on retry or manual review; for zero-window strictness at scale, a durable outbox worker running after DB commit (publishing grants asynchronously post-commit) can be evaluated as a future architectural enhancement if needed.

---

## 5. Exact Changed Files in Phase 06

- **Created:**
  - `app/lib/storefront-auth.ts`
  - `app/lib/shopify-customer-accounts.server.ts`
  - `tests/security/phase06-storefront-auth-and-grants.test.mjs`
  - `docs/approvefy-v2-phase-06-report.md`
- **Modified:**
  - `app/lib/b2b-checkout-grants.server.ts` (CAS `compareDigest` + retry loop)
  - `app/lib/b2b-approval-engine.server.ts` (compensating grant revocation on failed final commit / stale worker fence)
  - `app/routes/api.config.tsx` (password field stripping + signed `customerAuth` state payload)
  - `app/routes/api.register.tsx` (server-side password discard for non-Classic accounts)
  - `extensions-src/registration-form/guest-checkout-guard.js` & built `extensions/registration-form/assets/guest-checkout-guard.js`
  - `extensions-src/registration-form/registration-form.js` & built `extensions/registration-form/assets/registration-form.js`
  - `extensions/registration-form/assets/registration-form.css`
  - `app/components/CheckoutProtectionSection.tsx`
  - `app/routes/app.settings.tsx`
  - `docs/approvefy-v2-checkpoint.md`

---

## 6. Verification Results (Separated by Evidence Tier)

| Verification Tier | Result | Exact Evidence |
|---|---|---|
| **Unit, Security, Local PG `17.9` & Mocked GraphQL (`npm test`)** | **PASS (`171/171`)** | `151` existing + `20` new Phase 06 tests (`0` fail, `0` skip) |
| **Rust Unit Tests (`cargo test`)** | **PASS (`6/6`)** | All 6 checkout-validation Rust tests pass |
| **WASM Regression (`function-runner-9.2.3.exe`)** | **PASS** | `checkout-validation.wasm` (`46,283` B) verified on Phase 05 + Phase 06 CAS & compensating revocation scenarios |
| **Local Storefront Fixture / DOM Tests** | **PASS** | Tab switching, keyboard nav (`ArrowLeft`/`ArrowRight`), email validation, OTP URL handoff, `<shopify-account>` non-blocking, responsive CSS verified in isolated VM/DOM fixtures |
| **GraphQL Schema Validation (`2026-01`)** | **PASS** | `ApprovefyShopCustomerAccountsConfig`, `ApprovefyCustomerCheckoutGrants` (`compareDigest`), `ApprovefySetCheckoutMetafields` (`compareDigest`) validated |
| **Storefront Asset Build & Parity** | **PASS** | `node scripts/build-storefront-assets.mjs --check` exit `0` |
| **TypeScript / ESLint / Prisma / Build** | **PASS** | `npm run typecheck` (`0` errors), `npm run lint` (`0` errors), `prisma validate` + `migrate status` (`27/27`, `0` new migrations), `node scripts/run-isolated.cjs npm run build` PASS |
| **Real Shopify-Hosted OTP Login** | **NOT RUN** | Requires separately authorized isolated Shopify dev store |
| **Real Shopify Live Checkout & B2B Approval** | **NOT RUN** | Requires separately authorized isolated Shopify Plus dev store |

---

## 7. Remaining Production Security Blockers & Phase 07 Requirements

Preserved outstanding production blockers (ZERO production changes applied in Phase 06):
1. Production `vercel.json` CDN cache override on `/api/config`.
2. Four overly permissive production Supabase Storage (`b2b-uploads`) policies.
3. Dedicated production `APPROVEFY_ENCRYPTION_KEY` configuration.
4. Real non-production Supabase RLS integration tests.
5. `44` reported dependency advisories (`1` critical, `33` high).
6. Unverified Supabase PITR retention.
7. Real Shopify B2B approval integration tests (isolated Plus dev store).
8. Real native checkout validation integration tests (isolated Plus dev store).
9. Real Shopify-hosted customer authentication / OTP tests (isolated dev store).

**Safe Rollback:** Revert Phase 06 commits/files on `feature/approvefy-v2` and re-run `npm run build:storefront`. Zero DB migrations were added (`27/27` unchanged), so no DB rollback is needed.

**Exact Phase 07 Requirements (Pending Explicit Owner Authorization):**
1. Provision/authorize an isolated Shopify Plus B2B development store and run real live Shopify OTP sign-in, real B2B company approval/revocation, and real native WASM checkout validation tests.
2. Run real non-production Supabase PostgREST + Storage RLS integration tests.
3. Execute controlled dependency remediation PRs for the 44 advisories.
4. Execute the separate urgent production security containment release when explicitly authorized by the owner.
