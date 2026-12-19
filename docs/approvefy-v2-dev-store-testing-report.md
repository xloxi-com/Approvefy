# Approvefy V2 — Isolated Live Development Store Testing Report

**Date:** 2026-12-04  
**Branch:** `feature/approvefy-v2` (V2 worktree: `d:\Code Project\shopify apps\Approvefy\Approvefy\b2b-customer-valid`)  
**Preserved Hotfix Worktree:** `hotfix/approvefy-production-security` (`D:\Code Project\shopify apps\Approvefy\Approvefy\_approvefy-hotfix-worktree`, untouched)  
**Shopify API Version:** `2026-10`  
**Production Deployment / Git Push Performed:** `NO` / `NO`

---

## 1. Production Protection Verification

All Phase 08B production deployment activities were **STOPPED** per owner decision. Zero production resources were modified:

| Protected Production Resource | Status | Verification |
|---|---|---|
| Published Approvefy Shopify App (`d915bdc3b1b08393f68636970989c5e8`) | **UNCHANGED** | `shopify.app.toml` untouched; no `shopify app deploy` / `release` executed |
| `approvefy.vercel.app` & Vercel Production | **UNCHANGED** | No `vercel deploy` or `vercel --prod` executed |
| Production Supabase Database & Storage | **UNCHANGED** | Local staging PG `17.9` (`127.0.0.1:55433/approvefy_v2_staging`) and local private Storage only |
| Production `.env` | **UNCHANGED** | Never modified; isolated dev runner scrubs all production env vars via `buildIsolatedEnv` |
| GitHub `main` Branch & Remotes | **UNCHANGED** | No `git push` or `git merge` executed |

---

## 2. Isolated Development Environment & Safe Preview Runner

