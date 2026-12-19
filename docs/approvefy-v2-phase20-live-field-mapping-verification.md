# Approvefy V2 — Phase 20 Live Field Mapping Verification

> **Branch:** `feature/approvefy-v2`  
> **Store:** `test-kqnmlfaz.myshopify.com` only  
> **Date:** 2026-12-08 (PCD re-verify same day after owner PCD save attempt)  
> **API:** Admin GraphQL **2026-10** (offline staging session, client `d915bdc3…`)  
> **Artifacts:**  
> - `docs/_generated-phase20-live-field-mapping.json`  
> - `docs/_generated-pcd-level2-probe.json` (Phase 17 probe re-run)  
> - `docs/_generated-phase20-pcd-email-phone-reverify.json` (Phase 20 customer SELECT)  
> - `docs/_generated-phase20-pcd-session-inspect.json` (client/app/session identity; no secrets)  
> - `docs/_generated-phase20-customer-access-diagnosis.json` (final scopes vs PCD separation)  
> **Harness:** `phase20-live-field-mapping-verify` + `phase17-pcd-level2-probe` + `phase20-pcd-email-phone-reverify` + `_phase20-pcd-session-inspect` + `phase20-customer-access-diagnosis`  
> **Prior:** Phase 19 audit `docs/approvefy-v2-complete-form-field-mapping-audit.md`

---

## Verdict

| Status | Count (mapping matrix) | After PCD re-verify |
|---|---|---|
| **PASS** | **43** | unchanged for non-PCD-SELECT rows |
| **FAIL** | **0** | **0** |
| **BLOCKED** | **2** (email SELECT, phone SELECT) | **still BLOCKED** — exact `ACCESS_DENIED` |
| **NOT VERIFIED** | **0** | **0** |
| **Skipped** | **0** | **0** |

Synthetic registrations were created in the isolated staging DB, approved via real `approveCustomer`, then verified with Shopify GraphQL **read-back** (not mutation-only).

Do **not** treat BLOCKED as PASS. Registration data remained intact for blocked PCD reads.

**PCD save follow-up (2026-12-08):** Owner reported Name/Email/Phone/Address PCD settings saved. Live GraphQL re-probe confirms **Name + Address SELECT PASS**; **Email + Phone SELECT remain BLOCKED** with Shopify `ACCESS_DENIED`. No permission bypass attempted.

---

## Store capabilities (live)

| Probe | Result |
|---|---|
| Plan | Basic |
| Customer accounts | `NEW_CUSTOMER_ACCOUNTS` |
| Companies API | Accessible (`b2bCompaniesAccessible: true`) |
| Shopify Plus | false |

B2B Company / Location destinations were exercised live. Plus-only lifecycle nuances remain out of scope for this Basic partner-dev store.

---

## Field-by-field matrix

**Field | Submitted Value | DB Persistence | Shopify Destination | GraphQL Readback | Result**

### Admin UI / contracts (STATIC)

| Field | Submitted Value | DB Persistence | Shopify Destination | GraphQL Readback | Result |
|---|---|---|---|---|---|
| PCD badge first/last/email/phone/address/city/state/zip/country | Protected | helper=true | Form Builder Protected badge | n/a | **PASS** |
| Native dest first_name | Shopify Customer → firstName | copy matches Form Builder | read-only native | n/a | **PASS** |
| Password export exclusion | password keys hidden | internal=true | never export | n/a | **PASS** |

### Wholesale lifecycle (LIVE)

