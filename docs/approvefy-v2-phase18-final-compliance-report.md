# Approvefy V2 — Phase 18 Final PCD Compliance and Release Readiness

> **Date:** 2026-12-08  
> **Branch:** `feature/approvefy-v2`  
> **Store:** `test-kqnmlfaz.myshopify.com` (isolated staging only)  
> **Method:** Code, terminal, HTTP/API verification. No GUI / Computer Use / CDP. No production writes, commit, push, merge, deploy, or Shopify review submission.

---

## Readiness verdicts

| Gate | Verdict | Why |
|---|---|---|
| **Staging** | **READY** | Full `npm run build` PASS after Prisma DLL unlock; staging DB **35/35**; isolated suite **1192/1192**; Rust **7/7**; typecheck/lint/i18n/storefront PASS; Phase 17/18 privacy + DPA controls tested; isolated preview restarted on `test-kqnmlfaz` |
| **Production release** | **NOT READY** | Phase 17/18 undeployed; owner legal placeholders; no production migrate/backup authorization this phase |
| **Shopify PCD review** | **NOT READY** | Email/Phone Level 2 **ACCESS_DENIED**; unpublished Privacy URL; production not on Phase 17/18; owner attestations incomplete |

Email/Phone ACCESS_DENIED is a Partner Dashboard permission gate. Request approval using Name/Address evidence and stated purpose — **not** a circular prerequisite for filing that request. Do not bypass PCD restrictions.

---

## 1. Build blocker resolution

| Step | Result |
|---|---|
| Stop only isolated `run-shopify-dev-isolated` process tree | **PASS** (PID tree terminated; unrelated processes left alone) |
| `prisma generate` / `npm run build` | **PASS** (`BUILD_EXIT=0`) |
| Restart isolated preview `--store=test-kqnmlfaz.myshopify.com` | **PASS** (runner alive; staging DB `127.0.0.1:55433/approvefy_v2_staging`; billing test-only; outbound email suppressed) |

**Hardening:** `scripts/staging/run-staging-prisma.cjs` now overrides `SHOPIFY_CLIENT_ID` / API key to non-prod placeholders so an inherited shared Partner client_id from the isolated preview cannot trip the db-migrate safety guard during fresh-migration bootstrap tests.

---

## 2. Security verification (staging evidence)

### Encryption at rest and in transit

| Control | Status | Evidence |
|---|---|---|
| TLS in transit (app ↔ Shopify / browsers) | **Implemented (staging + expected prod)** | HTTPS app URLs; Shopify Admin GraphQL over TLS |
| Field encryption of Registration PII | **Intentionally not applied** | Justified: provider disk encryption + TLS + access control; blanket field crypto deferred |
| AES-256-GCM `enc:v2` for SMTP secrets | **PASS (code + crypto suite)** | `crypto.server.ts` purpose `smtp` |
| AES-256-GCM `enc:v2` for DSAR packages | **PASS (Phase 17 tests)** | purpose `gdpr-dsar`; AAD domain separation |
| Provider disk encryption attestation | **OWNER CONFIRM (S1)** | Not inventable; questionnaire #9 honesty depends on it |

**Shopify requirement alignment:** Official PCD Level 1 requires encrypt data at rest and in transit. Transit is satisfied by TLS. At-rest for Registration PII relies on **infrastructure encryption** (Postgres/object storage). That **can** satisfy Shopify if the owner attaches provider attestation; app-level field encryption of all Registration rows is **not** claimed as the compliance mechanism.

### Private storage, RLS, tenant isolation, encrypted backups

| Control | Staging | Production |
|---|---|---|
| Local private storage adapter | **PASS** (isolated `_approvefy-v2-staging/storage`) | Remote private bucket deploy **NOT VERIFIED** this phase |
| RLS on privacy tables | **PASS** (Phase 17/18 migrations `ENABLE ROW LEVEL SECURITY` + `REVOKE`) | Needs migrate |
| Tenant shop scoping on DPA / DSAR / access logs | **PASS** (normalizeTenantShop + shop filters) | Needs deploy |
| Encrypted backups (AFYENC1 + provider) | Policy draft + prior Phase 02D rehearsal | Restore drill / ongoing attestation **OWNER (S2–S4)** |

### DSAR (customers/data_request)

| Requirement | Status |
|---|---|
| Package encryption (`gdpr-dsar`) | **PASS** staging code + tests |
| Key management (`APPROVEFY_ENCRYPTION_KEY`) | **PASS** fail-closed without key; DSAR soft-fails encrypt while webhook still ACKs |
| Expiration (`privacySettings` DSAR TTL) | **PASS** defaults in code |
| Authenticated Admin download (`/app/privacy`) | **PASS** session-gated; no public token URL |
| Merchant notification without PII/tokens | **PASS** contract tests; Resend optional — owner S19 for prod |
| Tenant isolation | **PASS** |

### Mandatory privacy webhooks

| Topic | Staging code | Live prod fire |
|---|---|---|
| `customers/data_request` | **PASS** (fulfill + encrypt + notify) | **NOT VERIFIED** |
| `customers/redact` | **PASS** | **NOT VERIFIED** |
| `shop/redact` | **PASS** (includes `PersonalDataAccessLog`, `GdprDataRequestDelivery`, `MerchantAgreementAcceptance`) | **NOT VERIFIED** |
| HMAC | **PASS** (existing suite) | **NOT VERIFIED** |
| Retries / delivery deadlines | Shopify-side delivery; app ACKs matched counts even on encrypt failure | Ops SLA owner |

### Retention scheduling (no production cleanup)

