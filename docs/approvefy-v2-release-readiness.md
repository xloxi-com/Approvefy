# Approvefy V2 — Final Release Readiness & App Store Compliance Review

> **Date:** 2026-12-04 | **Branch:** `feature/approvefy-v2` | **Target API:** `2026-10`

---

## 1. Explicit Release Gate Status (Honest Separation)

| Gate | Status | Basis |
|---|---|---|
| **DEVELOPMENT COMPLETE** | **YES** | All Phase 01–07 core engineering items implemented on `feature/approvefy-v2` |
| **LOCAL VERIFICATION COMPLETE** | **YES** | `178/178` app tests, `6/6` Rust tests, `2026-10` WASM (`46,283` B), real local Chromium fixture, typecheck, lint, Prisma (`27/27`), isolated build PASS |
| **LIVE INTEGRATION VERIFIED** | **NO (BLOCKED)** | Real Shopify Plus B2B, live WASM checkout, live Shopify OTP, and real non-production Supabase RLS tests are **NOT RUN** |
| **PRODUCTION SECURITY READY** | **NO (BLOCKED)** | Urgent production containment (Vercel `/api/config` cache override, 4 prod `b2b-uploads` Storage policies, `APPROVEFY_ENCRYPTION_KEY`, PITR confirmation) is pending execution |
| **READY FOR PRODUCTION RELEASE** | **NO (BLOCKED)** | Blocked until LIVE INTEGRATION VERIFIED + PRODUCTION SECURITY READY are both **YES** |

---

## 2. Final Feature Completeness Matrix (Phase 01–07)

| Feature | Local Dev & Tests | Live Dev-Store Verified | Backward Compatible |
|---|---|---|---|
| Standard / Multi-Step / B2B Company Registration | PASS | NOT RUN | YES |
| Form Builder, Appearance, Translations, File Uploads | PASS | NOT RUN | YES |
| Email Templates, SMTP (Key-Rotation Safe), Billing, Analytics | PASS | NOT RUN | YES |
| Verified Company Approval, Retry, Reconciliation, Scoped Revocation | PASS | NOT RUN | YES |
| Crash-Safe Commit-Before-Grant + Outbox Recovery + Tombstones | PASS | NOT RUN | YES |
| Native Checkout Validation (`2026-10` WASM: Off / Legacy Tag / Opt-In Strict B2B) | PASS | NOT RUN | YES (Strict B2B Off by default) |
| Custom Login / Register Tabs + Official Shopify OTP + Classic Compatibility | PASS | NOT RUN | YES |
| GDPR Compliance Webhooks (`data_request`, `customers/redact`, `shop/redact`) | PASS | NOT RUN | YES |
| **Login to See Price** (Phase 01 Gap) | **NOT IMPLEMENTED** | N/A | Deferred sub-stage (see §3) |
| **Login/Approval-Based Add to Cart Hiding** | **UX PARTIAL** | N/A | Checkout enforced natively; theme button hiding is optional UX sub-stage |

---

## 3. Missing / Deferred Feature Specification: Login to See Price & Add to Cart Visibility

- **Honest Security Boundary:** Theme-level Liquid/CSS price hiding (`{% unless customer %}`) is strictly **cosmetic UX** — product prices remain publicly readable via `/products/<handle>.js`, `/collections/all/products.json`, and Storefront API.
- **Confidential B2B Price Protection:** Requires Shopify Plus **B2B Catalogs / Price Lists** (and Markets/publication gating), NOT theme CSS hiding.
- **Acceptance Criteria if Authorized as Post-V2 Sub-Stage:**
  1. Merchant opt-in toggle in Admin Settings (explicitly labeled as storefront UX hiding vs Shopify Plus Catalog pricing).
  2. Theme App Embed snippet hiding price/Add-to-Cart blocks for unauthenticated/unapproved visitors with accessible "Sign in / Register to view wholesale pricing" CTA linking to the Approvefy Login/Register block.
  3. Zero breaking impact on approved customers or search/SEO schema where merchant disables hiding.

---

## 4. Shopify App Store Compliance Review (Local Audit + Owner Checklist)