| Field | Submitted Value | DB Persistence | Shopify Destination | GraphQL Readback | Result |
|---|---|---|---|---|---|
| first_name | ApprovefyP20 | ApprovefyP20 | Customer.firstName | ApprovefyP20 | **PASS** |
| last_name | Ws758992 | Ws758992 | Customer.lastName | Ws758992 | **PASS** |
| email | approvefy-p20-ws-…@example.com | preserved | Customer.email | (PCD SELECT blocked) | **BLOCKED** |
| phone E.164 | +14155550192 | +14155550192 | Customer.phone | (PCD SELECT blocked) | **BLOCKED** |
| address1 | 300 Synthetic Lane | 300 Synthetic Lane | MailingAddress.address1 | 300 Synthetic Lane | **PASS** |
| address.company | Approvefy P20 Wholesale … | same | MailingAddress.company | same | **PASS** |
| approved tag | status:approved | approved | Customer.tags | ["status:approved"] | **PASS** |
| customer metafield text | p20-wholesale-note | custom_note | Customer MF | p20-wholesale-note | **PASS** |
| customer metafield url | https://example.com/p20-wholesale | custom_url | Customer MF | same URL | **PASS** |
| customer metafield number | 42 | custom_number | Customer MF | 42 | **PASS** |
| newsletter email opt-in | SUBSCRIBED | _approvefyMarketingEmail=true | emailMarketingConsent | SUBSCRIBED | **PASS** |
| newsletter SMS no opt-in | not force UNSUBSCRIBED | false | explicit_opt_in_only | NOT_SUBSCRIBED | **PASS** |
| file upload ref | storage://b2b-uploads/… | storage://… | Approvefy private only | never Shopify Files | **PASS** |
| Approvefy-only field | stay-in-approvefy | customData | no Shopify destination | remains in DB only | **PASS** |
| approval retry | same customer GID | same GID | approveCustomer idempotent | already approved rejected | **PASS** |
| PCD registration preserved | email retained | email retained | n/a | n/a | **PASS** |

### Company / B2B lifecycle (LIVE)

| Field | Submitted Value | DB Persistence | Shopify Destination | GraphQL Readback | Result |
|---|---|---|---|---|---|
| company approval | approved + GIDs | approved + company/location | Company + Location + Customer | ok | **PASS** |
| Company.name | Approvefy P20 Company … | same | Company.name | same | **PASS** |
| Company.externalId | AFY-P20-… | companyId | Company.externalId | AFY-P20-… | **PASS** |
| Location address1 | 400 Synthetic Parkway | address | CompanyLocation shippingAddress | 400 Synthetic Parkway | **PASS** |
| taxRegistrationId | VAT-P20-001 | taxId | companyLocationTaxSettingsUpdate | VAT-P20-001 | **PASS** |
| taxExempt not auto | false (collect_tax) | b2bTaxSetting=collect_tax | taxExempt independent of VAT | false | **PASS** |
| Company metafield | p20-company-ok | direct set + read | Company metafield | p20-company-ok | **PASS** |
| Company Location metafield | p20-location-ok | direct set + read | CompanyLocation metafield | p20-location-ok | **PASS** |
| empty optional fields | phone/tax/address empty | approved; taxId null | Company without optional address | company GID created | **PASS** |

### Edge / security

| Field | Submitted Value | DB Persistence | Shopify Destination | GraphQL Readback | Result |
|---|---|---|---|---|---|
| newsletter no opt-in approval | approved | approved | no forced UNSUBSCRIBED | customer GID | **PASS** |
| multi-step form type | approved | approved | Customer + address | customer GID | **PASS** |
| hidden conditional | SHOULD_NOT_SYNC | audit-only customData | no MF mapping | not written | **PASS** |
| duplicate mapping destinations | Form Builder guard | save validation | MF owners | STATIC | **PASS** |
| cross-tenant rejection | other-tenant row | stayed pending | tenant-scoped approve | Registration not found | **PASS** |

---

## Protected Customer Data

| Field | Write / retain | GraphQL SELECT | Result |
|---|---|---|---|
| Email | Registration preserved; customer created | Denied — Level 2 | **BLOCKED — Shopify PCD permission** |
| Phone | E.164 retained on Registration | Denied — Level 2 | **BLOCKED — Shopify PCD permission** |
| Name / address | Readable | Matched submitted | **PASS** |

### PCD re-verify after owner save (live evidence)

**Scripts run**

1. `node scripts/staging/phase17-pcd-level2-probe.cjs` → `docs/_generated-pcd-level2-probe.json`  
2. `node scripts/staging/phase20-pcd-email-phone-reverify.cjs` → `docs/_generated-phase20-pcd-email-phone-reverify.json`

**App / store context**