### 2.1 Local Staging Database & Storage
- **PostgreSQL:** `17.9` running at `127.0.0.1:55433`
- **Databases:** `approvefy_v2_staging` (`27/27` migrations applied) and `approvefy_v2_shadow`
- **Local Private Storage:** `D:\Code Project\shopify apps\Approvefy\Approvefy\_approvefy-v2-staging\storage`
- **Dev Encryption Key & Recovery Token:** Generated off-repo in `D:\Code Project\shopify apps\Approvefy\Approvefy\_approvefy-v2-staging\` (never committed, separate from production)
- **Outbound Email:** Disabled by default in dev runner (`APPROVEFY_DISABLE_OUTBOUND_EMAIL=1`) so test registrations never send live emails

### 2.2 Isolated Shopify CLI Preview Runner (`scripts/staging/run-shopify-dev-isolated.cjs`)
- Uses `buildIsolatedEnv` from `scripts/staging/staging-env.cjs` to scrub all production credentials (`DATABASE_URL`, `DIRECT_URL`, `SUPABASE_*`, `SHOPIFY_API_KEY`, `SHOPIFY_API_SECRET`, `APPROVEFY_ENCRYPTION_KEY`, SMTP creds) before launching child processes.
- **Fail-closed safety checks verified:**
  1. Refuses to start if `shopify.app.staging-dev.toml` still contains `REPLACE_WITH_DEDICATED_DEV_APP_CLIENT_ID` (tested & verified).
  2. Refuses to start if `client_id` matches the published production app (`d915bdc3b1b08393f68636970989c5e8`).
  3. Refuses to start if `--store` matches any production or blocked host.
  4. Sets `SHOPIFY_CLI_NO_UPDATE_CHECK=1`, `APPROVEFY_DEV_ENV=local`, and `APPROVEFY_DISABLE_OUTBOUND_EMAIL=1`.

### 2.3 Owner Steps Required to Link `Approvefy V2 Dev` & Launch Live Preview
`shopify.app.staging-dev.toml` is **not yet linked** to a real Shopify development app (`client_id = "REPLACE_WITH_DEDICATED_DEV_APP_CLIENT_ID"`), and Shopify CLI requires interactive browser OAuth + Dev Dashboard selection.

1. **Create Separate Development App (`Approvefy V2 Dev`):**
   - Open [Shopify Dev Dashboard](https://dev.shopify.com) -> **Apps** -> **Create app** -> name it **`Approvefy V2 Dev`**.
   - **NEVER** select the existing published **Approvefy** app (`d915bdc3b1b08393f68636970989c5e8`).
2. **Verify or Create a B2B-Capable Development Store:**
   - Ensure the development store has **Shopify Plus / B2B** enabled so it supports:
     - Shopify Companies, Company Locations, Company Contacts, and Ordering Roles
     - New Customer Accounts (Shopify-hosted OTP)
     - Native Cart & Checkout Validation Functions
   - Use **synthetic test customers, companies, and products only**.
3. **Link `shopify.app.staging-dev.toml` (Interactive Shopify Login):**
   ```powershell
   $env:SHOPIFY_CLI_NO_UPDATE_CHECK="1"
   shopify app config link --config=staging-dev
   ```
   - Select **`Approvefy V2 Dev`** when prompted.
   - Verify `shopify.app.staging-dev.toml` now has the new dev `client_id` (NOT `d915bdc3b1b08393f68636970989c5e8`).
4. **Start the Isolated Development Preview:**
   ```powershell
   node scripts/staging/run-shopify-dev-isolated.cjs --store=<your-verified-dev-store>.myshopify.com
   ```
   - Shopify CLI will establish the dev tunnel, preview the Theme App Extension (`extensions/registration-form`) and Rust/WASM Checkout Validation Function (`extensions/checkout-validation`), and print the local dev URL + Shopify preview URL.

---

## 3. Durable Approval Recovery Implementation (Section 11)

Completed on `feature/approvefy-v2` without adding any production Vercel Cron jobs:

- **Bounded, Tenant-Safe, Idempotent Worker (`app/lib/b2b-grant-outbox-worker.server.ts`):**
  - `runPendingCheckoutGrantRecoveryBatch`: queries `Registration` scoped strictly by `{ shop, approvalState: "grant_sync_pending" }`, clamps `maxBatchSize` to `1..25` (default `10`), and delegates each candidate to `syncPendingCheckoutGrantOutbox`.
  - Enforces concurrency leases (active leases skipped cleanly), idempotent retries, zero duplicate notifications, and `revocationRevision` tombstone protection (cannot resurrect a revoked customer's grant).
  - `verifyDevRecoveryRequestAuth`: fail-closed authorization requiring `APPROVEFY_DEV_ENV === "local"` AND timing-safe `APPROVEFY_DEV_RECOVERY_TOKEN` (>= 16 chars) via `Authorization: Bearer <token>` or `X-Approvefy-Dev-Recovery-Token`.
- **Development-Only Recovery Endpoint (`app/routes/api.dev.recover-grants.tsx`):**
  - `POST /api/dev/recover-grants` returns `404` outside `APPROVEFY_DEV_ENV === "local"`, `401/403` on missing/invalid token, loads the shop's offline Shopify Admin client via `unauthenticated.admin(shop)`, runs the bounded batch recovery, and returns structured counts (`attempted`, `synced`, `skippedLeaseActive`, `skippedIneligible`, `failed`, per-record `results`).
- **Admin Manual Retry UI (`app/routes/app.customers.$id.tsx`):**
  - Added `intent === "retryGrantSync"` action calling `syncPendingCheckoutGrantOutbox`.
  - Renders a Polaris Web Component `<s-button>` (**"Retry checkout grant sync"**) on customer detail pages whenever `approvalState === "grant_sync_pending"`.
- **Regression Tests (`tests/security/phase08-durable-grant-recovery.test.mjs` — `3/3 PASS`):**
  1. `verifyDevRecoveryRequestAuth` fails closed outside local dev and rejects bad tokens.
  2. Bounded batch recovery, tenant isolation, concurrency lease skipping, simulated process-restart recovery, and idempotent zero-duplicate notifications.
  3. Stale grant recovery cannot resurrect a revoked customer grant (`revocationRevision` tombstone).

### Production Scheduler Recommendations (Design Only — NOT Configured or Deployed)
1. **Before configuring any production scheduler:** Confirm the Vercel team plan tier for `filmsaji-5568s-projects` (Hobby plan restricts legacy Cron Jobs to once/day; Pro supports per-minute schedules).
2. **Recommended Production Architecture:**
   - Dedicated production worker route (e.g., `POST /api/internal/recover-grants`) authenticated with timing-safe `Authorization: Bearer ${process.env.CRON_SECRET}` (separate from dev route).
   - Bounded per-invocation budget (e.g., max 5 shops × 10 registrations per tick, 20s soft timeout) to stay well within serverless execution limits.
   - Multi-tenant cursor/fairness ordering (`ORDER BY updatedAt ASC`) so one shop with a Shopify outage cannot starve other shops.
   - Structured metrics/alerting on `failed > 0` or `grant_sync_pending` age > 15 minutes.
   - Keep Admin manual retry button (`retryGrantSync`) as the immediate merchant escape hatch.

---

## 4. Remaining Feature Verification (Section 12)

Audited `app/routes/app.settings.tsx`, `app/routes/api.config.tsx`, `extensions-src/registration-form/guest-checkout-guard.js`, and `extensions/checkout-validation/`:

| Feature | Current Status | Findings & Security Note | Proposed Implementation Scope (Not Yet Implemented) |
|---|---|---|---|
| **Login to See Price** | **NOT IMPLEMENTED** | No `loginToSeePrice` / `hidePrice` toggle exists in `AppSettings`, `api.config.tsx`, or the Theme App Extension. **Important Security Limitation:** Theme-level price hiding is **cosmetic UX only** — prices remain exposed in Shopify HTML, `/products/<handle>.js`, Predictive Search JSON, and Storefront API. **Confidential B2B pricing security requires Shopify Plus B2B Catalogs & Price Lists** attached to Company Locations. | 1. Add opt-in `hidePricesForGuests` / `hidePricesForUnapproved` setting in `AppSettings` (with explicit Admin notice that theme hiding is cosmetic UX only).<br>2. Expose boolean + customizable CTA copy in `api.config.tsx`.<br>3. Add theme-compatible CSS/DOM masking + Login/Register CTA in Theme App Extension (`registration-form-embed.liquid`).<br>4. Document Shopify Plus B2B Catalogs for true confidential pricing. |
| **Login-based Add to Cart Visibility** | **PARTIAL (Interception Only)** | `extensions-src/registration-form/guest-checkout-guard.js` intercepts `/cart/add` submissions/fetches when guest checkout guard is active, but there is **no dedicated setting or visibility controller** to hide Add to Cart buttons visually and replace them with a Login/Register CTA. | 1. Add `hideAddToCartMode` (`off` / `guests` / `unapproved`) + replacement CTA text/link in `AppSettings`.<br>2. Add selector-safe visibility controller in Theme App Extension that hides Add to Cart / Buy Now buttons and renders an accessible Login/Register CTA without breaking Theme Editor previews. |
| **Approved-Customer-Only Purchasing** | **IMPLEMENTED (Server-Side Authoritative)** | Enforced server-side by the native Rust/WASM Shopify Checkout Validation Function (`extensions/checkout-validation`, API `2026-10`) in `LEGACY_TAG` and `STRICT_B2B` modes, paired with storefront UX guard (`guest-checkout-guard.js`). | Ready for live verification on `Approvefy V2 Dev` + B2B development store across `OFF`, `LEGACY_TAG`, and `STRICT_B2B` modes. |

---

## 5. Automated Verification Results & Bugs Fixed

### Bugs Found & Fixed During Local Verification & Live Dev Store Testing
1. **Corrupted local `node_modules/@vercel/react-router` directory:** Missing `package.json` / `vite.js` caused `react-router typegen` to fail with `Cannot find package '@vercel/react-router/vite'`. Repaired locally via `npm install --no-save @vercel/react-router@1.3.0`; `npm run typecheck` and `npm run build` now pass cleanly.
2. **Type mismatch in new durable recovery worker (`AuditActorType`):** `"system_reconcile"` was not in `AuditActorType` (`"merchant_admin" | "auto_approval" | "webhook" | "system"`). Updated `app/lib/b2b-grant-outbox-worker.server.ts` and `app/routes/api.dev.recover-grants.tsx` to `"system"`.
3. **Settings & Admin POST `500 — Something went wrong — Bad Request` on Shopify CLI Dev Tunnel (`react-router.config.ts`):** React Router `7.18.7` (`singleFetchAction` -> `throwIfPotentialCSRFAttack`) rejected forwarded `POST` actions arriving via Shopify CLI's Cloudflare HTTPS tunnel (`Origin: https://<active-tunnel>.trycloudflare.com` vs `request.url: http://localhost:8099`) with `SanitizedError("Bad Request")`, rendered by `AppErrorPage` as `500 — Something went wrong — Bad Request`. Fixed by allowlisting **only** the exact active tunnel host derived from `SHOPIFY_APP_URL` (excluding known production hosts, with **no** `*.trycloudflare.com` wildcard) plus `localhost:<PORT>` / `127.0.0.1:<PORT>`, **strictly when `APPROVEFY_DEV_ENV === "local"`** (production keeps strict default same-origin CSRF). Verified live against `http://localhost:8099/app/settings.data`: foreign `https://attacker-random.trycloudflare.com` is rejected with `400 Bad Request`, while the exact active tunnel origin (`SHOPIFY_APP_URL`) and `http://localhost:8099` pass CSRF and reach `authenticate.admin`.
4. **Shopify Admin API `2026-10` `SettingsShopMeta` schema error (`app/routes/app.settings.tsx:372`):** `shop { brand { logo { image { url } } } }` threw `GraphqlQueryError: Field 'brand' doesn't exist on type 'Shop'` on `test-kqnmlfaz.myshopify.com` (`2026-10`). Removed the removed `brand` field; verified `SettingsShopMeta` passes cleanly on `2026-10`.
5. **Shopify Admin API `2026-10` `CheckoutGuard` metafield definition error (`app/lib/checkout-guard-metafield.server.ts:47,103`):** `ensureCheckoutGuardDefinition(admin, "APP", ...)` threw `GraphqlQueryError: Value does not exist in MetafieldOwnerType enum` on `test-kqnmlfaz.myshopify.com` (`2026-10`). Removed the invalid `"APP"` `metafieldDefinitionCreate` call while preserving `SHOP` definition creation and both `AppInstallation` (`$app:approvefy`) + `Shop` (`approvefy`) `metafieldsSet` writes.
6. **Form Builder live preview: Phone country selector unstyled (`app/components/FormBuilderLivePreviewField.tsx`, `PreviewPhone`):** The preview rendered storefront classes (`custom-phone-country-trigger`, `custom-dropdown-chevron`, `custom-phone-country-list`) whose layout lives only in `extensions/registration-form/assets/registration-form.css` and `#custom-registration-form`-scoped theme CSS. Neither applies to the admin preview (`#fb-preview-form`), so the chevron rendered at full size, the flag was unsized, the wrapper stacked instead of flexing, and the country list rendered inline. Fixed with a preview-only `PREVIEW_PHONE_CSS` block scoped to `.approvefy-preview-phone`. Regression tests: `tests/security/phase08-preview-phone-layout.test.mjs` (4/4). Visual confirmation in the dev store is pending owner reload.
8. **Horizon post-login redirect ignored merchant destination:** Native `<shopify-account>` used default `/customer_authentication/login` without `return_to`, so OTP / Sign in with Shop landed on hosted Profile instead of Settings `postLoginRedirectPath` (`/pages/customer-registration`). Fixed by setting the official light-DOM `sign-in-url` with sanitized relative `return_to` (no shadow DOM). See `docs/approvefy-v2-post-login-redirect-verification.md`.
7. **Protected Customer Data (PCD) approval failure (`approveCompanyRegistration` → `V2CustomersByEmail` / related Customer reads):** Live probe on `test-kqnmlfaz.myshopify.com` (API `2026-10`) confirmed `read_customers`/`write_customers` scopes are granted, Customer object Level-1 access works, **name fields are readable**, but **`Customer.email` / `phone` Level-2 fields are denied** (`This app is not approved to use the email field`). The B2B engine selected `email` in customer lookup/snapshot/contact queries and `assertNoTopLevelErrors` treated PCD field redaction as fatal → `PROTECTED_CUSTOMER_DATA` / `permanent_failure` (retry blocked). Fixed by removing unnecessary `email` selections, ignoring non-fatal PCD field-redaction errors, adding `customerCreate` phone/name → email-only fallbacks, making PCD failures `recoverable_failure` (retryable), and email-taken lookup retry against search-index lag. Registration `cmx9m4fp6001suxqcw8ahgnc3` reset locally to `recoverable_failure` for owner retry. Dev Dashboard Level-2 email/phone grant still recommended for full profile sync.

