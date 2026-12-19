# Approvefy V2 — Complete Form Field → Shopify Mapping Approval Audit

> **Branch / store:** `feature/approvefy-v2` / `test-kqnmlfaz` (isolated local DB only)  
> **API:** Shopify Admin GraphQL **2026-10** (project-pinned)  
> **Date:** 2026-12-08  
> **Scope:** Form Builder → Add field → submit → persist → approval → GraphQL sync → read-back contracts  
> **Safety:** No production changes, no new scopes, no commit/push/deploy, synthetic tests only

---

## Executive summary

End-to-end code-path audit of every Form Builder field type against native Shopify Customer / Company / CompanyLocation destinations and the existing customer metafield mapping architecture.

### Fixes applied this pass

| ID | Defect | Fix |
|---|---|---|
| F1 | Liquid-first snapshot never published `password` because `SECRET_KEY_RE` matched type `"password"` (dead Classic path) | Allow type `"password"` through sanitize; gate on `collectRegistrationPassword` |
| F2 | Snapshot publisher ignored account version (NCA could theoretically publish password if sanitize changed) | Wire `readPersistedCustomerAccountsVersion` + `shouldCollectRegistrationPassword` into snapshot publish |
| F3 | Storefront JS always force-rendered password when present in config | Gate on `customerAuth.collectRegistrationPassword` / Classic-only fail-closed |
| F4 | Form Builder still offered Password under New Customer Accounts | Hide from Add field; critical banner on legacy fields; preserve config |
| F5 | `companyId` / `taxId` silently dropped from `customData` on wholesale/multi_step forms | Persist on all form types for notes + customer metafields (B2B `externalId` / `taxRegistrationId` still company-form only) |
| F6 | Native Shopify destinations not shown on standard fields | Concise destination descriptions in Form Builder |

### Remaining gaps — follow-up status (same day)

| ID | Gap | Status |
|---|---|---|
| G1 | General Company / CompanyLocation metafield destination UX | **FIXED** — owner selector + discovery + sync; gated on `b2bCompaniesAccessible` |
| G2 | `url` field type in Add-field palette | **FIXED** — Admin / preview / Liquid / JS / templates / MF |
| G3 | Live Shopify read-back on `test-kqnmlfaz` | **PARTIAL** — 16 LIVE PASS / 0 FAIL; email SELECT **BLOCKED** (PCD); phone/grants **NOT VERIFIED** — see `docs/approvefy-v2-field-mapping-final-verification.md` |
| G4 | Customer.email / Customer.phone GraphQL deprecation → `defaultEmailAddress` / `defaultPhoneNumber` | **INFORM** — mutations still VALID on 2026-10 |

---

## Verification method legend

| Method | Meaning |
|---|---|
| **SCHEMA** | Validated against Admin GraphQL 2026-10 via Shopify AI Toolkit `validate.mjs` |
| **STATIC** | Source / contract unit tests (mocked / synthetic) |
| **LIVE** | Actual Shopify Admin read-back on isolated store |
| **MOCK** | Tests that assert code contracts without Shopify I/O |

Do **not** treat STATIC/MOCK/SCHEMA as LIVE PASS.

---

## GraphQL 2026-10 validation (SCHEMA)

| Operation | Result | Notes |
|---|---|---|
| `customerCreate` | VALID (inform) | `Customer.email` / `phone` deprecated; prefer `defaultEmailAddress` / `defaultPhoneNumber` later |
| `companyCreate` | VALID | Scopes: `write_customers`, `write_companies` |
| `companyLocationTaxSettingsUpdate` | VALID | Args: `taxExempt`, `taxRegistrationId`, exemptions — **not** nested `taxSettings` input |
| `metafieldsSet` | VALID | Batch ≤25 enforced in sync code |

Project mutations already use the correct tax settings shape (`taxExempt` + `taxRegistrationId`). VAT submission does **not** auto-set `taxExempt: true` — exemption comes from merchant B2B admin tax setting only.

---

## Phase matrix — every Form Builder field

Legend: **PASS** = code path correct + STATIC coverage; **FIXED** = defect corrected this pass; **FAIL** = confirmed gap; **NOT VERIFIED** = no LIVE read-back.

