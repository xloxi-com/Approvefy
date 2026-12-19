# Approvefy V2 — Phase 04 Report
## Verified B2B Company Approval, Reconciliation, Revocation & Safe Retry Engine

> **Status:** COMPLETE (Isolated Local Staging Only — Zero Production Changes)
> **Date:** 2026-12-04
> **Branch:** `feature/approvefy-v2` (branched from `main` at `3b06b8042f8036f78a3751681fd55b03c0c2e764`, `main` unchanged)
> **Staging PostgreSQL:** `17.9` at `127.0.0.1:55433` (`approvefy_v2_staging`, `27/27` migrations applied, zero new migrations required in Phase 04)
> **Production Deployment / Mutations:** NOT AUTHORIZED — NOT RUN

---

## 1. Executive Summary

Phase 04 implements a deterministic, lease-protected, tenant-scoped **Verified B2B Company Approval, Reconciliation, Revocation & Safe Retry Engine** in the isolated local staging environment without adding any database migrations or modifying any production asset.

All company approval and revocation entry points (manual list-page, bulk list-page, customer detail-page, and storefront auto-approval) are now unified through one authoritative orchestration service (`app/lib/b2b-approval-engine.server.ts`). No company registration can transition to `status = "approved"` or trigger an approval email until Shopify customer, company, company location, company contact, and an **explicit ordering-capable role** (`"Ordering only"` or `"Location admin"`, verified with full pagination) are independently re-queried and confirmed in Shopify.

---

## 2. Official Shopify Admin GraphQL API Validation (API `2026-01`)

All **23 GraphQL queries and mutations** introduced or updated across `app/lib/shopify-b2b-capabilities.server.ts` and `app/lib/b2b-approval-engine.server.ts` were validated against the official Shopify Admin GraphQL `2026-01` schema using the Shopify Dev schema validator (`scripts/validate.mjs --api admin --version 2026-01`):

- **Result:** **23 / 23 VALID** (zero invented fields, arguments, or mutations).
- **Schema Correction Applied:** Replaced invalid `Company.orderCount` with official `Company.ordersCount { count }` in `app/lib/b2b-approval-engine.server.ts` and `app/models/approval.server.ts` (`isShopifyCompanySafeToDelete`).
- **Validated Operations:**
  - Capability & Plan Inspection: `shop { plan { shopifyPlus publicDisplayName } customerAccountsV2 { customerAccountsVersion loginRequiredAtCheckout } }`, read-only `companies(first: 1)` probe.
  - Customer & Company Lookup: `V2CustomerCompanyProfiles`, `V2CustomersByEmail`, `V2CompanySnapshot`, `V2CompanyContactRolesPage`, `V2CompanyLocationsPage`, `V2CompanyContactsPage`, `V2CompaniesSearch`.
  - Company / Contact / Role Mutations: `V2CustomerCreate`, `V2CompanyCreate`, `V2CompanyLocationCreate`, `V2CompanyAssignCustomerAsContact`, `V2CompanyAssignMainContact`, `V2CompanyContactAssignRoles`, `V2CompanyContactRevokeRoles` (`revokeAll: false`, scoped IDs only), `V2CompanyLocationUpdate`, `V2CompanyLocationTaxSettingsUpdate`.
  - Independent Verification & Tagging: `V2CompanyContactVerify`, `V2CompanyContactVerifyPage`, `V2CustomerTagsBatch`, `V2CustomerTagsRemove`, `V2CustomerTagsAdd`.
- **Production API Version & OAuth Scopes:** Unchanged (`shopify.app.toml` and `shopify.app.customer-b2b.toml` untouched).
- **Error Classification:** `classifyAndSanitizeShopifyError` explicitly distinguishes `UNSUPPORTED_B2B_PLAN`, `MISSING_PERMISSION_SCOPE`, `PROTECTED_CUSTOMER_DATA`, and `TEMPORARY_API_ERROR` while stripping raw tokens, passwords, connection strings, and GraphQL stack traces.