| Item | Status |
|---|---|
| Dry-run default | **PASS** |
| Execute gated (staging/local allow) | **PASS** |
| Production cleanup this phase | **NOT ENABLED** (forbidden) |
| Approved-row preserve flag | **PASS** |

### Staff access, access logs, export security

| Item | Status |
|---|---|
| App staff login | N/A — Shopify Admin session only |
| `PersonalDataAccessLog` on view/export/file/DSAR/retention/webhooks | **PASS** staging wiring + tests |
| Export/download require authenticated admin | **PASS** route contracts |
| Publisher console MFA / role inventory | **OWNER (S6–S10)** — questionnaire #13/#14 |

### Unresolved Phase 17 security gaps (still open)

1. Admin GraphQL **Email** / **Phone** Level 2 SELECT **ACCESS_DENIED** (external permission).  
2. Provider at-rest encryption attestation not attached (owner).  
3. Production deploy + migrate of Phase 17/18 not done.  
4. Live production privacy webhook fire not verified.  
5. IR contacts / tabletop / org DLP / staff MFA attestations incomplete (owner).  
6. Published Privacy Policy URL without placeholders (owner).

---

## 3. Legal and policy preparation

All drafts under `docs/policies/` reviewed. Publication-ready **structure** exists; content still contains `[OWNER_CONFIRM:*]` markers. Consolidated owner actions: `docs/approvefy-v2-owner-action-checklist.md`.

| Document | Path | Publishable today? |
|---|---|---|
| Privacy Policy | `docs/policies/privacy-policy.md` | **No** — L1–L6 |
| Terms of Service | `docs/policies/terms-of-service.md` | **No** — L1,L4,L5,L7,L8 |
| Merchant DPA | `docs/policies/merchant-dpa.md` | **No** — L9–L13; in-app version `2026-12-08.v1` |
| Data Retention Policy | `docs/policies/data-retention-policy.md` | **No** — S17,S18 |
| Staff Access Control | `docs/policies/staff-access-control-policy.md` | **No** — S6–S10 |
| DLP Policy | `docs/policies/data-loss-prevention-policy.md` | **No** — S11,S12 |
| Security Incident Response | `docs/policies/security-incident-response-policy.md` | **No** — S13–S16 |
| Backup and DR | `docs/policies/backup-disaster-recovery-policy.md` | **No** — S2–S5 |
| Subprocessor inventory | `docs/policies/subprocessor-inventory.md` | **No** — L11,L12,S20 |

No certifications, signed subprocessors DPAs, or merchant acceptance invente.

---

## 4. Merchant privacy agreement (DPA)

| Capability | Status |
|---|---|
| Versioned acceptance (`CURRENT_DPA_VERSION = 2026-12-08.v1`) | **PASS** |
| Acceptance timestamp + opaque actor id | **PASS** |
| Tenant isolation (`shop` unique with type+version) | **PASS** |
| Access audit via `PersonalDataAccessLog` | **PASS** |
| Privacy page Accept + Home soft banner | **PASS** |
| Silent / auto-accept | **Forbidden** (tests assert) |
| `shop/redact` deletes acceptances | **PASS** |
| Migration RLS | **PASS** (`20261208060000_phase18_merchant_agreement_acceptance`) |

Existing registration/approval flows remain usable without acceptance (banner only).

---

## 5. PCD questionnaire (16 items)

Authoritative matrix: `docs/approvefy-v2-pcd-questionnaire-final-verification.md` (Phase 18 updated).

| Layer | Count of honest “Yes” readiness |
|---|---|
| Staging implemented + tested | Most technical controls **PASS** |
| Production verified | Generally **NOT VERIFIED** / undeployed |
| Owner confirmation required | Legal URLs, encryption attestation, staff MFA, IR, DLP |
| Shopify permission pending | Email + Phone |

Honest App Store PCD review submission **today:** **NOT READY**.

---

## 6. Production release preparation (not executed)

Plan: `docs/approvefy-v2-production-release-plan.md`

Covers: additive migrate to 35, backup/restore checks, backward compatibility, merchant impact (non-blocking DPA banner), deploy sequence, rollback (forward-fix additive tables), post-deploy security smoke, Shopify submission checklist after owner P1–P5.

**Execution this phase:** none.

---

## 7. Final verification results (actual)

| Check | Result |
|---|---|
| `npm run typecheck` | **PASS** |
| `npm run lint` | **PASS** |
| `npm run check:i18n` | **PASS** |
| `npm run check:storefront` | **PASS** |
| `npm run build` | **PASS** |
| Isolated `node scripts/run-isolated.cjs -- npm test` | **1192/1192 PASS** |
| Rust `cargo test` (checkout-validation) | **7/7 PASS** |
| Phase 17 privacy / security behavioral tests | **PASS** (included in suite) |
| Phase 18 merchant DPA tests | **5/5 PASS** |
| Staging `_prisma_migrations` | **35/35** up to date |
| PCD Level 2 probe (cached) | Name/Address **PASS**; Email/Phone **BLOCKED** |
| Production / browser behavior | **Not claimed** |

---

## Deliverables

- `docs/approvefy-v2-phase18-final-compliance-report.md` (this file)
- `docs/approvefy-v2-owner-action-checklist.md`
- `docs/approvefy-v2-production-release-plan.md`
- `docs/approvefy-v2-pcd-questionnaire-final-verification.md` (Phase 18)
- `docs/approvefy-v2-checkpoint.md` (updated)

---

## Safety confirmation

Work limited to `feature/approvefy-v2` and isolated `test-kqnmlfaz`. No production DB/storage changes, no commit/push/merge/deploy, no Shopify review submission, no GUI automation.
