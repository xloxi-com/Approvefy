# Approvefy V2 — Translation & Localization Coverage Report

> **Date:** 2026-12-05 (final completion pass)  
> **Branch:** `feature/approvefy-v2`  
> **Store:** `test-kqnmlfaz.myshopify.com` (isolated preview only)  
> **No production deploy / push / merge**

## Supported languages

Core packs: **en, fr, de, es, it, nl, pl, pt** (8).

Merchants may add custom language codes (e.g. Sinhala `si`); missing pack strings fall back to English safely.

## Architecture

| Surface | Source | Language source |
|---|---|---|
| Storefront form / popup / approval / validation | `app/lib/translations.server.ts` + merchant `formTranslations` | Customer / Markets locale (**independent of Admin UI**) |
| Admin chrome (all app routes) | `admin-ui-i18n` + surface packs via `useAdminUi*` | Shopify Admin `locale` query → optional `themeSettings.adminUiLanguage` → `Accept-Language` → `en` (`admin-locale.server.ts`) |
| Settings Store / Approval / Checkout / Nav | `settings-*-i18n` + `settings-chrome-i18n` | Same Admin locale (decoupled from storefront `defaultLanguage`) |
| Language settings values | Merchant `defaultLanguage` / `languageOptions` / `formTranslations` | Storefront-facing only |
| Email template chrome | `email-customizer-ui-i18n`, `smtp-setup-ui-i18n` | Admin locale |
| Email template **content** | `email-v2/email-translations.ts` under CAS | Per email-language pack; DeepL optional; merchant customs never overwritten |
| Native checkout validation messages | Merchant metafields on `$app:approvefy` / `checkout_validation_config` | Single merchant-edited strings (Function has **no** locale packs) |
| Shopify-hosted OTP / account auth | Shopify platform | Not app-controlled |

### Admin vs storefront independence

1. Prefer Shopify Admin staff locale (`?locale=` / `?lang=` injected on embedded GETs).
2. Optional merchant override: `AppSettings.themeSettings.adminUiLanguage` (core language code).
3. Else `Accept-Language`, else English.
4. Storefront `defaultLanguage` / Markets / form locale **do not** drive Admin chrome.

## Translation coverage matrix (EN keys × 8 langs)

Audit: `node scripts/audit-admin-i18n-completeness.mjs` → **Total prose gaps (fr..pt): 0**

| Pack | EN keys | fr | de | es | it | nl | pl | pt | Prose gaps |
|---|---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|---:|
| Storefront `DEFAULT_TRANSLATIONS_*` | **113** | 113 | 113 | 113 | 113 | 113 | 113 | 113 | 0 |
| `admin-ui-i18n` | 214 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | 0 |
| `settings-ui-i18n` (Store) | 59 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | 0 |
| `settings-approval-ui-i18n` | 39 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | 0 |
| `settings-checkout-ui-i18n` | 67 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | 0 |
| `settings-nav-ui-i18n` | 9 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | 0 |
| `settings-app-nav-ui-i18n` | 5 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | 0 |
| `settings-chrome-i18n` | (chrome) | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | 0 |
| `home-admin-ui-i18n` | 47 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | 0 |
| `customers-admin-ui-i18n` | 111 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | 0 |
| `customer-detail-admin-ui-i18n` | 74 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | 0 |
| `customer-action-ui-i18n` | 23 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | 0 |
| `form-builder-admin-ui-i18n` | 74 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | 0 |
| `form-config-ui-i18n` | 55 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | 0 |
| `pricing-ui-i18n` | 20 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | 0 |
| `pricing-tier-content-i18n` | 60 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | 0 |
| `email-customizer-ui-i18n` | 79 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | 0 |
| `smtp-setup-ui-i18n` | 15 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | 0 |

Identical-to-EN leftovers are allowlisted cognates / tokens (Email, SMTP, CSV, HTML, DeepL, date-format examples, plan product names Basic/Standard/Premium).

## Surface coverage

### Customers / customer details
- List metrics, filters, bulk actions, modals, toasts via `customers-admin-ui-i18n` + `customer-action-ui-i18n` (`errorKey` / `noticeKey`).
- Detail page chrome via `customer-detail-admin-ui-i18n`.
- Unmapped raw Shopify/API diagnostics remain English (platform text).