---

## 3. Persistent 10-State Approval State Machine

Built strictly on the additive Phase 03C columns (`approvalState`, `approvalError`, `approvalVerifiedAt`, `approvalOperationId`, `approvalVersion`, `approvalLeaseExpiresAt`, `shopifyCompanyId`, `shopifyCompanyLocationId`, `shopifyCompanyContactId`, `registrationType`) plus structured workflow metadata under internal customData key `_approvefyV2Workflow`.

Public `Registration.status` values (`pending`, `approved`, `denied`) are **fully preserved** without renaming or breaking existing consumers.

```mermaid
stateDiagram-v2
    [*] --> pending
    pending --> approval_in_progress : Atomic Lease Claim
    pending --> revocation_in_progress : Reject Lease Claim
    approval_in_progress --> verification_in_progress : Role Assigned (Fenced)
    approval_in_progress --> recoverable_failure : Temporary API Error / Timeout
    approval_in_progress --> permanent_failure : Unsupported Plan / Validation Error
    approval_in_progress --> manual_review_required : Ambiguous Company / External ID Conflict
    verification_in_progress --> verified_approved : Independent Re-Query Verified + Fenced Commit
    verification_in_progress --> recoverable_failure : Verification Mismatch / Timeout
    verification_in_progress --> manual_review_required : Ownership Mismatch
    recoverable_failure --> approval_in_progress : Safe Retry (Reconciles Prior State)
    recoverable_failure --> revocation_in_progress : Reject
    manual_review_required --> approval_in_progress : Merchant Explicit Company Resolution
    manual_review_required --> revocation_in_progress : Reject
    verified_approved --> revocation_in_progress : Revoke Approval Lease Claim
    verified_approved --> recoverable_failure : Reconciliation Drift Detected
    verified_approved --> manual_review_required : Unexpected Company Membership Detected
    revocation_in_progress --> revocation_completed : Revocation Verified + Fenced Commit
    revocation_in_progress --> revocation_failed : Partial/Failed Revocation
    revocation_failed --> revocation_in_progress : Safe Retry Revocation
    revocation_completed --> approval_in_progress : Re-Approve
```

---

## 4. Atomic Locking, Fencing & 15-Step Verified Approval Pipeline

### 4.1 Concurrency & Stale Worker Fencing (`app/lib/b2b-persistence.server.ts`)
- `claimApprovalOperationLease`: Single atomic conditional `updateMany` scoped to `(id, shop)` checking version and lease expiry (`approvalLeaseExpiresAt IS NULL OR approvalLeaseExpiresAt <= now`). Mutual exclusion blocks concurrent approve+approve and approve+reject races with `LEASE_ACTIVE`.
- `advanceFencedApprovalOperation`: Every intermediate persistence checkpoint and final commit requires `(id, shop, approvalOperationId, approvalVersion)` and increments `approvalVersion`. If a worker stalls past lease expiry and another worker claims the lease, the stale worker is deterministically fenced (`STALE_WORKER_FENCED`), writes nothing to PostgreSQL, and sends zero emails.
- **Zero long-running database transactions** are held across Shopify GraphQL network calls.

### 4.2 Authoritative 15-Step Ordering (`executeVerifiedCompanyApproval`)
1. Authenticate merchant & enforce tenant ownership `(registrationId, shop)`.
2. Validate registration eligibility (skip already verified unless explicit re-verification).
3. Atomically claim bounded operation lease (`approvalOperationId`, `approvalVersion`, `approvalLeaseExpiresAt`).
4. Resolve or safely create Shopify customer (exact email match; ambiguous multi-customer email stops in `manual_review_required`).
5. Safe existing company matching or creation:
   - Never selects `companyContactProfiles[0]` blindly.
   - Never overwrites unrelated existing companies or reuses a company solely on customer email.
   - Stops in `manual_review_required` (recording `candidateCompanies`) when customer belongs to multiple companies or an unrelated company, or when `externalId` collides.
   - Reconciles pending `companyCreate` timeouts via `externalId` / exact company name BEFORE retrying creation, preventing duplicate companies; ambiguous multi-match timeouts halt in `manual_review_required` (`AMBIGUOUS_REMOTE_CREATE`).
