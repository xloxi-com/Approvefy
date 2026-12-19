# Approvefy V2 — Phase 17 PCD Remediation Report

> **Date:** 2026-12-08  
> **Branch:** `feature/approvefy-v2`  
> **Store:** `test-kqnmlfaz.myshopify.com` (isolated staging)  
> **Method:** Implementation + terminal/HTTP/API verification only. No Computer Use / CDP / GUI. No production DB/storage writes. No commit / push / deploy / review submit.

---

## Verdict

### **NOT READY** for Shopify Protected Customer Data review submission

Staging code remediation for previously audited gaps is largely **implemented and tested**. Review submission remains blocked by **external Shopify Email/Phone field ACCESS_DENIED**, unpublished owner-confirmed legal URLs, and production deploy of these changes.

---

## What was implemented

### 1. GDPR `customers/data_request` merchant delivery — **PASS (staging code)**

- Builds a DSAR package from Registration + RegistrationFile metadata.
- Encrypts with AES-256-GCM purpose `gdpr-dsar` (`enc:v2`).
- Persists `GdprDataRequestDelivery` (RLS-enabled).
- Notifies merchant via Resend **without PII or download tokens** (when Resend configured).
- Merchant downloads via authenticated Admin → **Privacy** (`/app/privacy`) using session identity.
- Idempotent reuse of pending packages; webhook still ACKs with matched count if encrypt/persist unavailable.

### 2. `customers/redact` / `shop/redact` — **PASS (extended)**

- Existing deletes retained; shop/redact now also clears `PersonalDataAccessLog` + `GdprDataRequestDelivery`.
- Redact path appends privacy access log (best-effort).

### 3. Retention lifecycle — **PASS (staging)**

- `AppSettings.privacySettings` with documented defaults.
- `privacy-retention.server.ts` dry-run by default; execute gated for staging/local.
- CLI: `scripts/staging/privacy-retention-cleanup.cjs`
- Admin dry-run / staging execute on Privacy page.
- Approved rows preserved when `preserveApprovedRegistrations` is true.

### 4. Personal data access logging — **PASS (staging code)**

- `PersonalDataAccessLog` with sanitized metadata (no raw email/phone/name/address).
- Wired: customer detail view, CSV export, file download, DSAR download, retention, GDPR webhooks, privacy settings mutate.

### 5. Automated approval opt-out — **PASS (staging code)**

- Storefront checkbox `_approvefyOptOutAutoApproval` (Liquid + JS; shown when automated decisions possible).
- `api.register` forces manual approval and stashes opt-out in `customData`.
- Distinct from marketing consent.

### 6. Encryption stance — **documented / justified**

- **No** blanket field-level encryption of Registration PII (provider disk encryption + TLS + access control preferred).
- Field encryption retained for SMTP secrets + DSAR packages.
- Owner must attach provider at-rest encryption attestation for questionnaire honesty.

### 7. Legal / ops drafts — **PASS (drafts; owner placeholders flagged)**

Under `docs/policies/`: Privacy, ToS, Merchant DPA, Retention, DLP, Staff Access, Incident Response, Backup/DR, Subprocessor inventory.

### 8. Schema / migration

- `20261208050000_phase17_pcd_privacy_controls` applied on `approvefy_v2_staging` (**34** migrations).
- Prisma client regenerate hit **EPERM** while Shopify preview held the query engine DLL — restart preview then `node scripts/prisma-generate-safe.cjs --force` before relying on typed Prisma models in that process.

---

## Verification run (2026-12-08)

| Check | Result |
|---|---|
| Isolated `npm test` | **1187/1187 PASS** |
| Rust checkout-validation | **7/7 PASS** |
| `npm run typecheck` | **PASS** |
| `npm run lint` | **PASS** |
| `npm run check:i18n` | **PASS** |
| `npm run check:storefront` | **PASS** |
| `npx react-router build` | **PASS** |
| `npm run build` (includes prisma generate) | **BLOCKED** — query engine DLL locked by preview process (EPERM); restart preview then regenerate |
| Staging migrate deploy Phase 17 | **PASS** (34 migrations) |
| PCD Level 2 probe | Name/Address/Customer **PASS**; Email/Phone **BLOCKED** |

## Regression notes

- Storefront JS grew for opt-out UI (`186704` bytes); Phase 13I / pin tests updated intentionally.
- Migration expectation tests updated 33 → 34.

---

## External blockers (unchanged)

| Blocker | Status |
|---|---|
| Admin GraphQL Email SELECT | **BLOCKED** (`ACCESS_DENIED`) |
| Admin GraphQL Phone SELECT | **BLOCKED** (`ACCESS_DENIED`) |
| Same `client_id` prod + staging | Dashboard grants are **app-wide** |
| Published privacy URL + finalized legal entity | **Owner** |
| Production deploy of Phase 17 | **Not done** (forbidden this phase) |

---

## Related deliverables

- `docs/approvefy-v2-pcd-questionnaire-final-verification.md`
- `docs/approvefy-v2-pcd-production-release-checklist.md`
- Prior audit: `docs/approvefy-v2-pcd-compliance-audit-report.md`