### Automated Test & Build Results (`feature/approvefy-v2`)
- **Application Tests (`npm test`):** `192/192 PASS` (`0` failed, `0` skipped — includes prior Phase 08 suites plus `4/4` Form Builder phone preview layout tests and `4/4` PCD customer-approval regression tests)
- **Rust Unit Tests (`cargo test --manifest-path extensions/checkout-validation/Cargo.toml`):** `6/6 PASS`
- **TypeScript & Route Typegen (`npm run typecheck`):** `PASS` (`0` errors)
- **Production Bundle Build (`npm run build`):** `PASS` (client + SSR bundle)
- **Basic Store Capability Check (`test-kqnmlfaz.myshopify.com`):** `inspectCheckoutValidationReadiness` verified live: `planDisplayName: "Basic"`, `isPlus: false`, `customerAccountsVersion: "new"`, `hasRequiredScopes: true`, `functionInstalled: true`, `strictB2bSupported: false`, `legacyTagSupported: true` (zero exceptions).

---

## 6. Live Development Store Manual Testing Checklist (Sections 7–10)

Once you link `Approvefy V2 Dev` and launch `node scripts/staging/run-shopify-dev-isolated.cjs --store=<dev-store>.myshopify.com`, verify:

- **Section 7 (Admin Features):** App install -> OAuth -> Embedded Admin -> Dashboard -> Registration list -> Customer details (including Retry checkout grant sync button) -> Form builder -> Custom fields -> Multiple forms -> Company registration forms -> Multi-step forms -> Appearance -> Translations -> Email templates -> Safe SMTP test -> Test billing -> Analytics -> Settings -> Checkout Protection -> Desktop & mobile responsiveness.
- **Section 8 (Storefront Features):** Theme App Extension install -> App Embed ON -> Custom registration page -> Login & Register tabs -> Standard / Company / Multi-step registration -> Required field validation -> File upload & authenticated download -> Official Shopify-hosted OTP login (Approvefy never collects OTP/passwords) -> Customer account nav -> Safe return URLs -> Pending / Rejected / Approved status cards -> Mobile & Theme Editor compatibility.
- **Section 9 (Real B2B Company Approval):** Synthetic company registration -> Admin approval -> Customer + Company + Company Location + Company Contact + Ordering permissions verified -> Durable DB commit -> Checkout grant sync -> Final verified status -> Mock/captured notification -> Auto-approval, rejection, revocation, retry, and duplicate company prevention.
- **Section 10 (Native Checkout Protection):** Test `OFF`, `LEGACY_TAG`, and `STRICT_B2B` modes using Shopify Bogus Gateway / test checkout (never real paid orders).
- **Section 11 (Live Durable Recovery):** Simulate a `grant_sync_pending` registration -> trigger `POST /api/dev/recover-grants` with `APPROVEFY_DEV_RECOVERY_TOKEN` AND test Admin **"Retry checkout grant sync"** button -> restart local dev server -> verify idempotent recovery with zero duplicate notifications and zero stale grant resurrection.
