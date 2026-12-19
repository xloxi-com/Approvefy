# Approvefy V2 — Field Mapping Final Verification

> **Branch / store:** `feature/approvefy-v2` / `test-kqnmlfaz`  
> **Date:** 2026-12-08  
> **Prior audit:** `docs/approvefy-v2-complete-field-mapping-approval-audit.md`  
> **Live artifacts:**  
> - `docs/_generated-field-mapping-live-verify.json` (Phase 15 resource mapping)  
> - `docs/_generated-e2e-approval-phone-grant.json` (Phase 16 orchestration)  
> **Safety:** Isolated DB only · synthetic `@example.com` · no commit/push/deploy · no new scopes

---

## Verdict

Remaining gaps from the prior audit (**G1** multi-owner metafields, **G2** URL palette) remain implemented.  
**Phase 16 E2E orchestration** on `test-kqnmlfaz` closed the phone + checkout-grant verification gaps via real `approveCustomer` / `denyCustomer` (not standalone GraphQL).

| Status | Count (Phase 16) |
|---|---|
| **PASS** | 21 |
| **FAIL** | 0 |
| **BLOCKED** | 2 (customer email SELECT, customer phone SELECT — PCD Level 2) |
| **NOT VERIFIED** | 1 (live storefront cart click — no GUI/CDP this pass) |

Do **not** treat BLOCKED / NOT VERIFIED as PASS.

---

## 1. Phone synchronization (Phase 16)

Script: `scripts/staging/phase16-e2e-approval-phone-grant.ts`  
(via `node scripts/staging/phase16-e2e-approval-phone-grant.cjs`)

| Check | Evidence | Status |
|---|---|---|
| Client validate + E.164 normalize | `composeInternationalPhone` / `ensureE164RegistrationPhone` | **PASS** |
| Overlong rejected client-side | `+155512345678901234` → `too_long` | **PASS** |
| Synthetic reg persists phone | Registration.phone = `+14155550160` | **PASS** |
| Approval lifecycle | `verified_approved` + customer/company/location/contact GIDs | **PASS** |
| Company location phone read-back | Location.phone matched submitted E.164 | **PASS** |
| Customer phone SELECT | Admin GraphQL redacts phone field | **BLOCKED** (PCD Level 2 Phone) |
| Invalid phone omit recovery | `+947637985543242` retained on Registration; location phone null; approval still **PASS**; grant still published | **PASS** |
| Never silent discard | Registration.phone unchanged after omit | **PASS** |

---

## 2. Checkout grant — critical (Phase 16)

### Root cause of prior null

Previous Phase 15 fixture probed **AppInstallation** `$app:approvefy.b2b_checkout_grants`.  
**Actual owner:** Shopify **Customer** metafield `namespace: "$app:approvefy"`, `key: "b2b_checkout_grants"`, published by B2B engine Step 13A `publishVerifiedCheckoutApprovalGrant` after commit-before-grant.

| Check | Evidence | Status |
|---|---|---|
| Registration → approveCustomer orchestration | company form path → `executeVerifiedCompanyApproval` | **PASS** |
| Customer + company membership | `companyContact` ↔ customer/company GIDs | **PASS** |
| Approved tag | `status:approved` on Customer.tags | **PASS** |
| Grant publication | Matching approved tuple on Customer metafield | **PASS** |
| Grant revision + reconcile | workflow meta `grantSyncStatus=synced` + Shopify rev | **PASS** |
| Retry idempotency | Second approve refused (“already approved”) | **PASS** |
| CAS republish | `publishVerifiedCheckoutApprovalGrant` ok/verified | **PASS** |
| Reject / revoke | `denied` + `status:denied` + active grant removed | **PASS** |
| OFF / LEGACY_TAG / STRICT_B2B contracts | local+remote `legacy_tag`; validation enabled; publication independent of enforcement mode; STATIC Rust covers STRICT accept/reject | **PASS** (contract) |
| Live cart enforcement | Validation active (`legacy_tag`) but no GUI cart login this pass | **NOT VERIFIED** |

Never reported Approved without verified grant sync on company path. Revoke never left Approved tag + active grant.

---

## 3. Protected Customer Data (email / phone SELECT)

**Exact blocker:** Shopify **Protected Customer Data Level 2** field access for **Email** (and **Phone** on SELECT).  
App has API scopes (`read_customers` / `write_customers`) but GraphQL **redacts** unapproved protected fields with errors such as “This app is not approved to use the … field.”

**Official docs:** https://shopify.dev/docs/apps/launch/protected-customer-data

### Partner Dashboard steps (development)

1. Dev Dashboard → Apps → Approvefy (staging client `d915bdc3…`) → **Settings** → **Access requests**
2. **Protected customer data** → **Manage**
3. Select **Customer data** + reasons → **Apply reasons**
4. Select protected fields: **Name**, **Address**, **Email**, **Phone** + reasons → **Apply reasons**
5. Complete **Data protection details**
6. **Save** — development-store access after Save (steps 1–6); **no** App Store review required for dev-only testing
7. Public / production distribution still requires Shopify **data protection review**