| Item | Value |
|---|---|
| Shop | `test-kqnmlfaz.myshopify.com` |
| Staging client_id | `d915bdc3b1b08393f68636970989c5e8` (`shopify.app.staging-dev.toml`) |
| Live `app.id` | `gid://shopify/App/356436377601` |
| App title | Approvefy |
| Phase 20 customer | `…/Customer/10194085543983` |
| Staging registration | preserved (`status=approved`; email+phone present in DB) |

**Phase 17 Level 2 probe counts:** PASS 5 · FAIL 0 · BLOCKED 2 · NOT VERIFIED 0  
(Name PASS, Address PASS, Email BLOCKED, Phone BLOCKED, Customer object PASS, tags PASS)

**Exact GraphQL errors (Email SELECT)** — HTTP 200, no transport error:

```text
code: ACCESS_DENIED
path: customer.email
message: This app is not approved to use the email field. See https://shopify.dev/docs/apps/launch/protected-customer-data for more details.

code: ACCESS_DENIED
path: customer.defaultEmailAddress.emailAddress
message: This app is not approved to use the emailAddress field. See https://shopify.dev/docs/apps/launch/protected-customer-data for more details.
```

**Exact GraphQL errors (Phone SELECT)** — HTTP 200, no transport error:

```text
code: ACCESS_DENIED
path: customer.phone
message: This app is not approved to use the phone field. See https://shopify.dev/docs/apps/launch/protected-customer-data for more details.

code: ACCESS_DENIED
path: customer.defaultPhoneNumber.phoneNumber
message: This app is not approved to use the phoneNumber field. See https://shopify.dev/docs/apps/launch/protected-customer-data for more details.
```

**Combined Level 2 SELECT:** `nameReadable=true`, `addressReadable=true`, `emailReadable=false`, `phoneReadable=false`.

Email/Phone matrix rows remain **BLOCKED** (not upgraded to PASS).

### Session / app-identity investigation (no secrets printed)

**Artifact:** `docs/_generated-phase20-pcd-session-inspect.json`  
**Script:** `scripts/staging/_phase20-pcd-session-inspect.cjs`

| Check | Result |
|---|---|
| `shopify.app.staging-dev.toml` client_id | `d915bdc3b1b08393f68636970989c5e8` |
| Env `SHOPIFY_API_KEY` matches toml | **Yes** |
| Live GraphQL `app.id` | `gid://shopify/App/356436377601` |
| `currentAppInstallation.app.id` | same App **356436377601** |
| Client → App mapping | **CONFIRMED** |
| Offline session id | `offline_test-kqnmlfaz.myshopify.com` |
| Token type | **offline** (`isOnline=false`, access token prefix class `shpat_offline_style`) |
| Refresh token | present (prefix class `shprt_refresh_style`; value never printed) |
| Shop on session | `test-kqnmlfaz.myshopify.com` |
| Granted scopes (session string) | lists `write_customers` (and related write_*); does **not** list `read_customers` as a separate token — see FINAL diagnosis: `currentAppInstallation.accessScopes` **does** grant `read_customers` (write→read expansion). OAuth scopes alone **do not** unlock PCD Email/Phone SELECT |
| Online sessions | **0** (offline-only in staging DB) |
| Session rows deleted | **No** |
| App uninstalled | **No** |
| Email/Phone SELECT after identity check | still **BLOCKED** (`ACCESS_DENIED`) |

**Root cause classification:** Not a wrong-app / wrong-client mismatch. The offline token is authentic for App **356436377601** on `test-kqnmlfaz`. Shopify continues to deny Level 2 **Email** and **Phone** field reads for this app. Name/Address already work, so Customer data access is partially granted; Email/Phone field boxes are not effective yet on this app record (or not saved under this exact Dev Dashboard app).

### Safe OAuth reauthorization procedure (owner-operated)

Do **not** delete `Session` rows and do **not** uninstall the app unless the owner explicitly requests that later.

1. Confirm in **Dev Dashboard → Apps → Approvefy with client `d915bdc3…` / App ID `356436377601` → Settings → Access requests → Protected customer data**:
   - Customer data request saved  
   - Protected fields: **Name**, **Address**, **Email**, **Phone** all selected  
   - **Apply reasons** + **Save** completed for **this** app (not a different Approvefy client)