| Field | Type | Submitted value | DB storage | Expected Shopify destination | Actual mapping | GraphQL | Permissions | Read-back | Issue | Fix | Regression | Status |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| First name | `first_name` | string | `Registration.firstName` | Customer.firstName | Native on create/update | `customerCreate` / `customerUpdate` | `write_customers` | NOT VERIFIED | PCD may omit names | — | existing approval tests | PASS (STATIC) |
| Last name | `last_name` | string | `Registration.lastName` | Customer.lastName | Native | same | `write_customers` | NOT VERIFIED | PCD may omit | — | existing | PASS (STATIC) |
| Email | `email` | string | `Registration.email` | Customer.email | Identity key; conflict rules | `customerCreate` + lookup | `write_customers` | NOT VERIFIED | Never blind-merge by email alone | preserved | existing | PASS (STATIC) |
| Phone | `phone` | E.164 | `Registration.phone` | Customer.phone (+ address phone) | Native; B2B omit-retry on invalid | create/update | `write_customers` | NOT VERIFIED | Wholesale hard-fails taken phone; B2B omits | retained securely | existing B2B phone tests | PASS (STATIC) |
| Password | `password` | Classic only | **Never stored** (`passwordHash: undefined`) | None (Shopify auth / activation) | Excluded from MF; NCA stripped | Classic activation URL only | — | N/A | Liquid sanitize + JS force-show | F1–F4 | `phase15-field-mapping-approval-audit` | **FIXED** |
| Company | `company` | string | `Registration.company` | Address.company / Company.name (B2B) | Native address + B2B company | `customerAddress*`, `companyCreate` | `write_customers` / `write_companies` | NOT VERIFIED | No name-only company merge | preserved | existing B2B engine | PASS (STATIC) |
| Company ID | `company_id` | string | `customData.companyId` | Company.externalId (company forms); notes/MF otherwise | Was wholesale-discarded | `companyCreate(externalId)` | `write_companies` | NOT VERIFIED | Silent discard on wholesale | F5 persist always | phase15 | **FIXED** |
| Tax ID | `tax_id` | string | `customData.taxId` | Location.taxRegistrationId (company); notes/MF else | Was wholesale-discarded | `companyLocationTaxSettingsUpdate` | `write_companies` | NOT VERIFIED | Silent discard; no auto tax-exempt | F5 | phase15 | **FIXED** |
| Company tax information | `company_tax_information` | nested CTI | `cti_*`, address keys, optional taxId/companyId | Location address + taxRegistrationId + Company MF | CTI sync path | `companyLocationAssignAddress`, `metafieldsSet` (company), tax settings | `write_companies` | NOT VERIFIED | No Location MF mapper | CTI-only by design | existing CTI tests | PASS (STATIC) / LIMIT |
| Address | `address` | string | `customData.address` | address1 | Native customer / B2B location | `customerAddressCreate/Update`, `companyLocationAssignAddress` | `write_customers` / companies | NOT VERIFIED | — | — | existing | PASS (STATIC) |
| City | `city` | string | `customData.city` | city | Native | same | same | NOT VERIFIED | — | — | existing | PASS (STATIC) |
| State | `state` | string | `customData.state` | province / provinceCode | Native | same | same | NOT VERIFIED | CTI zone from ≤3-char codes | — | existing | PASS (STATIC) |
| Zip | `zip_code` | string | `customData.zipCode` | zip | Native | same | same | NOT VERIFIED | — | — | existing | PASS (STATIC) |
| Country | `country` | code | `customData.country` | countryCode | Native + CTI driver | same | same | NOT VERIFIED | — | — | existing | PASS (STATIC) |
| Text | `text` | string | `customData[custom_*]` | Notes + optional customer MF | Customer MF mapping | `customerUpdate(note)`, `metafieldsSet` | `write_customers` | NOT VERIFIED | Empty/hidden skip; false/zero preserved in serializers | — | phase06 MF tests | PASS (STATIC) |
| Text Area | `textarea` | string | `customData[custom_*]` | Notes + MF `multi_line_text_field` | Customer MF | same | same | NOT VERIFIED | — | — | phase06 | PASS (STATIC) |
| Number | `number` | number | `customData[custom_*]` | Notes + MF integer/decimal | Customer MF | same | same | NOT VERIFIED | Zero preserved | — | phase06 | PASS (STATIC) |
| Date | `date` | date string | `customData[custom_*]` | Notes + MF `date` | Customer MF | same | same | NOT VERIFIED | — | — | phase06 | PASS (STATIC) |
| Dropdown | `dropdown` | option | `customData[custom_*]` | Notes + MF single_line | Customer MF | same | same | NOT VERIFIED | — | — | phase06 | PASS (STATIC) |
| Multiple Checkbox | `checkbox` | multi | `customData[custom_*]` | Notes + MF list / boolean | Customer MF | same | same | NOT VERIFIED | No separate single-checkbox type | — | phase15 compat | PASS (STATIC) |
| Radio | `radio` | option | `customData[custom_*]` | Notes + MF single_line / boolean | Customer MF | same | same | NOT VERIFIED | — | — | phase06 | PASS (STATIC) |
| Newsletter | `newsletter` | channels | marketing flags in customData | Marketing consent APIs | Native consent sync | consent update mutations | `write_customers` | NOT VERIFIED | Excluded from MF mapping | — | existing marketing tests | PASS (STATIC) |
| Heading | `heading` | n/a | none | none | UI only | — | — | n/a | — | — | — | PASS |
| File Upload | `file_upload` | files | private storage + customData refs | **Approvefy only** | Excluded from MF; no Shopify Files | none | storage auth | NOT VERIFIED | Never public Files auto-upload | preserved | phase15 | PASS (STATIC) |
| URL | *(not in palette)* | — | would be custom_* | MF `url` | Eligible in mapping helpers only | `metafieldsSet` | `write_customers` | — | Missing Add-field type | not added (avoid palette churn) | phase15 compat | **FAIL** (palette) |