### Do not

- Bypass PCD via unofficial APIs  
- Request unauthorized scopes  
- Expose real customer email/phone in logs or reports  

Write paths (customerCreate email; phone on create/update when accepted) still work; **read-back** of email/phone remains **BLOCKED** until Level 2 field approval.

---

## What shipped earlier (unchanged this pass)

### Multi-owner metafield mapping + URL field

See prior sections in git history / Phase 15 report — **not rebuilt** this pass.

### Phase 15 live resource mapping

| Field / destination | Status |
|---|---|
| firstName / lastName / address / company | **PASS** |
| Approval tags | **PASS** |
| Customer / Company / Location metafields + URL MF | **PASS** |
| Company externalId / taxRegistrationId / contact | **PASS** |
| Email SELECT | **BLOCKED** (PCD) |
| Phone (Phase 15 fixture omitted) | superseded by Phase 16 |
| Checkout grant (AppInstallation probe) | superseded — was wrong owner; Phase 16 **PASS** on Customer |

---

## Full field status matrix (final)

Legend: **STATIC** = automated suite; **LIVE** = Shopify Admin GraphQL / orchestration; **SCHEMA** = 2026-10 validate.

| Field | Expected destination | Coverage | Final |
|---|---|---|---|
| First name | Customer.firstName | STATIC + LIVE | **PASS** |
| Last name | Customer.lastName | STATIC + LIVE | **PASS** |
| Email | Customer.email | STATIC write; LIVE select | **PASS** (write) / **BLOCKED** (read-back PCD) |
| Phone | Customer.phone + CompanyLocation.phone | STATIC omit/retry + LIVE orchestration | **PASS** (normalize/persist/location/omit) / **BLOCKED** (customer SELECT PCD) |
| Password | Never stored; NCA omitted | STATIC | **PASS** |
| Company | Address.company / Company.name | STATIC + LIVE | **PASS** |
| Company ID | Company.externalId (company forms) | STATIC + LIVE | **PASS** |
| Tax ID | Location.taxRegistrationId (company) | STATIC + LIVE | **PASS** |
| Address / city / state / zip / country | Customer / location address | STATIC + LIVE | **PASS** |
| Text / textarea / number / date / dropdown / checkbox / radio | Notes + mapped MF | STATIC | **PASS** |
| URL | customData + url MF | STATIC + LIVE MF | **PASS** |
| Newsletter | Consent APIs | STATIC | **PASS** |
| Heading | none | STATIC | **PASS** |
| File upload | Approvefy private storage only | STATIC | **PASS** |
| Customer / Company / Location MF mapping | metafieldsSet | STATIC + LIVE | **PASS** |
| Approvefy-only | no Shopify write | STATIC | **PASS** |
| Checkout grant | Customer `$app:approvefy.b2b_checkout_grants` | STATIC + LIVE orchestration | **PASS** |
| Reject / revoke grant | tombstone + tag swap | LIVE orchestration | **PASS** |

---

## Regression tests

- `tests/security/phase15-field-mapping-approval-audit.test.mjs`
- `tests/security/phase15b-metafield-owners-and-url-field.test.mjs`
- Phase 16 live orchestration (above)

---

## Asset sizes

| Asset | Size | Ceiling |
|---|---|---|
| Liquid (registration-form) | **85,381** | ≤95,000 |
| registration-form.js | **185,912** / gzip **52,461** | ≤186,500 / ≤53,500 |
| registration-form.css | **50,276** | ≤51,000 |

### Final regression (this pass)

| Check | Result |
|---|---|
| typecheck | **PASS** |
| lint | **PASS** |
| check:i18n | **PASS** |
| check:storefront | **PASS** |
| build | **PASS** |
| npm test | **1168/1168 PASS** |
| cargo test (checkout-validation) | **7/7 PASS** |
| Phase 16 E2E orchestration | **21 PASS / 0 FAIL / 2 BLOCKED / 1 NOT VERIFIED** |

---

## Approval integrity (preserved)

- Required sync failures do not mark Approved (engine/outbox contracts unchanged)
- Metafield sync remains best-effort after required approval steps
- Invalid phone omit never discards Registration.phone and never blocks grant publish
- OFF / LEGACY_TAG / STRICT_B2B unchanged; no silent STRICT_B2B downgrade
- NCA password exclusion preserved

---

## Verification commands

```text
node scripts/run-isolated.cjs -- npm run typecheck
node scripts/run-isolated.cjs -- npm run lint
node scripts/run-isolated.cjs -- npm run check:i18n
node scripts/run-isolated.cjs -- npm run check:storefront
npm run build:storefront
node scripts/run-isolated.cjs -- npm run build
node scripts/run-isolated.cjs -- npm test
cargo test (extensions/checkout-validation)
node scripts/staging/phase16-e2e-approval-phone-grant.cjs
```