2. Start isolated preview (example):  
   `shopify app dev --config shopify.app.staging-dev.toml --store test-kqnmlfaz.myshopify.com`  
   (URLs update via `[build].automatically_update_urls_on_dev`; production TOMLs untouched.)
3. Open the app from **Shopify Admin → test-kqnmlfaz → Apps → Approvefy** so embedded Admin completes OAuth / token exchange for the offline session.
4. Do **not** run Session deletes or `shopify app uninstall` as part of this path.
5. Re-run:  
   `node scripts/staging/phase20-pcd-email-phone-reverify.cjs`  
   (with staging client env — **not** `run-isolated` placeholders)  
   and/or `node scripts/staging/phase17-pcd-level2-probe.cjs`
6. Only if Email/Phone GraphQL returns values (no `ACCESS_DENIED`) may those matrix rows change from **BLOCKED** → **PASS**. Until then they stay **BLOCKED**.

**Note:** Reauth alone cannot invent PCD field approval. If Dev Dashboard still lacks Email/Phone for App `356436377601`, SELECT stays denied after OAuth.

**Reauth status this pass:** Procedure documented; **owner reauthorization not observed in this session**. Probe after identity inspection still **BLOCKED**. Awaiting owner Admin open / OAuth completion, then re-run probe.

### Dev server health + post-Admin PCD re-verify (2026-12-08)

**Existing `shopify app dev` (PID 34968) — not restarted, not killed**

| Item | Value |
|---|---|
| Lock status | `running` |
| Preview | `ready` — “Ready, watching for changes in your app” |
| Store | `test-kqnmlfaz.myshopify.com` |
| Client | `d915bdc3…` / App `356436377601` |
| Tunnel | `https://leaves-stuart-regular-encourage.trycloudflare.com` |
| Preview Admin URL | `https://admin.shopify.com/store/test-kqnmlfaz/apps/d915bdc3…` |
| Log noise | intermittent `Error while polling app logs` / retry (non-fatal); theme `RemoteAsset` warnings only |

**OAuth / offline session (after requested Admin open window)**

| Item | Result |
|---|---|
| Offline session present | Yes — `offline_test-kqnmlfaz.myshopify.com` |
| Token type | offline (`shpat_` meta; value not printed) |
| Access token expires | `2026-12-08T09:53:35.161Z` (unchanged vs prior inspect — no new offline token rotation observed) |
| Online sessions | 0 |
| Session deleted | No |
| App uninstalled | No |
| GraphQL app identity | still App `356436377601` on `test-kqnmlfaz` |

**Phase 20 Email/Phone re-verify** (`phase20-pcd-email-phone-reverify.cjs` @ `2026-12-08T09:06:01Z`)

| Check | Result |
|---|---|
| Registration preserved | **PASS** (`cmxdy3jvw0000uxwwxw5jkopu`, approved; email+phone present in staging DB) |
| Email GraphQL SELECT | **BLOCKED** |
| Phone GraphQL SELECT | **BLOCKED** |

Exact Shopify errors (HTTP 200):

```text
ACCESS_DENIED  customer.email
  This app is not approved to use the email field. See https://shopify.dev/docs/apps/launch/protected-customer-data for more details.

ACCESS_DENIED  customer.defaultEmailAddress.emailAddress
  This app is not approved to use the emailAddress field. See https://shopify.dev/docs/apps/launch/protected-customer-data for more details.

ACCESS_DENIED  customer.phone
  This app is not approved to use the phone field. See https://shopify.dev/docs/apps/launch/protected-customer-data for more details.

ACCESS_DENIED  customer.defaultPhoneNumber.phoneNumber
  This app is not approved to use the phoneNumber field. See https://shopify.dev/docs/apps/launch/protected-customer-data for more details.
```

Name/Address remain readable. Email/Phone matrix rows stay **BLOCKED** (not PASS). Root cause remains Partner Dashboard Level 2 Email/Phone field access for App `356436377601`, not a dead CLI process.

### FINAL Customer access diagnosis — scopes vs PCD (2026-12-08)