### Form Builder / Form Config
- Field types, date formats, section chrome, empty/error states, modals via `form-builder-admin-ui-i18n` / `form-config-ui-i18n`.
- Stored field IDs / translation keys unchanged.

### Email SMTP + template editor
- SMTP instructional copy: `smtp-setup-ui-i18n`.
- Customizer chrome (sections, DeepL, gallery/reset modals, save bar): `email-customizer-ui-i18n`.
- Merchant-stored template bodies / subjects **not** overwritten.

### Language settings interface
- Section chrome uses Admin locale strings (`admin-ui` / settings packs).
- Editing still targets storefront `defaultLanguage` + `formTranslations` independently.

### Approval customer message metadata
- `getApprovalCustomerMessageMeta(lang)` localizes labels/help; EN `APPROVAL_CUSTOMER_MESSAGE_META` retained for key inventory.
- Shared storefront keys preserved (`success_message`, `registration_pending_*`, etc.).

### Pricing / Dashboard
- Pricing chrome + tier/compare content localized (`pricing-ui-i18n`, `pricing-tier-content-i18n`). Plan codes / billing IDs unchanged.
- Home/setup via `home-admin-ui-i18n`. Third-party FEATURED_APPS titles left as external App Store names.

### Checkout validation (platform limits)
- **Supported:** Merchant-editable metafield messages for guest / unapproved / strict B2B blocks; Admin editor chrome localized; defaults English until customized.
- **Not supported by Shopify Functions:** Per-locale Function message packs / automatic shopper-locale switching inside the WASM validation Function.
- **Shopify-owned:** Hosted Customer Account OTP / login chrome — not overridden.

## Test count investigation (332 → 329 → 332)

| Observation | Cause | Resolution |
|---|---|---|
| Suite reported **329** (or 330 with skip) under `run-isolated` | `scripts/run-isolated.cjs` scrubs `DATABASE_URL` to a blocked placeholder. `phase08-durable-grant-recovery.test.mjs` previously read that env and collapsed **3 real tests** into **1 skipped stub**. Occasional phase03b PG skip could yield **329**. | Re-point tests at centralized `scripts/staging/setup-local-staging.cjs` (`STAGING_DB_URL`) after isolation scrubbing; **fail closed** (no skip) if not local staging. |
| Safety review (2026-12-06) | Ad-hoc hardcoded staging URL risked drifting from central config / embedding secrets. | Use `staging.STAGING_DB_URL` only; assert hostname `127.0.0.1`, staging port/DB name; reject remote/production hosts; **forbid embedded URL passwords**. No credentials/secrets in the test URL. |
| Security / functional tests | **None removed or silently skipped** in this localization pass. | Three assertion updates only: phase09/10/11 now assert i18n wiring (`getApprovalCustomerMessageMeta`, `ecUi.*`) instead of hardcoded English chrome strings; EN pack strings still asserted. |

## Verification (this pass)

| Check | Result |
|---|---|
| Isolated `node --test tests/**/*.test.mjs` | **332/332 pass, 0 skipped** (phase08 uses centralized staging URL; no secrets; fail-closed) |
| `npm run typecheck` | **PASS** |
| `npm run lint` | **0 errors** (hooks / duplicate-import warnings only) |
| `npm run build:storefront` | **PASS** |
| Isolated `npm run build` | **PASS** |
| Admin i18n completeness audit | **0 prose gaps** |
| Storefront keys preserved | **113/113** × 8 langs |
| Dev store language restore | `AppSettings.defaultLanguage` restored **fr → en** on `test-kqnmlfaz` |
| Preview server | Left running (`run-shopify-dev-isolated` / `test-kqnmlfaz`) |
| Production / push / merge | **None** |

## Intentionally non-localized (documented)

- Shopify Admin shell, Sidekick, billing portal chrome.
- Shopify-hosted OTP / Customer Accounts auth UI.
- Checkout Validation Function messages: single metafield string per mode (no Function i18n API).
- Raw Shopify GraphQL / engine diagnostic strings when not mapped to `errorKey`.
- Brand / product tokens: Approvefy, DeepL, SMTP, CSV, HTML; plan names Basic/Standard/Premium where used as product identifiers.
- Third-party App Store listing titles on Home.
- Merchant-owned email template and form translation **content** (edited values, not chrome).
