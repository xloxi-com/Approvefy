# Approvefy V2 — Complete Form Elements Field Mapping Audit

> **Branch:** `feature/approvefy-v2` (isolated V2 tree only)  
> **Date:** 2026-12-08  
> **Shopify Admin GraphQL:** schema inspected via Shopify Dev MCP (`CustomerInput`, `CompanyInput`, `MailingAddressInput`, `companyLocationTaxSettingsUpdate`) — API surface aligned with **2026-04 / 2026-10**  
> **Safety:** No production deploy, no production DB changes, no credential rotation, no commit/push/merge, no GUI automation

---

## Executive summary

Full Form Elements → Add field inventory was audited against native Shopify destinations, metafield mapping, Protected Customer Data badges, newsletter consent, secure file upload, and Admin mapping UI.

### Defects fixed this pass (V2 only)

| ID | Defect | Fix |
|---|---|---|
| M1 | Phone (and other PCD fields) could miss Protected badge vs default-only set | Shared `protected-customer-data-fields.ts`; Form Builder uses `isProtectedCustomerDataFieldType` |
| M2 | Approval marketing sync could push `UNSUBSCRIBED` for unchecked newsletter boxes | `explicit_opt_in_only` default on approval; Admin Save uses `full_sync` |
| M3 | WhatsApp tag removal on unchecked approval path | Approval only **adds** WhatsApp tag on opt-in; never removes on approval |
| M4 | `customerCreate` sent invalid `CustomerInput.addresses` (field removed from schema) | Removed create-time addresses; sync via `customerAddressCreate/Update` after create |
| M5 | `MailingAddressInput` was given legacy `province` / free-text as `provinceCode` | Only short `provinceCode` (≤3); free-text province omitted |
| M6 | Export/notes could surface password-like customData keys | `isInternalRegistrationCustomDataKey` treats password* as internal |
| M7 | B2B unit harness stubbed CTI/metafield helpers as non-functions (noisy warnings) | Defensive `typeof` guards; keep list uses `company-tax-information.server` |

### Not claimed

- **No live Shopify write/read-back** was performed in this pass. Rows marked PASS are **STATIC / SCHEMA / MOCK** only.
- Production hotfix branch remains untouched for release.

---

## Verification legend

| Result | Meaning |
|---|---|
| **PASS** | Code path + automated/static contract verified |
| **FAIL** | Confirmed defect (should be fixed or explicitly residual) |
| **BLOCKED** | Cannot verify without owner action / live store / external dependency |
| **NOT VERIFIED** | No live Shopify evidence in this pass |

---

## 1. Field inventory (Add field registry)

Canonical registry: `EN_FIELD` / `getFieldTypeOptions()` in `app/lib/form-builder-admin-ui-i18n.ts`.

| Field | Type key | In registry |
|---|---|---|
| Company Name | `company` | Yes |
| Company ID | `company_id` | Yes |
| Company Tax Information | `company_tax_information` | Yes |
| Tax ID | `tax_id` | Yes |
| First Name | `first_name` | Yes |
| Last Name | `last_name` | Yes |
| Email | `email` | Yes |
| Phone | `phone` | Yes |
| Address | `address` | Yes |
| City | `city` | Yes |
| State / Province | `state` | Yes |
| Zip / Postal Code | `zip_code` | Yes |
| Country | `country` | Yes |
| Text | `text` | Yes |
| Text Area | `textarea` | Yes |
| Number | `number` | Yes |
| Date | `date` | Yes |
| URL | `url` | Yes |
| Dropdown | `dropdown` | Yes |
| Multiple Checkbox | `checkbox` | Yes |
| Radio | `radio` | Yes |
| File Upload | `file_upload` | Yes |
| Subscribe to newsletter | `newsletter` | Yes |
| Heading | `heading` | Yes |
| Password | `password` | Yes (Classic accounts only in UI) |

Regression: `tests/security/phase19-complete-form-field-mapping.test.mjs` — **PASS**

---

## 2. Native Shopify mapping (SCHEMA)

Validated via MCP `graphql_schema`:

| Shopify type / mutation | Relevant fields | Status |
|---|---|---|
| `CustomerInput` | `firstName`, `lastName`, `email`, `phone`, marketing consent, tags, metafields — **no `addresses`** | Confirmed |
| `MailingAddressInput` | `address1`, `city`, `zip`, `company`, `phone`, `countryCode`, `provinceCode` — **no `province`/`country`** | Confirmed |
| `CompanyInput` | `name`, `externalId`, `note`, `customerSince` | Confirmed |
| `companyLocationTaxSettingsUpdate` | `taxExempt`, `taxRegistrationId`, exemptions | Confirmed |
| `CustomerEmailMarketingConsentInput` | `marketingState`, `marketingOptInLevel`, `consentUpdatedAt` | Confirmed |

Tax registration number **does not** imply `taxExempt`. Exemption maps only from merchant B2B tax setting (`dont_collect_tax` → `taxExempt: true`).

Phone normalization: `ensureE164RegistrationPhone` / registration phone helpers (**PASS** STATIC).

Non-B2B stores: company/tax values retained in notes + optional customer metafields; Company API not attempted without B2B capability (**PASS** STATIC / existing engine).

---

## 3. Custom metafield mapping

| Approvefy type | Compatible Shopify metafield types | Eligible |
|---|---|---|
| `text` | `single_line_text_field` (+ limited others) | Yes |
| `textarea` | `multi_line_text_field` | Yes |
| `number` | `number_integer`, `number_decimal` | Yes |
| `date` | `date` | Yes |
| `url` | `url` | Yes |
| `dropdown` / `radio` | `single_line_text_field`, `boolean` | Yes |
| `checkbox` | `list.single_line_text_field` | Yes |
| `file_upload` | — | **Excluded** (private Approvefy storage) |
| `password` / `heading` / `newsletter` / `company_tax_information` | — | **Excluded** |

Owners: `CUSTOMER` \| `COMPANY` \| `COMPANY_LOCATION` \| Approvefy-only (mapping disabled).  
Reserved namespaces/keys blocked. No auto-create of unrelated merchant definitions.

Conditional hidden fields: skipped with `CONDITIONAL_HIDDEN` in metafield sync (**PASS** STATIC).

---

## 4. Protected customer data

| Field | Protected badge | Notes |
|---|---|---|
| First Name | Yes | Level-1 name |
| Last Name | Yes | Level-1 name |
| Email | Yes | Contact |
| Phone | Yes | Must not show as unprotected — **fixed** |
| Address / City / State / Zip / Country | Yes | Address PCD |
| Custom text / etc. | No | Unless merchant collects PCD in free text (merchant responsibility) |

Missing PCD permissions: create retries email/tags-only; registration retained; sync not falsely marked successful for omitted PCD fields (**PASS** STATIC / existing approval paths).

---

## 5. Newsletter consent

| Rule | Status |
|---|---|
| Explicit opt-in only on approval | **PASS** (`explicit_opt_in_only`) |
| Unchecked by default on storefront | **PASS** (no `checked` on newsletter inputs) |
| Never auto-subscribe on approval for unchecked | **PASS** |
| Do not overwrite existing consent with UNSUBSCRIBED on approval | **PASS** |
| Admin Save may full-sync subscribe/unsubscribe | **PASS** (`mode: "full_sync"`) |

---

## 6. Secure file upload

| Lifecycle step | Status |
|---|---|
| Storefront upload | PASS (STATIC / existing secure upload suite) |
| Server validation | PASS |
| Private storage | PASS (V2 + production hotfix path; this audit did not touch prod storage) |
| Registration association | PASS |
| Authenticated Admin View/Download | PASS (download route / tenant check — STATIC) |
| `storage://` references | PASS |
| Never map to Shopify Files / public URLs | PASS |
| Production storage/credentials modified | **Not done** (forbidden) |

---

## 7. Field-by-field matrix

Format: **Field | Storefront | Validation | Database | Shopify Destination | Approval Sync | Test Result**