**Artifact:** `docs/_generated-phase20-customer-access-diagnosis.json`  
**Script:** `scripts/staging/phase20-customer-access-diagnosis.cjs`  
**Safety:** no production TOML edits, no session delete, no uninstall, no PCD bypass, no deploy/commit/push.

#### 1–4. Scope configuration vs installation grant

| Check | Result |
|---|---|
| `shopify.app.staging-dev.toml` declares `read_customers` | **Yes** |
| `shopify.app.staging-dev.toml` declares `write_customers` | **Yes** |
| Production TOML modified | **No** |
| Live `app.id` | `gid://shopify/App/356436377601` |
| Store | `test-kqnmlfaz.myshopify.com` |
| `currentAppInstallation.accessScopes` includes `read_customers` | **Yes (granted)** |
| `currentAppInstallation.accessScopes` includes `write_customers` | **Yes (granted)** |
| Configured scopes missing from installation | **None** (`configuredButNotGranted: []`) |
| Extra granted (write→read expansion) | `read_app_proxy`, `read_products` (expected Shopify write→read expansion) |

**Why prior notes only “confirmed write_customers”:** the Prisma `Session.scope` string often lists write handles without repeating every implied read. Shopify docs state a write scope also grants the matching read scope, and `currentAppInstallation.accessScopes` is the authoritative granted list — it **does** include `read_customers`.

**Why `read_customers` matters (even though it is already granted):** Admin GraphQL `Customer` object documentation requires the `read_customers` access scope for customer reads. Without it, SELECT would fail as a missing-scope denial. That is **not** the failure mode observed here.

**Staging-only scope proposal:** **Not required.** Do not add scopes; do not edit production TOML. Optional owner reauth is only useful if Dev Dashboard PCD Email/Phone becomes effective and a fresh token is desired — it cannot invent PCD field approval.

#### 5–6. PCD Email/Phone configuration (correct app) + six development-store steps

| Step | Dev-store PCD checklist | Status | Evidence |
|---|---|---|---|
| 1 | Dev Dashboard → **this** app (client `d915bdc3…` / App `356436377601`) → Settings → Access requests | OWNER_CONFIRM | UI-only; API cannot read dashboard form |
| 2 | Protected customer data → Manage → Customer data + reasons → Apply reasons | INFERRED_PARTIAL | Customer object + Name/Address readable |
| 3 | Select fields Name, Address, **Email**, **Phone** + reasons → Apply reasons | INFERRED_PARTIAL / FAIL on Email+Phone | Name/Address PASS; Email/Phone still PCD field denial |
| 4 | Complete Data protection details | OWNER_CONFIRM | Not queryable via API |
| 5 | Save (dev-store access after Save; no App Review required) | OWNER_CONFIRM | Owner reported save; API still denies Email/Phone |
| 6 | Confirm same app record as installation | **PASS** | Live App `356436377601` = expected client/install |

#### 7. Separate missing-scope errors from PCD field-approval errors

| Probe | HTTP | Error class | Exact message pattern |
|---|---|---|---|
| Control `customer { id tags firstName lastName }` | 200 | none | values returned |
| Email `email` / `defaultEmailAddress.emailAddress` | 200 | **`pcd_field_approval`** | `This app is not approved to use the email/emailAddress field` + PCD docs link |
| Phone `phone` | 200 | **`pcd_field_approval`** | `This app is not approved to use the phone field` + PCD docs link |

Shopify docs: missing API scope → scope-style `ACCESS_DENIED`; required scope present but PCD/fields not approved → messages such as “not approved to use the … field” (exact match here). Classification: **PCD Level 2 Email/Phone field access not effective**, not missing `read_customers` / `write_customers`.

#### 8. Exact root cause

**`rootCauseCode`: `PCD_EMAIL_PHONE_FIELD_NOT_EFFECTIVE`**

`read_customers` is **configured and granted**. `write_customers` is **configured and granted**. Email/Phone GraphQL SELECT still returns PCD field `ACCESS_DENIED` for App `356436377601` on `test-kqnmlfaz`. Name/Address already work. Fix path is Dev Dashboard protected-field Email/Phone effectiveness (or Shopify Support if UI shows approved but API still denies) — **not** a staging/production scope TOML change.