6. Resolve or safely create company location (paginated lookup; multi-location ambiguity requires explicit selection).
7. Resolve or assign company contact (paginated lookup).
8. Immediately persist verified intermediate Shopify IDs (`customerId`, `shopifyCompanyId`, `shopifyCompanyLocationId`, `shopifyCompanyContactId`) via fenced dual-write.
9. Discover explicit ordering-capable role across paginated `company.contactRoles` (`"Ordering only"` or `"Location admin"` ONLY — zero arbitrary fallback) and assign via `companyContactAssignRoles`, recording exact `grantedRoleAssignmentIds`.
10. Transition to `verification_in_progress` and independently re-query Shopify (`V2CompanyContactVerify` + paginated `V2CompanyContactVerifyPage`) verifying exact customer, company, location, and active ordering role.
11. Apply buyer experience settings, payment terms, tax configuration, address, and additive CTI metafields.
12. Apply authorized approval tags (`V2CustomerTagsBatch`) **only after** B2B verification passes, recording `grantedApprovalTags`.
13. Commit final `status = "approved"`, `approvalState = "verified_approved"`, `approvalVerifiedAt`, and release lease via fenced `advanceFencedApprovalOperation`.
14. Dispatch post-commit approval notification (`dispatchRegistrationNotification`), cleanly separated from approval success and protected against duplicate automatic sends during retries.
15. Append sanitized `ApprovalAuditLog` events (deduplicated per `(shop, registrationId, operationId, eventType, newState, outcome)`).

---

## 5. Company-Aware Reconciliation & Scoped Revocation

### 5.1 Read-Only Company Reconciliation (`reconcileCompanyRegistration`)
- Never approves a company registration via email match, customer tags, or stored IDs alone.
- Never auto-grants purchasing permissions or auto-creates companies during reconciliation.
- Explicitly detects `MISSING_CUSTOMER`, `MISSING_COMPANY`, `MISSING_CONTACT`, `MISSING_LOCATION`, `REVOKED_ORDERING_PERMISSION`, `STALE_SHOPIFY_IDS`, `UNEXPECTED_COMPANY_MEMBERSHIP`, and `PARTIAL_PREVIOUS_APPROVAL`, updating `approvalState` safely without clobbering active leases.
- Legacy non-company wholesale registrations preserve existing tag-based reconciliation.

### 5.2 Scoped Idempotent Revocation (`executeRejectionOrRevocation`)
- Coordinates via the same atomic lease as approvals (preventing approve/reject races).
- Revokes **only** Approvefy-tracked `grantedRoleAssignmentIds` via `companyContactRevokeRoles(..., revokeAll: false)`.
- Removes **only** Approvefy-managed `grantedApprovalTags`, preserving unrelated merchant tags (e.g. VIP tags).
- Independently re-queries Shopify to verify targeted roles were removed AND detects whether independent merchant-assigned permissions still remain (`independentPermissionsRemaining: true`), surfacing an explicit warning in Admin UI rather than falsely claiming complete access removal.
- **Never deletes a shared company** during rejection, revocation, or failed-approval compensation. Preserves all Phase 03B deletion safety controls (`isShopifyCompanySafeToDelete`).
- Tracks failed revocations in `revocation_failed` with safe retry (`Retry revocation`), withholding rejection emails until revocation succeeds.

---

## 6. Safe Notifications & External SMTP Guarantees