| Requirement | Local Code Status | Owner Dashboard Verification Required |
|---|---|---|
| Embedded App Auth & Expiring Offline Tokens | `future.expiringOfflineAccessTokens: true`, App Bridge v4, Polaris Web Components | Confirm Partner Dashboard app URL & redirect URLs match production |
| Protected Customer Data (PCD) | Minimal customer fields, graceful PCD fallback, no PII in logs | Confirm Level 1 & Level 2 PCD approval in Partner Dashboard |
| OAuth Scopes | `read_customers`, `write_customers`, `read_companies`, `write_companies`, `read_validations`, `write_validations`, `read_themes` (+ optional `write_themes` with retirement plan) | Confirm updated scopes & merchant reauthorization prompt during V2 rollout |
| GDPR Compliance Webhooks | Raw-body HMAC verified, idempotent, cleans `RegistrationFile` + `ApprovalAuditLog` | Confirm compliance webhook URLs registered in Partner Dashboard |
| Billing Compliance | Shopify Billing API (`appSubscriptionCreate`) | Verify production billing test mode is `false` |
| Storefront Network Access Declaration | Preserved in production `shopify.app.toml` (untouched) | Verify `app_proxy` & network access declarations in Partner Dashboard |
| Customer Accounts & Checkout Function | Official Shopify OTP handoff (zero password/OTP interception); `2026-10` Function (`46.3 KB`, `< 256 KB` limit) | Verify Function deployment & Partner listing screenshots |
| Privacy Policy & Terms of Service | `docs/privacy-policy.md`, `docs/terms-of-service.md` present | Confirm live hosted URLs match Partner Dashboard listing |

> **Notice:** This is a technical pre-submission audit, **NOT** Shopify App Store approval or compliance certification.

---

## 5. Production Release Blockers & Preserved Release Roadmap (Updated Phase 08A)

### Preserved Release Roadmap
- **Phase 08A:** Production security hotfix preparation & release safety verification — **COMPLETE (LOCAL ONLY)** (`hotfix/approvefy-production-security`, `10/10` tests PASS on 26-migration local PG `17.9`; V2 preserved at `178/178` PASS).
- **Phase 08B:** Separately authorized production security hotfix rollout — **PENDING OWNER APPROVAL** (`docs/approvefy-production-hotfix-deployment-checklist.md`).
- **Phase 08C:** Real isolated Shopify & Supabase integration verification — **MANDATORY V2 GATE (NOT RUN)**.
- **Phase 08D:** Optional/required V2 feature completion — wire scheduled Vercel Cron (`CRON_SECRET`) + admin manual trigger for `syncPendingCheckoutGrantOutbox`, plus Login to See Price & login-based Add to Cart UX.
- **Phase 08E:** Final release verification.
- **Phase 09:** Separately authorized V2 production release — **BLOCKED**.

### Open Release Blockers
1. **Execute Phase 08B Production Security Hotfix Rollout** (`docs/approvefy-production-hotfix-deployment-checklist.md`): fresh pre-deploy encrypted backup, `APPROVEFY_ENCRYPTION_KEY`, hotfix + `vercel.json` deploy, drop 4 permissive `b2b-uploads` Storage policies, flip `b2b-uploads` `public = false`.
2. **Confirm Supabase Plan & PITR Retention** in Supabase Dashboard (currently `UNVERIFIED`), plus confirm Vercel Production commit matches `3b06b80`.
3. **Wire Automated Serverless Recovery Trigger for V2 `syncPendingCheckoutGrantOutbox` (Phase 08D Gate):** Outbox persistence & recovery logic pass local tests, but Vercel Cron / admin reconciliation endpoint is not yet wired to execute `syncPendingCheckoutGrantOutbox` automatically in production.
4. **Authorize & Run Live Isolated Dev-Store & Non-Prod Supabase Integration Tests (Phase 08C):** Real Shopify Plus B2B, live `2026-10` WASM checkout, live Shopify OTP, Classic account compatibility, and real non-production Supabase RLS verification.
5. **Review Legacy Data Decisions:** Legacy `Registration.passwordHash` retirement schedule, plus 2 historical missing Storage references & 3 unreferenced Storage objects.
