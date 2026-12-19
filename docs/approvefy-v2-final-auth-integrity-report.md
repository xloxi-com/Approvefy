# Approvefy V2 — Phase 13J.7C Final Authentication Integrity & Checkout E2E Readiness

> **Date:** 2026-12-07  
> **Branch:** `feature/approvefy-v2` only  
> **Store:** `test-kqnmlfaz.myshopify.com` only  
> **Status:** Integrity checks COMPLETE · owner browser / email mutation / Flow live **STOPPED at authorization boundary**  
> **Companion:** `docs/approvefy-v2-distributed-token-refresh-proposal.md`  
> **Restrictions honored:** no commit/push/deploy/prod; no metafield rewrite; no customer email mutation; no OTP; no new customers; no Flow activation; no paid orders; no computer-use automation

---

## 1. Baseline preserved

| Signal | Result |
|---|---|
| Application tests | **805/805 PASS** (795 baseline + 10 Phase 13J.7C security) |
| Rust Function tests | **7/7 PASS** |
| Migrations | **32/32** (no new migration) |
| Liquid | **99509** / 102400 (unchanged this phase) |
| Storefront JS/CSS | **Δ0** this phase |
| Feature matrix | **26 COMPLETE / 4 PARTIAL** (#5/#15/#18/#30) |
| Preview | Reused healthy isolated `shopify app dev` (do not start a duplicate) |
| Uncommitted work | Preserved |

---

## 2. Checkout guard hash discrepancy — diagnosis

### Verdict

**Hashing-method difference, not configuration drift.**

Live app-owned and merchant-owned `checkout_guard` values are **byte-identical** (`rawByteEqual: true`) with identical sorted key sets (12 keys). Two historical reports hashed the **same** live payload with **different algorithms**:

| Report | Algorithm | Observed digest (16 hex) |
|---|---|---|
| Phase 13J.5 | `publicContentHash` — SHA-256 truncated over **canonical public flags JSON** (sorted keys, policy-relevant flags only) | `fe64ae17416ed016` |
| Phase 13J.7B | `rawValueHash` — SHA-256 truncated over the **raw metafield `value` string** as stored | `fd12211228758da2` |

Probe: `scripts/staging/phase13j7c-checkout-guard-hash-compare.cjs` (read-only; no value dump).

### What was compared (no sensitive values printed)

- Hash algorithm and input shape  
- Canonical serialization vs raw string  
- Property ordering (key sets equal; raw strings equal → ordering not a drift source)  
- App-owned (`$app:approvefy` / `checkout_guard`) vs merchant-owned (`approvefy` / `checkout_guard`)  
- Local staging policy vs Validation Function config metafield  

### Policy still authoritative (read-back PASS)

| Control | Observed |
|---|---|
| Mode | `legacy_tag` |
| Config revision | **8** (local + remote) |
| Validation enabled | **true** (1 resource: Approvefy Checkout Protection) |
| `requireAuthentication` | **true** |
| `blockOnFailure` | **false** |
| Guard flags (summary) | guests redirect **on**; block logged-in without approved tag **on**; popup experience **on**; approved tag `status:approved` |

**No metafield rewrite** performed or proposed without separate owner approval.

---

## 3. Final diagnostic route security evidence

Module: `app/lib/dev-offline-admin-graphql.server.ts`  
Route: `app/routes/api.dev.offline-admin-graphql.tsx`  
Behavioral suite: `tests/security/phase13j7c-final-auth-integrity.test.mjs` (**10/10 PASS**)

| Threat | Evidence |
|---|---|
| Production `NODE_ENV` | Denied **404** even if `APPROVEFY_DEV_ENV=local` |
| Vercel `production` / `preview` / `VERCEL=1` | Denied **404** |
| Missing recovery Authorization | **401** |
| Invalid recovery bearer | **401** (timing-safe compare) |
| Unauthorized shop | **403** |
| Unknown operation name | **400** |
| Caller-supplied query document | **400** (“Arbitrary GraphQL documents are rejected”) |
| Caller-supplied mutation document | **400** (same gate) |
| Expanding / unauthorized variables | **400** (allowlist keys only; Customer GID + bounded search) |
| Protected customer data fields in documents | Fixed queries omit `email` / `phone` / address; asserted in tests |
| Credential disclosure | Response redaction strips `shpat_` / `shprt_` / token JSON keys |
| Fixed server-owned documents | Every allowlisted op resolves to `getDevOfflineAdminOperation(id).query` (read-only `query`, never caller text) |
| Bearer in storefront | Not present in registration-form JS/CSS/Liquid |

### Production artifact exclusion (proposal only — not applied)

Keep the route behind fail-closed env gates. Optionally exclude `api.dev.offline-admin-graphql` from production builds via route/file naming or bundler ignore **in a separately authorized deploy change**. **Do not alter** `vercel.json` / production TOML in this phase.

---

## 4–5. Distributed refresh & PCD

See companion proposal: `docs/approvefy-v2-distributed-token-refresh-proposal.md`.

### Protected Customer Data — owner requirements (registration workflow)

Official source: [Work with protected customer data](https://shopify.dev/docs/apps/launch/protected-customer-data), [Privacy requirements](https://shopify.dev/docs/apps/launch/privacy-requirements).

Approvefy’s intended workflow processes **Level 2** fields (name, email, phone, and optionally address when collected on forms).

| Field | Needed for registration/approval? | Partner action |
|---|---|---|
| Customer email | **Yes** (identity, OTP handoff, notifications) | Request **Email** protected field + reason |
| Customer name | **Yes** (registration / customer create) | Request **Name** |
| Customer phone | **If form collects phone** | Request **Phone** when used |
| Customer address | **If form collects address** | Request **Address** when used |
| Base protected customer data | **Yes** | Request Customer data access + Level 1+2 data-protection details |

**Actual OAuth scopes (TOML):** include `read_customers` and `write_customers` (plus companies/themes/pages as configured). Scopes ≠ PCD field approval — both are required for public apps.

**Development-store restriction observed:** Admin GraphQL can return “app is not approved to use the email field” until Dev Dashboard → Settings → Access requests → Protected customer data is completed through **Save** (steps 1–6). Public App Store review still requires full submission later.

**Merchant-facing privacy documentation (owner):**

1. Publish an app privacy policy covering: what customer data is collected via Shopify APIs and the registration form; purposes (approval workflow only); retention; processors/subprocessors; international transfers; merchant contact.  
2. Link the policy from the App Store listing (when distributing).  
3. Ensure GDPR webhooks (`customers/data_request`, `customers/redact`, `shop/redact`) remain wired — already in app config.  
4. Do **not** request new scopes or PCD access automatically from agents; owner completes Partner/Dev Dashboard forms.

---

## 6. Existing synthetic fixture read-back

Probe: `scripts/staging/phase13j7b-fixture-and-policy-readonly.cjs` (authorized SDK proxy; **no creates / no email changes / no OTP / no deletes / no tag edits**).

| Fixture | ID suffix | Names | Tags | Approved (`status:approved`) | OK |
|---|---|---|---|---|---|
| T2 pending | `…54703` | ApprovefyQA / T2Pending | `approvefy-qa:pending`, `status:pending` | No | Yes |
| T3 rejected | `…51855` | ApprovefyQA / T3Rejected | `approvefy-qa:rejected`, `status:pending` | No | Yes |
| T4 approved | `…84623` | ApprovefyQA / T4Approved | `approvefy-qa:approved`, `status:approved`, `status:pending` | Yes | Yes |

Duplicates: **0**. FlowOutbox: **0**. Emails not read (PCD).

### Proposed `customerUpdate` mutations (NOT EXECUTED)

Replace placeholders only after owner supplies three distinct deliverable addresses and **separate explicit authorization**.

```graphql
mutation ApprovefyQaT2Email($id: ID!, $email: String!) {
  customerUpdate(input: { id: $id, email: $email }) {
    customer { id }
    userErrors { field message }
  }
}
# variables: { "id": "gid://shopify/Customer/10189888454703", "email": "<OWNER_MAILBOX_1>" }

mutation ApprovefyQaT3Email($id: ID!, $email: String!) {
  customerUpdate(input: { id: $id, email: $email }) {
    customer { id }
    userErrors { field message }
  }
}
# variables: { "id": "gid://shopify/Customer/10189890551855", "email": "<OWNER_MAILBOX_2>" }

mutation ApprovefyQaT4Email($id: ID!, $email: String!) {
  customerUpdate(input: { id: $id, email: $email }) {
    customer { id }
    userErrors { field message }
  }
}
# variables: { "id": "gid://shopify/Customer/10189890584623", "email": "<OWNER_MAILBOX_3>" }
```

**Side effects to expect:** possible Shopify account emails; unique-email enforcement; New Customer Accounts OTP will target the new address. Prefer three distinct inboxes or verified aliases. **Do not** assume `+tag` aliases work for every provider.

---

## 7. Manual checkout evidence package (owner-operated)

Storefront base: `https://test-kqnmlfaz.myshopify.com`  
Policy: popup experience + `legacy_tag` + `blockOnFailure=false` + `requireAuthentication=true`.  
**Do not mark PASS without observed evidence. No paid orders. No computer-use automation.**

Distinguish:

- **Storefront interception** — Liquid/JS guest redirect / approval popup (`designMode` excluded).  
- **Shopify Function enforcement** — Cart & Checkout Validation errors at checkout (still returns errors even when `blockOnFailure=false`; soft mode only if Function fails to run).

| ID | Starting conditions | Steps | Expected storefront | Expected Function | Evidence | Extra auth |
|---|---|---|---|---|---|---|
| T1 Guest cart | Incognito; empty cart; guard on | Add product → Cart → Checkout | Guest redirected / popup; not unpaid checkout success as guest | Guest blocked under legacy_tag if checkout reached | Screenshots + note which layer fired | None |
| T5 Direct checkout | Incognito guest | Navigate `/checkout` or theme checkout deep link | Same guest interception | Same if Function runs | URL + screenshot | None |
| T6 Buy Now | Incognito guest | Product Buy Now | Intercept before/at checkout | Guest block if Function runs | Screenshot | None |
| Theme Editor | Theme Editor open | Open storefront preview in editor | **No** Approvefy intercept (`designMode`) | N/A for editor chrome | Screenshot showing editor + no popup | None |
| Mobile | Phone or 390-wide | Repeat T1 | Same policy on small viewport | Same | Mobile screenshots | None |
| T2 after OTP | T2 tags intact; owner email authorized + OTP completed | Login as T2 → cart → checkout | Popup / block for non-approved | Unapproved customer blocked | Login proof + checkout block | Email mutation + OTP |
| T3 after OTP | T3 tags intact; OTP | Login → checkout | Block (rejected ≠ approved) | Block | Screenshots | Email + OTP |
| T4 after OTP | T4 has `status:approved`; OTP | Login → checkout | Allowed through Approvefy storefront gate | Allow tagged approved customer | Checkout reached (stop before pay) | Email + OTP |

Keep preview process healthy; **do not** flip `blockOnFailure` or rewrite guards for these tests.

---

## 8. Phase 13J.8 Shopify Flow live verification — proposal only

Do **not** create/activate workflows or dispatch live Flow events in 13J.7C.

| Item | Plan |
|---|---|
| Triggers | `approvefy-registration-submitted`, `approvefy-registration-approved`, `approvefy-registration-rejected` (draft while preview runs) |
| Harmless actions | Log output / internal-only note — **no** customer marketing email |
| Owner activation | Explicit auth per workflow create + On |
| FlowOutbox | Confirm durable row (level 1) → optional authenticated local drain (level 2) → **Admin Flow run history** (level 3 — required for #15) |
| Notification controls | Suppress marketing; use synthetic emails only |
| Live mutations needing auth | Create/activate 3 workflows; synthetic registration submit; approve; reject; cleanup disable/delete |

Full procedure remains in `docs/approvefy-v2-shopify-flow-live-verification.md` and checklist §A.

---

## 9–10. Regression & remaining blockers

### Regression (this phase)

| Check | Result |
|---|---|
| Phase 13J.7C security tests | **10/10 PASS** |
| Rust `cargo test` | **7/7 PASS** |
| Full `npm test` | **805/805 PASS** |
| `check:i18n` | **PASS** |
| Typecheck (`tsc --noEmit`) | **PASS** |
| Migrations | **32/32** |
| Storefront JS/CSS | **Δ0** (no asset edits) |
| Liquid | **99509** (no Liquid edits) |
| New dependencies | **None** |
| New storefront network requests | **None** |

### Remaining production / live blockers

1. Owner-authorized **email mutations** + OTP for T2/T3/T4  
2. Owner **browser evidence** for T1/T5/T6 + authenticated checkout matrix  
3. Partner/Dev Dashboard **PCD Level 2** field approvals + privacy policy for public distribution  
4. **Distributed offline refresh lock** not implemented (proposal only)  
5. Shopify Flow **run-history** evidence (#15 PARTIAL)  
6. Plus/B2B live path (#18 PARTIAL)  
7. Storefront CWV (#30 PARTIAL)  
8. Production hotfix / V2 release gates unchanged (no prod access this phase)

---

## Owner authorization boundary (STOP)

Waiting on owner for:

1. Three deliverable email addresses + explicit `customerUpdate` authorization  
2. Manual checkout evidence package execution  
3. Separate authorization to start Phase **13J.8** Flow live verification  

No further broad feature development in this phase.