- Approval emails fire **strictly after** verified PostgreSQL commit (`status = "approved"`). Failed or fenced operations send **0 emails**.
- Rejection emails fire **strictly after** confirmed rejection/revocation commit. Failed revocations send **0 emails**.
- Automatic retries deduplicate notifications using persisted `approvalEmailOperationId` / `rejectionEmailOperationId` & delivery status inside `_approvefyV2Workflow`.
- SMTP delivery failures are recorded cleanly without rolling back a verified B2B approval; merchants can trigger manual resend (`Resend approval email` / `Resend rejection email`) without repeating company creation or approval mutations.
- **External SMTP Delivery Guarantee Boundary (Documented):** External merchant SMTP servers (and SMTP relay networks) provide best-effort transport handoff (`250 OK` acceptance), not end-to-end inbox-delivery atomicity with PostgreSQL. If a network drop occurs *after* SMTP `DATA` acceptance but *before* the TCP acknowledgment reaches Approvefy, delivery status is marked `failed` (ambiguous) and logged to `ApprovalAuditLog`, leaving retry under explicit merchant control rather than blind automatic re-sending.
- All staging tests use mocked/disabled notification adapters — **zero real customer emails were sent**.

---

## 7. Admin UI Updates (Shopify Polaris Web Components)

Updated `app/routes/app.customers._index.tsx` and `app/routes/app.customers.$id.tsx` using established `<s-badge>`, `<s-banner>`, `<s-button>`, `<s-button-group>`, `<s-choice-list>`, and `<s-modal>` components:

- **Clear Status Badges (`describeApprovalStatusForAdmin`):** `Pending`, `Processing approval`, `Approved and verified`, `Approval failed`, `Manual review required`, `Revocation pending`, `Revocation failed`, `Rejected`.
- **Contextual Safe Actions:**
  - `Approve` (disabled while operation active or form invalid)
  - `Retry approval` (shown **only** for eligible `recoverable_failure` or expired lease)
  - `Review company association` (opens modal listing `candidateCompanies` + "Create a new separate company")
  - `Reject` / `Revoke approval` (requires explicit `<s-modal>` confirmation dialog)
  - `Retry revocation` (shown **only** on `revocation_failed` or expired revocation lease)
  - `Refresh verification status` (triggers read-only `reconcileCompanyRegistration`)
- **Activity & Diagnostics:** Displays sanitized error banners, `Verified at` timestamp, independent-permissions-remaining warning, and recent sanitized `ApprovalAuditLog` entries. Never exposes raw GraphQL errors, tokens, DB credentials, or passwords.

---

## 8. Strict B2B Mode Foundation (`app/lib/shopify-b2b-capabilities.server.ts`)

- Opt-in only; `strictB2bMode` defaults to `false` for all existing and new merchants.
- `validateAndSaveB2bAccessSettings` enforces verified Shopify Plus plan + active B2B Companies API access + `NEW_CUSTOMER_ACCOUNTS` before enabling.
- Explicitly sets `phase05CheckoutValidationActive: false`; no native Cart & Checkout Validation Function is deployed or advertised in Phase 04.

---

## 9. Exact Files Changed in Phase 04

### Created
- `app/lib/b2b-approval-state.ts` — 10-state machine, transition validator, error classifier & secret sanitizer, workflow metadata helpers, Admin UI status/action descriptor.
- `app/lib/shopify-b2b-capabilities.server.ts` — Shopify Plus / B2B Companies / Customer Accounts capability inspector & Strict B2B Mode capability validator.
- `app/lib/b2b-approval-engine.server.ts` — Authoritative 15-step verified company approval, read-only reconciliation, scoped idempotent revocation, and post-commit notification engine.
- `tests/security/phase04-b2b-approval-engine.test.mjs` — 18 comprehensive Phase 04 unit + real local PostgreSQL `17.9` + mocked Shopify GraphQL integration tests.
- `docs/approvefy-v2-phase-04-report.md` — This report.