| Field | Storefront | Validation | Database | Shopify Destination | Approval Sync | Test Result |
|---|---|---|---|---|---|---|
| Company Name | PASS | PASS | `Registration.company` / customData | Customer address `company`; B2B `Company.name` | PASS STATIC | **PASS** |
| Company ID | PASS | PASS | `customData.companyId` | B2B `Company.externalId`; else notes/MF | PASS STATIC | **PASS** |
| Company Tax Information | PASS | PASS | CTI keys + address | Location taxRegistrationId + address + optional company MF; never auto-exempt | PASS STATIC | **PASS** |
| Tax ID | PASS | PASS | `customData.taxId` | B2B `taxRegistrationId`; else notes/MF | PASS STATIC | **PASS** |
| First Name | PASS | PASS | `Registration.firstName` | `Customer.firstName` | PASS STATIC | **PASS** / LIVE **NOT VERIFIED** |
| Last Name | PASS | PASS | `Registration.lastName` | `Customer.lastName` | PASS STATIC | **PASS** / LIVE **NOT VERIFIED** |
| Email | PASS | PASS | `Registration.email` | `Customer.email` | PASS STATIC | **PASS** / LIVE **NOT VERIFIED** |
| Phone | PASS | E.164 | `Registration.phone` | `Customer.phone` + address phone | PASS STATIC | **PASS** / LIVE **NOT VERIFIED** |
| Address | PASS | PASS | customData | `address1` via post-create address mutations | PASS STATIC (M4/M5) | **PASS** |
| City | PASS | PASS | customData | `city` | PASS STATIC | **PASS** |
| State | PASS | PASS | customData | `provinceCode` (short codes) | PASS STATIC (M5) | **PASS** |
| Zip | PASS | PASS | customData | `zip` | PASS STATIC | **PASS** |
| Country | PASS | PASS | customData | `countryCode` | PASS STATIC | **PASS** |
| Text / Text Area / Number / Date / URL | PASS | PASS | customData | Optional metafield or Approvefy-only | PASS STATIC | **PASS** |
| Dropdown / Checkbox / Radio | PASS | PASS | customData | Optional metafield | PASS STATIC | **PASS** |
| File Upload | PASS | PASS | private refs | Approvefy only | N/A Shopify Files | **PASS** |
| Newsletter | PASS | opt-in | consent customData | Marketing consent APIs (opt-in only) | PASS (M2/M3) | **PASS** |
| Heading | PASS | N/A | presentation | Never customer data / MF | N/A | **PASS** |
| Password | Classic only | gated | never exported; hash cleared | Activation URL / Shopify auth only | PASS | **PASS** |

Hidden conditional fields → no metafield write: **PASS**.  
Presentation-only heading: **PASS**.  
Password never in export/logs/metafields: **PASS** (M6).

---

## 8. Admin mapping UI

- Native destinations shown as read-only copy via `getNativeShopifyDestinationDescription`.
- Metafield editor: Customer / Company / Company Location / Approvefy-only; B2B owners gated on capability.
- Compact Form Elements layout preserved (Polaris web components).
- Merchant configs / translations preserved (no destructive migration).

---

## 9. Automated testing

| Suite | Result |
|---|---|
| `phase19-complete-form-field-mapping.test.mjs` | **PASS** (11) |
| `dev-safety-guards.test.mjs` | **PASS** (after SUPABASE_SECRET_KEY fixture fix) |
| `npm test` (full) | **1193 pass / 10 fail** on prior run; remaining fails are Phase 17 **policy owner-placeholder** asserts (`docs/policies/*`) — **BLOCKED** on owner legal fill, unrelated to field mapping |
| Rust `checkout-validation` | **PASS** (7/7) |
| `npm run typecheck` | **PASS** |
| `npm run lint` | **PASS** |
| `npm run check:i18n` | **PASS** |
| `npm run build:storefront` | **PASS** |
| `npm run build` | **PASS** |

Cross-tenant isolation / approval idempotency: covered by existing Phase 04/07 suites (**PASS** STATIC).  
Live B2B vs basic store contracts: **NOT VERIFIED** live this pass.

---

## 10. Residual / follow-ups (non-blocking for this audit)

1. Live Shopify read-back on isolated staging store (owner-authorized) for PCD Level-2 phone/email.
2. Optional province-name → `provinceCode` resolver for free-text state fields.
3. Owner completion of `docs/policies/*` placeholders (unrelated mapping; blocks Phase 17 policy tests).
4. Customer GraphQL deprecation path toward `defaultEmailAddress` / `defaultPhoneNumber` (informational; mutations still valid).

---

## Strict restrictions checklist

| Restriction | Honored |
|---|---|
| V2 / isolated staging only | Yes |
| Production hotfix left live | Yes |
| No production deploy / DB / Vercel / key rotate | Yes |
| No public storage restoration | Yes |
| No Shopify app release | Yes |
| No commit / push / merge | Yes |
| No GUI / Computer Use / CDP | Yes |