---

## Custom metafield architecture (Phase 4)

**Existing system retained** (`customer-metafield-mapping.ts` + `customer-metafield-sync.server.ts`):

- Owner: **CUSTOMER only** in Form Builder UX
- Timing: `on_approval`
- Types: `single_line_text_field`, `multi_line_text_field`, `number_integer`, `number_decimal`, `date`, `url`, `boolean`, `list.single_line_text_field`
- Stable identity: field keys (not labels)
- Duplicate destination detection on save
- Reserved namespaces/keys protected
- Batch `metafieldsSet` ≤25 + compareDigest CAS
- Empty / conditionally hidden: skip without clearing Shopify
- `only_if_empty` vs `overwrite` policies
- Password / file / heading / newsletter / CTI excluded

**Company metafields:** CTI nested `company_metafield` destinations only (`company-tax-information.server.ts`).  
**Company location metafields:** not supported.  
**Approvefy-only:** default when mapping disabled / file uploads / password.

Extending Form Builder with Company / Location owner selectors would be a deliberate product feature — **not** silently bolted onto CTI.

---

## Authentication compatibility (Phase 3)

| Account version | Password in Add field | Liquid snapshot | JS render | api.config | api.register | Storage |
|---|---|---|---|---|---|---|
| `classic` | Available | Included (enabled) | Shown | Kept | Validated if required | Never hashed/stored |
| `new` / `disabled` / `unknown` | Hidden | Omitted | Omitted | Stripped | Not required; voided | Never |

Legacy password fields remain in FormConfig JSON for backward compatibility.

---

## Approval orchestration (Phase 7) — contract check

Workflow preserved:

1. Validate registration (`api.register`)
2. Persist Registration + metafield plan snapshot
3. Resolve authorized customer identity (no untrusted email-only takeover)
4. Deterministic sync plan (wholesale `approval.server` / B2B engine)
5. Create/update customer
6. B2B: company / location / contact / roles (capability-gated)
7. Native fields, addresses, tax, mapped customer metafields
8. Inspect top-level + userErrors + IDs
9. Read-back / grant publish per protection mode
10. Approve only after required steps
11. Email + Flow via idempotent outbox

Protection modes **OFF / LEGACY_TAG / STRICT_B2B** unchanged. Unsupported Company mutations are not attempted without B2B capability.

---

## File upload security (Phase 5)

- Private storage (`storage://` / signed admin download)
- Excluded from customer metafield mapping and Shopify Files auto-upload
- `file_reference` **not** supported (commented exclusion in mapping module)
- No signed URL leakage into public snapshots/metafields

---

## Form Builder UX (Phase 6)

- Native fields: automatic destination description (no extra config)
- Custom fields: existing Customer metafield mapping editor (definition, namespace, key, type, overwrite)
- Password: NCA hide/disable messaging
- Translations, Save Bar, Discard, conditional logic, ordering, templates, version history, import/export: untouched

---

## Regression tests

`tests/security/phase15-field-mapping-approval-audit.test.mjs` (11 STATIC/MOCK cases):

- NCA snapshot omits password; Classic keeps it
- Snapshot publisher wires account version
- api.config / JS / Form Builder gates
- companyId/taxId persistence
- MF exclusions + type matrix
- No Shopify Files auto path
- Tax settings mutation without auto-exempt

---

## Asset sizes (post-fix)

| Asset | Before | After | Ceiling |
|---|---|---|---|
| `registration-form.js` | 185,624 | **185,902** | ≤186,500 |
| JS gzip (default) | 52,363 | **52,453** | ≤53,500 |
| JS gzip (level 9) | — | **52,316** | ≤53,500 |
| `registration-form.css` | 50,276 | **50,276** | ≤51,000 |
| Liquid (extension) | 85,229 | **85,229** | ≤95,000 |

---

## Live Shopify verification

**NOT VERIFIED** this pass for per-field Admin read-back on `test-kqnmlfaz`.  
Recommended owner follow-up (synthetic emails only): approve one wholesale + one company registration covering native + mapped metafields + CTI tax ID + invalid phone omit path, then GraphQL read-back.

---

## Conclusion

Native customer/company/CTI sync paths are sound against Admin API **2026-10**. Password NCA gating and wholesale companyId/taxId persistence were **FIXED**. Follow-up closed **G1** (multi-owner metafields) and **G2** (URL field). Live read-back (**G3**) completed with **16 PASS / 0 FAIL** on synthetic resources; email Admin SELECT remains **BLOCKED** by Protected Customer Data on this development app. Final report: `docs/approvefy-v2-field-mapping-final-verification.md`.