### Updated
- `app/lib/b2b-persistence.server.ts` — Added atomic `claimApprovalOperationLease` and version-fenced `advanceFencedApprovalOperation`.
- `app/lib/form-customer-tags.ts` — Excluded all `_approvefy*` keys (including `_approvefyV2Workflow`) from public custom fields/notes; hardened `mergeUniqueCustomerTags` against nullish groups.
- `app/lib/shopify-company.server.ts` — Delegated `approveCompanyRegistration` to `executeVerifiedCompanyApproval`; removed blind `companyContactProfiles[0]` and `contactRoles[0]` fallbacks.
- `app/models/approval.server.ts` — Unified `approveCustomer`, `denyCustomer`, and `reconcileRegistrationApprovalFromShopify` through the Phase 04 engine for `db-*`, numeric, and GID identifiers; exposed V2 status fields; updated `isShopifyCompanySafeToDelete` to `ordersCount { count }`.
- `app/routes/api.register.tsx` — Routed company auto-approval through the verified engine; prevented email/tag-only fallback reconciliation and duplicate approval emails.
- `app/routes/app.customers._index.tsx` — Unified list/bulk actions (`APPROVE`, `RETRY_APPROVAL`, `DENY`, `RETRY_REVOCATION`, `REFRESH_VERIFICATION`) with Polaris V2 status badges and duplicate-action locks.
- `app/routes/app.customers.$id.tsx` — Unified detail-page intents (`save`, `retryApproval`, `resolveCompanyAssociation`, `revokeApproval`, `retryRevocation`, `refreshVerification`, `resendApproval`, `resendRejection`) with Polaris confirmation & company-review modals and activity log.
- `tests/security/phase03b-security-remediation.test.mjs` — Updated static ordering-role regression check to follow `shopify-company.server.ts` -> `b2b-approval-engine.server.ts` delegation.
- `docs/approvefy-v2-checkpoint.md` — Updated roadmap checkpoint to Phase 04 COMPLETE.

### Explicitly Unchanged (Verified)
- `.env`, `vercel.json`, `Dockerfile`, `shopify.app.toml`, `shopify.app.customer-b2b.toml`, `prisma/schema.prisma`, all `27/27` `prisma/migrations/*`, `main` (`3b06b8042f8036f78a3751681fd55b03c0c2e764`), and all off-repo encrypted production backups.

---

## 10. Automated Verification Evidence (Real vs. Mocked)

| Verification Suite | Environment | Result | Notes |
|---|---|---|---|
| **Existing Security, Storefront & Phase 03A–03C Tests** | Local Node 22 + Real Local PG `17.9` | **105 / 105 PASS** | Zero regressions |
| **New Phase 04 Unit Tests** | Local Node 22 | **5 / 5 PASS** | State machine, strict ordering role discovery, error classification/sanitization, Admin retry gating, Strict B2B capability validation |
| **New Phase 04 DB + GraphQL Integration Tests** | **Real Local PostgreSQL `17.9`** (`approvefy_v2_staging`) + **Mocked Shopify GraphQL** | **13 / 13 PASS** | Full 15-step approval, pagination, missing/wrong role, unrelated/multi-company manual review, atomic lease mutual exclusion, expired lease recovery, stale worker fencing, mid-flight crash & `companyCreate` timeout reconciliation (including ambiguous multi-match halt), missing company/location/contact detection, email/tag-only rejection & drift reconciliation, scoped revocation preserving unrelated tags/roles & shared company, cross-tenant rejection, email ordering & deduplication, audit idempotency, legacy wholesale compatibility, GDPR redaction |
| **Total Automated Tests (`npm test`)** | Local Staging | **123 / 123 PASS** | `0` failed, `0` skipped |
| **TypeScript (`npm run typecheck`)** | Local | **PASS** | `0` errors |
| **ESLint (`npm run lint`)** | Local | **PASS** | `0` errors, `0` warnings |
| **Prisma Validation & Status** | Local Staging (`approvefy_v2_staging`) | **PASS** | Schema valid, `27/27` migrations UP TO DATE |
| **Isolated Production Build** | `scripts/run-isolated.cjs npm run build` | **PASS** | Client + SSR bundles built cleanly |
| **Real Shopify B2B Integration Tests** | Live Shopify Plus B2B Dev Store | **NOT RUN** | No separately authorized isolated Shopify B2B development store connected; mocked GraphQL responses are **not** represented as live Shopify runtime proof |

