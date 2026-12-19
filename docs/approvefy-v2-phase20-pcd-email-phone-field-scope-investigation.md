# Approvefy V2 — PCD Email/Phone ACCESS_DENIED field-scope investigation

> **Date:** 2026-12-08  
> **Mode:** Read-only  
> **App:** `gid://shopify/App/356436377601` · client `d915bdc3b1b08393f68636970989c5e8`  
> **Store:** `test-kqnmlfaz.myshopify.com`  
> **Config:** `shopify.app.staging-dev.toml`  
> **API:** Admin GraphQL **2026-10** (existing offline session)  
> **Artifact:** `docs/_generated-phase20-pcd-field-scope-investigation.json`  
> **Safety:** No TOML/source edits, no session delete, no uninstall, no CLI restart/kill, no tokens or email/phone values printed, no deploy/commit/push, Email/Phone remain **BLOCKED** (not PASS).

---

## Verdict

| Question | Answer |
|---|---|
| Missing `read_customers` / `write_customers`? | **No** — both configured and granted |
| Missing field-level OAuth scopes in TOML / installation? | **Yes for all five** `read_customer_*` handles — **none** configured, **none** granted |
| Does that explain Email/Phone denial? | **Not as a simple TOML omit** — Name + Address SELECT **succeed** while `read_customer_name` / `read_customer_address` are also absent from `accessScopes` |
| Classification | **PCD dashboard entitlement / Shopify-side propagation** for Email + Phone specifically |
| Staging TOML change required now? | **No** (read-only; do not invent field scopes into TOML without Shopify confirming Admin OAuth grant path) |

---

## 1. Staging-dev TOML — customer-related scopes

Declared scopes containing `customer`:

| Handle | In `shopify.app.staging-dev.toml` |
|---|---|
| `read_customers` | **Yes** |
| `write_customers` | **Yes** |
| `read_customer_name` | **No** |
| `read_customer_address` | **No** |
| `read_customer_email` | **No** |
| `read_customer_phone` | **No** |
| `read_customer_personal_data` | **No** |

Full TOML scope string (customer-relevant excerpt): includes `read_customers`, `write_customers` among the declared list. No `read_customer_*` field handles.

---

## 2. `currentAppInstallation.accessScopes` — target handles

Live query against App **356436377601** on `test-kqnmlfaz` (`2026-12-08T09:43:48Z`):

| Handle | Configured in TOML | Granted on installation | Description (if present) |
|---|---|---|---|
| `read_customers` | Yes | **Yes** | Read customer details and customer groups |
| `write_customers` | Yes | **Yes** | Modify customer details and customer groups |
| `read_customer_name` | No | **No** | — |
| `read_customer_address` | No | **No** | — |
| `read_customer_email` | No | **No** | — |
| `read_customer_phone` | No | **No** | — |
| `read_customer_personal_data` | No | **No** | — |

Full granted handle list (installation):  
`read_app_proxy`, `read_companies`, `read_customers`, `read_locales`, `read_markets`, `read_online_store_navigation`, `read_online_store_pages`, `read_products`, `read_themes`, `read_validations`, `write_app_proxy`, `write_companies`, `write_customers`, `write_online_store_navigation`, `write_online_store_pages`, `write_products`, `write_themes`, `write_validations`.

---

## 3. Configured vs granted (customer)

| Scope | TOML | Installation | Match |
|---|---|---|---|
| `read_customers` | Yes | Yes | Match |
| `write_customers` | Yes | Yes | Match |
| All five `read_customer_*` field handles | No | No | Match (both absent) |

No customer TOML scope is missing from the installation. Extra granted reads (`read_app_proxy`, `read_products`) are normal write→read expansion and unrelated to PCD fields.

---

## 4. Are saved PCD Level 2 permissions reflected in the installation?

**Partially / inconsistently for Admin GraphQL:**

| Level 2 field | GraphQL SELECT (values not printed) | Corresponding `read_customer_*` in `accessScopes` |
|---|---|---|
| Name | **Readable** (`firstName`/`lastName` present) | **Absent** |
| Address | **Readable** (`defaultAddress` fields present) | **Absent** |
| Email | **Denied** — PCD `ACCESS_DENIED` | **Absent** |
| Phone | **Denied** — PCD `ACCESS_DENIED` | **Absent** |