#### Shopify Developer Support — evidence pack

Copy/paste evidence (no secrets):

```text
App: gid://shopify/App/356436377601
client_id: d915bdc3b1b08393f68636970989c5e8
Shop: test-kqnmlfaz.myshopify.com (partner development / Basic)
API version: 2026-10

Granted (currentAppInstallation.accessScopes): includes read_customers AND write_customers
(full list in docs/_generated-phase20-customer-access-diagnosis.json)

Control: customer id/tags/firstName/lastName — SUCCESS
Name/Address Level 2 fields — SUCCESS (prior Phase 20 + Phase 17 probes)
Email SELECT — ACCESS_DENIED:
  "This app is not approved to use the email field. See https://shopify.dev/docs/apps/launch/protected-customer-data for more details."
  "This app is not approved to use the emailAddress field. ..."
Phone SELECT — ACCESS_DENIED:
  "This app is not approved to use the phone field. ..."
  (also phoneNumber path in prior reverify artifact)

Ask: Dev Dashboard shows Email/Phone protected fields saved for this app, but Admin GraphQL still redacts/denies those fields on a development store after Save. Please confirm PCD Level 2 Email/Phone field approval state for App 356436377601 and why Name/Address succeed while Email/Phone do not.
```

---

## Phase 17 policy-placeholder investigation

| Finding | Action |
|---|---|
| 9 policy tests failed because drafts no longer contained `OWNER_CONFIRM` / `[OWNER` markers after partial publisher fill-in | Restored explicit **`OWNER_CONFIRM (pending legal/owner)`** banners on all 9 `docs/policies/*` files |
| Unresolved counsel items (governing law, liability, RPO/RTO, MFA attestation, etc.) | Left **explicitly pending** — not fabricated, not marked approved |
| Assertions | **Not weakened**; tests still require owner-placeholder flags |

After markers: Phase 17 policy suite **9/9 PASS**. Full `npm test` **1203/1203 PASS**.

---

## Suite results

| Suite | Result |
|---|---|
| Phase 20 live harness | **43 PASS / 0 FAIL / 2 BLOCKED / 0 NOT VERIFIED** |
| `npm test` | **1203 pass / 0 fail / 0 skipped** |
| Rust `checkout-validation` | **7/7 PASS** |
| `npm run typecheck` | **PASS** |
| `npm run lint` | **PASS** |
| `npm run check:i18n` | **PASS** |
| `npm run build:storefront` | **PASS** |
| `npm run build` | **PASS** |

---

## Restrictions honored

| Restriction | Honored |
|---|---|
| Only `test-kqnmlfaz.myshopify.com` | Yes |
| Synthetic `@example.com` only | Yes |
| No production Shopify / DB / deploy / Vercel / key rotate | Yes |
| No commit / push / merge | Yes |
| No GUI / Computer Use / CDP | Yes |
| Production security hotfix unchanged | Yes |

---

## Residual owner actions

1. **Email/Phone PCD still ACCESS_DENIED** on confirmed App `356436377601` / client `d915bdc3…` — **scopes ruled out** (`read_customers` + `write_customers` both granted via `currentAppInstallation.accessScopes`).  
   - In Dev Dashboard for **this** app: ensure Level 2 **Email** + **Phone** field access is checked, reasons applied, Data protection details complete, and **Saved**.  
   - If the UI already shows Email/Phone approved: open Shopify Developer Support with the evidence pack in **FINAL Customer access diagnosis** above.  
   - Optional safe OAuth reauth after PCD becomes effective (Admin open — no session delete, no uninstall).  
   - Re-run `phase20-pcd-email-phone-reverify.cjs` / `phase20-customer-access-diagnosis.cjs`; keep BLOCKED until GraphQL succeeds.  
   - Do **not** change production TOML; staging-dev already declares `read_customers`.  
2. Complete remaining **OWNER_CONFIRM** counsel fields in `docs/policies/*` before public legal publish (still pending — not approved here).  
3. Optional: authenticated file download E2E against real private bucket objects (this pass verified `storage://` persistence + mapping exclusion only).