---

## 11. Remaining Production Security Release Blockers (Not Remediated Under Phase 04)

These confirmed production exposures remain **PENDING** separate explicit owner authorization and **must not** be silently deferred to Phase 07:

1. **Unsafe `vercel.json` Public Cache Override:** Static `Cache-Control: public, s-maxage=300` on `/api/config` risks cross-tenant/CDN caching. Reviewed patch prepared in Phase 03B; apply in Urgent Production Containment Release.
2. **Four Overly Permissive Public Supabase Storage Policies (`b2b-uploads`):** Public `INSERT`/`UPDATE`/`DELETE`/`SELECT` policies remain active on production Storage. Execute two-step containment: drop 3 public write policies immediately, then drop public `SELECT` & flip `public = false` immediately after deploying authenticated proxy download routes.
3. **Production `APPROVEFY_ENCRYPTION_KEY` Configuration:** Configure dedicated production encryption key in Vercel env prior to new AES-GCM writes (legacy AES-CBC records remain backward-compatible via `SHOPIFY_API_SECRET`).
4. **Real Non-Production Supabase Storage RLS Integration Testing:** Provision an isolated non-production Supabase project to execute live PostgREST + Storage RLS verification (distinct from local PG `17.9` RLS tests).
5. **44 Reported Dependency Security Advisories:** (`1` critical, `33` high, `9` moderate, `1` low) — schedule controlled maintenance PRs with lockfile audit (never `npm audit fix --force`).
6. **Unverified Supabase PITR Retention:** **`UNVERIFIED`** — requires owner confirmation in Supabase Dashboard.

**Recommended Release Order:**
1. Urgent Production Security Containment Release (`vercel.json`, `APPROVEFY_ENCRYPTION_KEY`, Phase 03B authenticated file proxy + two-step `b2b-uploads` Storage lockdown).
2. Controlled dependency security upgrade PRs + live non-production Supabase RLS & Shopify Plus B2B Dev Store verification.
3. Phase 03C additive migration + Phase 04 Verified B2B Approval Engine rollout (backward-compatible, Strict B2B disabled by default).
4. Phase 05 Native Cart & Checkout Validation Function rollout (opt-in Strict B2B enforcement).

---

## 12. Rollback Instructions

Because Phase 04 introduces **zero database migrations** and preserves all existing public `Registration.status` values (`pending`, `approved`, `denied`) and legacy wholesale behavior:

1. **Code Rollback:** Revert Phase 04 commits on `feature/approvefy-v2` (or reset `feature/approvefy-v2` to the Phase 03C checkpoint).
2. **Database:** No schema rollback required; additive Phase 03C columns and `_approvefyV2Workflow` keys are safely ignored by Phase 03C code.
3. **Staging Reset (if desired):** Re-run `node scripts/staging/setup-local-staging.cjs` to recreate the clean synthetic local staging DB.

---

## 13. Exact Phase 05 Requirements (Do Not Start Without Explicit Authorization)

Phase 05 — **Native Shopify Cart & Checkout Validation Function & Strict B2B Checkout Enforcement** requires:
1. Explicit owner authorization to begin Phase 05.
2. Creation of a Shopify Cart & Checkout Validation Function extension (`extensions/b2b-checkout-validation`) enforcing server-side checkout rules when `AppSettings.b2bAccessSettings.strictB2bMode === true` (using verified Shopify B2B `purchasingCompany` / customer buyer identity in Function input — never trusting storefront JS, Liquid, or customer tags alone).
3. Admin UI controls in `app/routes/app.settings.tsx` to inspect verified B2B capabilities and toggle Strict B2B Mode (remaining disabled by default) + manage Function validation activation (`validationCreate` / `validationUpdate` validated against official Shopify Admin GraphQL schema).
4. Automated Function unit/WASM tests + isolated staging verification + explicit Shopify Plus B2B dev-store test plan.
