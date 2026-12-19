# Approvefy V2 — B2B Approval Failure Investigation & Fix

> **Date:** 2026-12-08  
> **Branch:** `feature/approvefy-v2`  
> **Store:** `test-kqnmlfaz.myshopify.com` (isolated staging only)  
> **Registration:** `cmxdo8ti00009ux9o9kdddbup` (`ssayanthan71@gmail.com`)  
> **Commit / push / deploy / production:** **not performed**  
> **Customer email:** **not sent** (`sendNotification: false` on live retry)

---

## Exact root cause

**Primary failure (not `MISSING_CHECKOUT_GRANT`):** Step 11 `companyLocationUpdate` sent registration phone `+947637985543242`. Shopify returned:

```json
{ "field": ["input","phone"], "message": "Phone is invalid", "code": "INVALID" }
```

That plain `Error("Phone is invalid")` was classified as **`UNKNOWN_ERROR`**, aborting approval **after** company / location / contact / ordering role were created and **before** `approval.grant_outbox_committed` / checkout-grant publish.

**Secondary symptom:** Reconciliation then reported **`MISSING_CHECKOUT_GRANT`** + `PARTIAL_PREVIOUS_APPROVAL` because membership existed without grant evidence. Retry kept failing on the same invalid phone write.

**Store context:** `checkoutProtectionMode: legacy_tag` (not STRICT_B2B). Scopes included `write_companies` / `write_customers`. PCD email field reads are denied (redacted) but were not the aborting failure.

---

## Evidence

| Source | Finding |
|---|---|
| `ApprovalAuditLog` | `approval.failed` ×2 with `UNKNOWN_ERROR`; no `grant_outbox_committed`; later `reconciliation.drift_detected` / `MISSING_CHECKOUT_GRANT` |
| Registration row | `recoverable_failure`; company/location/contact GIDs present; `grantedRoleAssignmentIds` set |
| Live GraphQL reproduce | `companyLocationUpdate` with that phone → `Phone is invalid`; without phone → success |
| Dev server log | `Error processing customer db-cmxdo8ti…: Approval could not be verified in Shopify…` |

---

## Fix

1. **Step 11 phone omit retry** — on location phone `INVALID`, retry `companyLocationUpdate` without phone; continue approval (company membership reused).
2. **Classifier** — map phone/location setting failures → `LOCATION_SETTINGS_FAILED` (actionable merchant message); checkout-grant failures → `CHECKOUT_GRANT_SYNC_FAILED`; improve generic `UNKNOWN_ERROR` copy.
3. **Tax settings** — throw `LOCATION_SETTINGS_FAILED` instead of opaque plain errors.
4. **Audit / logs** — sanitized `cause` on `approval.failed`; wrapper rethrows `B2bApprovalEngineError` with engine `errorCode`.
5. **Security preserved** — no auto-grant on reconcile; no duplicate company/contact creates; revocation rules unchanged; live retry used `sendNotification: false`.

---

## Changed files

- `app/lib/b2b-approval-engine.server.ts`
- `app/lib/b2b-approval-state.ts`
- `app/lib/shopify-company.server.ts`
- `tests/security/phase04-b2b-approval-engine.test.mjs`

---

## Live recovery (isolated store)

Retry of `cmxdo8ti00009ux9o9kdddbup` after fix:

- Log: `companyLocationUpdate phone rejected; retrying … without phone`
- Result: **`verified_approved` / `approved`**
- Reused company `20631027759`, location `248480923695`, contact `4137877551`
- Customer tags include `status:approved`
- Checkout grant metafield published (`rev: 23`, synced)
- No approval email sent

---

## Verification (actual)

| Check | Result |
|---|---|
| typecheck | **PASS** |
| lint | **PASS** |
| check:i18n | **PASS** (130 EN) |
| check:storefront | **PASS** |
| build | **PASS** |
| Rust `cargo test` | **7/7** |
| Isolated suite | **1119/1119** (was 1118; +1 phone-omit regression) |

---

## Remaining manual notes

- Merchants should correct invalid registration phones for accurate B2B location contact data (approval no longer hard-fails).
- PCD Level-2 email field approval is still missing on this app install (reads redact); not the aborting cause here.