Exact Email/Phone errors (HTTP 200, no PII):

```text
ACCESS_DENIED  customer.email
  This app is not approved to use the email field. See https://shopify.dev/docs/apps/launch/protected-customer-data …

ACCESS_DENIED  customer.defaultEmailAddress.emailAddress
  This app is not approved to use the emailAddress field. …

ACCESS_DENIED  customer.phone
  This app is not approved to use the phone field. …
```

Shopify docs name `read_customer_name|email|phone|address|personal_data` as protected-field scopes (e.g. web pixel / abandoned-checkout changelog; Dev Dashboard PCD access “gives you access” to those handles). Subscriptions reference TOML examples still omit putting those handles in `scopes = "…"` — they are framed as **Access requests / PCD approval** outcomes, not ordinary merchant OAuth TOML entries.

Because Name/Address already work **without** those handles appearing in `currentAppInstallation.accessScopes`, Admin GraphQL Level 2 field access for this app is **not** faithfully mirrored as those five OAuth handles on this installation. Email/Phone remain denied with the classic PCD field message.

---

## 5. Classification

| Candidate | Verdict |
|---|---|
| Missing field-level scope (as sole root cause via TOML omit) | **Unlikely** — Name/Address would also fail if Admin GraphQL required those OAuth handles to appear in `accessScopes` |
| PCD dashboard entitlement issue (Email/Phone not effective for this app) | **Primary** — error text is PCD field approval; Name/Address OK |
| Shopify-side permission propagation issue | **Plausible secondary** — if Dev Dashboard UI already shows Email+Phone approved/saved for App `356436377601`, API still denies → escalate to Support |

**Chosen label:** `pcd_dashboard_entitlement_or_propagation`  
(Email/Phone specifically; not missing `read_customers` / `write_customers`.)

---

## 6. Recommended next action

1. **Owner UI check (same app only):** Dev Dashboard → App `356436377601` / client `d915bdc3…` → Settings → Access requests → Protected customer data → confirm **Email** and **Phone** fields are selected, reasons applied, Data protection details complete, **Saved**.
2. **If UI already shows Email+Phone approved:** Open Shopify Developer Support with this report + `docs/_generated-phase20-pcd-field-scope-investigation.json`. Ask why Name/Address succeed while Email/Phone return PCD `ACCESS_DENIED`, and whether `read_customer_email` / `read_customer_phone` should appear on `currentAppInstallation.accessScopes` for Admin GraphQL after PCD Save on a development store.
3. **Do not** edit staging-dev or production TOML in this investigation. Do **not** add `read_customer_*` to TOML unless Shopify confirms they are required, merchant-grantable Admin OAuth scopes for this app type (docs currently tie them to PCD Access requests / pixel enforcement more than to a standard `scopes =` list).
4. After any Shopify-side fix or confirmed PCD Save that becomes effective: re-run the read-only probe; keep Email/Phone **BLOCKED** until GraphQL returns values (still without printing them).
5. Continue restrictions: no session delete, no uninstall, no CLI kill/restart for this work, no production changes.

---

## Support one-pager

```text
App: gid://shopify/App/356436377601
client_id: d915bdc3b1b08393f68636970989c5e8
Shop: test-kqnmlfaz.myshopify.com (development / Basic)
API: Admin GraphQL 2026-10

OAuth: read_customers=YES, write_customers=YES on currentAppInstallation.accessScopes
Field handles read_customer_name|address|email|phone|personal_data: NONE granted (and none in TOML)

Admin GraphQL:
  Name SELECT: success
  Address SELECT: success
  Email SELECT: ACCESS_DENIED "This app is not approved to use the email field"
  Phone SELECT: ACCESS_DENIED "This app is not approved to use the phone field"

Ask: PCD Level 2 Email/Phone entitlement state for this app, and why Name/Address work without
read_customer_* appearing in accessScopes while Email/Phone remain denied.
```
