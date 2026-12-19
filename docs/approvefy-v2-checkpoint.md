# Approvefy V2 — Development Roadmap & Phase 07 Checkpoint

> **Last updated:** 2026-12-08 (Phase 18 final PCD compliance **staging READY** / production release **NOT READY** / Shopify PCD review **NOT READY**. Prisma EPERM resolved (stop isolated preview → full `npm run build` → restart). Staging migrations **35/35** (Phase 17 privacy + Phase 18 `MerchantAgreementAcceptance` DPA). Suite **1192/1192**; Rust **7/7**; typecheck/lint/i18n/storefront/`npm run build` **PASS**. Email/Phone Level 2 still **ACCESS_DENIED**. Owner checklist + production release plan prepared (not executed). Reports: `docs/approvefy-v2-phase18-final-compliance-report.md`, `docs/approvefy-v2-owner-action-checklist.md`, `docs/approvefy-v2-production-release-plan.md`, `docs/approvefy-v2-pcd-questionnaire-final-verification.md`, `docs/approvefy-v2-phase17-pcd-remediation-report.md`. No commit / push / deploy / review submit)
>
> **Final E2E approval verification (2026-12-08):** Phone sync via real `approveCustomer` (location phone LIVE; customer phone/email SELECT PCD **BLOCKED**); invalid-phone omit retains Registration.phone + still publishes grant; checkout grant null root cause = wrong AppInstallation probe — real metafield is Customer `$app:approvefy.b2b_checkout_grants`; revoke/retry/CAS/mode contracts verified. Reports: `docs/approvefy-v2-field-mapping-final-verification.md`, `docs/_generated-e2e-approval-phone-grant.json`.
>
> **Field mapping final verification (2026-12-08):** Multi-owner metafields (Customer/Company/CompanyLocation/Approvefy-only) + URL field end-to-end; live synthetic create/read-back on test-kqnmlfaz. Reports: `docs/approvefy-v2-field-mapping-final-verification.md`, `docs/_generated-field-mapping-live-verify.json`.
>
> **Field mapping approval audit (2026-12-08):** Every Form Builder field traced submit→DB→approval→GraphQL 2026-10; FIXED NCA password Liquid/JS/Admin gates + Classic sanitize leak + wholesale `companyId`/`taxId` persistence + native destination UX. Report: `docs/approvefy-v2-complete-field-mapping-approval-audit.md`.
>
> **Complete Appearance functional audit (2026-12-08):** Full control inventory + pipeline matrix; fixed accent focus rings, button hover slate override, 36px control fallbacks, input border-width tokens, radio/checkbox accent; shop-level appearance documented as LIMIT. Report: `docs/approvefy-v2-complete-appearance-functional-audit.md`. Owner visual QA **not** claimed.
>
> **Appearance parity (2026-12-08):** Root cause = `buildThemeCss` exact `#custom-registration-container` missed Liquid block-suffixed roots + incomplete Borderless (bg/radius; unused layout class). Shared selectors, Borderless chrome strip, Admin hide shadow/radius, snapshot `cardLayout`, Liquid/JS first-paint sync. Report: `docs/approvefy-v2-appearance-parity-audit-report.md`. Owner visual QA **not** claimed.
>
> **Customer status borderless UI (2026-12-08):** `.approvefy-status-mode` strips card border/shadow/fill; 56px state-tinted icons; centered heading/body/CTA; suite was **1131/1131**. Report: `docs/approvefy-v2-customer-status-redesign-report.md`.
>
> **Customer status message mismatch fix (2026-12-08):** Root cause = approved panel used CAS `successMessage` (pending post-submit copy). Authoritative `resolveCustomerStatusPresentation` / JS `resolveStatusPresentation`; obsolete stock EN stripped. Report: `docs/approvefy-v2-customer-status-redesign-report.md`.
>
> **Customer status UI redesign (2026-12-08):** Removed yellow/green nested status cards; one `.approvefy-status-panel`; `recoverable_failure` → `approval_processing`; localized EN–PT; manual status refresh; security contracts preserved. Report: `docs/approvefy-v2-customer-status-redesign-report.md`. Owner visual QA **not** claimed.
>
> **B2B approval failure fix (2026-12-08):** Root cause = `companyLocationUpdate` `Phone is invalid` classified as `UNKNOWN_ERROR` before grant publish; fixed phone-omit retry + `LOCATION_SETTINGS_FAILED` messaging; live registration recovered. Report: `docs/approvefy-v2-b2b-approval-failure-fix-report.md`.
>
> **Remove legacy customer account experience (2026-12-08):** Dropdown + blue banners removed; Native menu merged into Customer account card; storefront custom dropdown + menu CSS removed; `direct_registration` + metafield readers kept. Report: `docs/approvefy-v2-remove-legacy-customer-account-experience-report.md`.
>
> **Native account menu staging scopes (2026-12-08):** Owner-authorized `read_online_store_navigation` + `write_online_store_navigation` in `shopify.app.staging-dev.toml` only; CLI auto-granted on test store; menus + published registration page verified; Register not mutated pending merchant confirm. Report: `docs/approvefy-v2-native-account-menu-dev-verification.md`.
>
> **Native account menu dev verification (2026-12-08):** Docs scopes confirmed; remove-with-confirm shipped; then staging scopes authorized (above).
>
> **Native account menu integration (2026-12-08, local only):** Official `menuUpdate` Register link for Horizon/Hyper; missing-scope manual guidance; confirm modal; traditional menu + Header Register kept. Report: `docs/approvefy-v2-native-account-menu-integration-report.md`.
>
> **Smart account menu runtime fix (2026-12-08, local only):** Hyper/Horizon root cause = native `<shopify-account>` fail-closed (config published correctly); Admin preference≠activation messaging; Hyper fixture tests. Report: `docs/approvefy-v2-smart-account-menu-report.md`.
>
> **Smart account menu (2026-12-08, local only):** Capability-based header account UX (`shopify_default` / `approvefy_account_menu` / `direct_registration`); Register auto-inject removed; Polaris Store select; 8-language labels. Report: `docs/approvefy-v2-smart-account-menu-report.md`.
>
> **Theme Editor cleanup (2026-12-07, local only):** App Embed + Registration Form + Header Register schemas reduced to guidance / optional Form ID; Admin metafields are authoritative; legacy theme JSON still read for compatibility. Report: `docs/approvefy-v2-theme-editor-cleanup-report.md`.
>
> **TAE size optimization (2026-12-07, local only):** Compact phone country/dial Liquid tables; shared Register CSS; merchant Header Register block suppresses auto-inject duplicates. Report: `docs/approvefy-v2-customer-account-redirect-report.md`.
>
> **Customer account redirect (2026-12-07, local only):** Fixed Register/cart overlap by removing absolute CSS; flow-based flex/grid placement with fail-closed overflow/overlap checks; desktop text / mobile 24×24 icon (44×44 hit); Header Register Theme App Block for merchant placement; nav guidance in Admin. Report: `docs/approvefy-v2-customer-account-redirect-report.md`.
>
> **Email template system (2026-12-07, local only):** Unified Content|Branding editor; Custom HTML; CTA/footer spacing. **Enable-checkbox crash fixed** (deferred `currentTarget.checked` → client TypeError / error boundary; sync `readPolarisCheckboxChecked`). Suite **1061/1061**; i18n PASS; storefront delta 0. Report: `docs/approvefy-v2-email-template-system-redesign-report.md`. No commit, push, merge, or deploy.
> **Repository:** `https://github.com/xloxi-com/Approvefy`
> **Active V2 branch:** `feature/approvefy-v2` (branched from `main` at `3b06b8042f8036f78a3751681fd55b03c0c2e764`)
> **Independent Hotfix branch:** `hotfix/approvefy-production-security` (worktree `D:\Code Project\shopify apps\Approvefy\Approvefy\_approvefy-hotfix-worktree`, branched from verified `origin/main` `3b06b8042f8036f78a3751681fd55b03c0c2e764`)
> **Main branch:** `3b06b8042f8036f78a3751681fd55b03c0c2e764` (**unchanged; zero commits, pushes, or deploys**)
> **Detailed Reports:**
> - Phase 03A Report: `docs/approvefy-v2-phase-03a-report.md`
> - Phase 03B Report: `docs/approvefy-v2-phase-03b-report.md`
> - Phase 03C Report: `docs/approvefy-v2-phase-03c-report.md`
> - Phase 04 Report: `docs/approvefy-v2-phase-04-report.md`
> - Phase 05 Report: `docs/approvefy-v2-phase-05-report.md`
> - Phase 06 Report: `docs/approvefy-v2-phase-06-report.md`
> - Phase 07 Report: `docs/approvefy-v2-phase-07-report.md`
> - Phase 08 Form Templates Report: `docs/approvefy-v2-form-templates-report.md`
> - Phase 09 Form Import/Export Report: `docs/approvefy-v2-form-import-export-report.md`
> - Phase 10 Test Registration Mode Report: `docs/approvefy-v2-test-registration-mode-report.md`
> - Phase 11 Form Health Check Report: `docs/approvefy-v2-form-health-check-report.md`
> - Phase 12 Form Version History Proposal: `docs/approvefy-v2-form-version-history-proposal.md`
> - Phase 12B Form Version History Report: `docs/approvefy-v2-form-version-history-report.md`
> - Phase 13A Spam Protection Report: `docs/approvefy-v2-phase13a-spam-protection-report.md`
> - Phase 13A.2 Distributed Rate Limit Proposal: `docs/approvefy-v2-distributed-rate-limit-proposal.md`
> - Phase 13B Distributed Rate Limit Implementation: `docs/approvefy-v2-distributed-rate-limit-implementation-report.md`
> - Phase 13C Automatic Approval Rules: `docs/approvefy-v2-automatic-approval-rules-report.md`
> - Phase 13D Country Requirements: `docs/approvefy-v2-country-requirements-report.md`
> - Phase 13E Responsive Device Previews: `docs/approvefy-v2-responsive-device-preview-report.md`
> - Phase 13F Conversion Analytics: `docs/approvefy-v2-conversion-analytics-report.md`
> - Phase 13F Analytics Event Migration Proposal: `docs/approvefy-v2-conversion-analytics-migration-proposal.md`
> - Phase 13F.2 Conversion Funnel Implementation: `docs/approvefy-v2-conversion-funnel-implementation-report.md`
> - Phase 13G Accessibility & Localization: `docs/approvefy-v2-accessibility-localization-report.md`
> - Phase 13G Locale Coverage: `docs/approvefy-v2-locale-coverage-report.md`
> - Phase 13H Secure Direct-Upload Proposal: `docs/approvefy-v2-secure-direct-upload-proposal.md`
> - Phase 13H.2 Secure Direct-Upload Implementation: `docs/approvefy-v2-secure-direct-upload-implementation-report.md`
> - Phase 13I Storefront Performance Optimization: `docs/approvefy-v2-performance-optimization-report.md`
> - Phase 13J Shopify Integration Verification: `docs/approvefy-v2-shopify-integration-verification-report.md`
> - Phase 13J Owner Live Verification Checklist: `docs/approvefy-v2-owner-live-verification-checklist.md`
> - Phase 13J.1 Preview Auth Recovery: `docs/approvefy-v2-preview-auth-recovery-report.md`
> - Phase 13J.2 AppInstall Checkout Guard Fix: `docs/approvefy-v2-appinstall-checkout-guard-fix-report.md`
> - Phase 13J.3 Controlled Live Verification: `docs/approvefy-v2-controlled-live-verification-report.md`
> - Phase 13J.4 Checkout Guard Sync Recovery: `docs/approvefy-v2-checkout-guard-sync-recovery-report.md`
> - Phase 13J.5 Checkout Guard Live Sync: `docs/approvefy-v2-checkout-guard-live-sync-report.md`
> - Phase 13J.6 Checkout Enforcement Verification: `docs/approvefy-v2-checkout-enforcement-verification-report.md`
> - Phase 13J.7 Checkout E2E Fixtures: `docs/approvefy-v2-checkout-e2e-test-fixtures-report.md`
> - Phase 13J.7A Offline Token Lifecycle: `docs/approvefy-v2-offline-token-lifecycle-report.md`
> - Phase 13J.7B Offline Auth Security Audit: `docs/approvefy-v2-offline-auth-security-audit-report.md`
> - Phase 13J.7C Final Auth Integrity: `docs/approvefy-v2-final-auth-integrity-report.md`
> - Phase 13J.7C/D Distributed Token Refresh Proposal: `docs/approvefy-v2-distributed-token-refresh-proposal.md`
> - Phase 13J.7E Distributed Token Refresh Implementation: `docs/approvefy-v2-distributed-token-refresh-implementation-report.md`
> - Email template system redesign: `docs/approvefy-v2-email-template-system-redesign-report.md`
> - Shopify-native customer account redirect: `docs/approvefy-v2-customer-account-redirect-report.md`
> - Theme Editor settings cleanup: `docs/approvefy-v2-theme-editor-cleanup-report.md`
> - Smart account menu & theme compatibility: `docs/approvefy-v2-smart-account-menu-report.md`
> - Remove legacy customer account experience: `docs/approvefy-v2-remove-legacy-customer-account-experience-report.md`
> - B2B approval failure fix: `docs/approvefy-v2-b2b-approval-failure-fix-report.md`
> - Complete field → Shopify mapping audit: `docs/approvefy-v2-complete-field-mapping-approval-audit.md`
> - Field mapping final verification: `docs/approvefy-v2-field-mapping-final-verification.md`
> - Phase 17 PCD remediation: `docs/approvefy-v2-phase17-pcd-remediation-report.md`
> - Phase 18 final PCD compliance: `docs/approvefy-v2-phase18-final-compliance-report.md`
> - Phase 18 owner action checklist: `docs/approvefy-v2-owner-action-checklist.md`
> - Phase 18 production release plan: `docs/approvefy-v2-production-release-plan.md`
> - PCD questionnaire final verification: `docs/approvefy-v2-pcd-questionnaire-final-verification.md`
> - PCD production release checklist: `docs/approvefy-v2-pcd-production-release-checklist.md`
> - PCD compliance audit (pre-remediation): `docs/approvefy-v2-pcd-compliance-audit-report.md`
> - Customer registration status UI redesign: `docs/approvefy-v2-customer-status-redesign-report.md`
> - Custom HTML email templates: `docs/approvefy-v2-custom-html-email-report.md`
> - Shopify Flow Live Verification: `docs/approvefy-v2-shopify-flow-live-verification.md`
> - **Phase 08A Report:** `docs/approvefy-production-hotfix-phase-08a-report.md`
> - **Phase 08B Deployment Checklist:** `docs/approvefy-production-hotfix-deployment-checklist.md`
> - **Phase 08B Rollback Plan:** `docs/approvefy-production-hotfix-rollback-plan.md`
> - Release Readiness: `docs/approvefy-v2-release-readiness.md`
> - Urgent Production Containment Plan: `docs/approvefy-v2-production-containment-plan.md`
> - Live Dev-Store & Supabase Test Plan: `docs/approvefy-v2-live-integration-test-plan.md`
> - Staged Rollout & Rollback Plan: `docs/approvefy-v2-production-rollout-and-rollback.md`

---

## 1. Non-Negotiable Safety Rules

- Work exclusively on `feature/approvefy-v2`; never modify `main`.
- Never modify production database records, production Supabase Storage objects/policies, production `.env`, historical migrations (`prisma/migrations/*`), `vercel.json`, `Dockerfile`, or `shopify.app*.toml` without explicit phase authorization.
- Never execute `prisma migrate`, `prisma migrate reset`, `prisma db push`, or `prisma migrate resolve` against production.
- Never modify live Shopify stores, app configurations, themes, or billing.
- Never commit, push, merge, or deploy unless explicitly instructed.
- Never expose credentials, connection strings, tokens, customer records, or encryption passphrases in chat, logs, or Git.
- Never begin Phase 07 without explicit owner authorization.

---

## 2. Recovered Development Roadmap & Checkpoint Status

| Phase / Stage | Status | Verified Summary |
|---|---|---|
| **Phase 01 — Read-Only Audit** | **COMPLETE** | Audited stack (React 18, React Router 7, TS 5.9, Node `22.15.0`, Prisma `6.19.2`, Supabase Postgres + Storage `b2b-uploads`), 7 Prisma models, migration history, 33 features, and critical security & architecture findings. |
| **Phase 02A — Backup & Branching** | **COMPLETE** | Created off-repo source backup `approvefy-phase02a-20261204-035505` (`30/30` SHA-256 OK, restore tested) and created `feature/approvefy-v2` preserving all pre-existing uncommitted work. |
| **Phase 02B — Baseline Stabilization & Safety Guards** | **COMPLETE** | Synced `prisma@^6.19.2` with `@prisma/client@^6.19.2`, fixed sole ESLint error, removed automatic `prisma migrate deploy` from dev scripts, added fail-closed dev safety guards and placeholder templates (`.env.dev.example`, `shopify.app.dev.example.toml`). |
| **Phase 02C — Database Protection & Recovery Preparation** | **COMPLETE** | Verified fresh strict Prisma Client generation, created off-repo checkpoint `approvefy-phase02b-checkpoint-20261204-041635` (`37/37` SHA-256 OK), hardened safety guards (`scripts/dev-safety-guard.cjs`, `scripts/run-isolated.cjs`), and prepared `scripts/db-backup/*`. |
| **Phase 02D — Stage A/B/C (Backups & Restoration Rehearsal)** | **COMPLETE** | Verified local PG `17.9`; upgraded backup encryption (`AFYENC1` AES-256-GCM + scrypt); captured & verified encrypted prod PG backup (`pg-backup-2026-12-03T23-23-29Z`, `3/3` SHA-256 OK) and Storage backup (`storage-all-buckets-2026-12-04T08-50-44Z\b2b-uploads`, `5/5` SHA-256 OK); completed full isolated PG `17.9` & Storage restoration rehearsal (`0` errors). |
| **Phase 03A — Read-Only DB/Migration/Security Audit** | **COMPLETE** | Verified `26/26` migration checksums, `0` schema drift, `0` duplicates, `481` registrations, `22` merchant settings, 8 critical + 1 partially mitigated security issues, and designed staging + additive V2 schema architecture. |
| **Phase 03B — Isolated Staging & Critical Security Remediation** | **COMPLETE** | Provisioned isolated local PG `17.9` staging (`127.0.0.1:55433`, `approvefy_v2_staging` + `approvefy_v2_shadow`, `2` synthetic tenants, `0` prod PII/sessions/SMTP, local private Storage adapter); resolved 7 critical security groups in staging (`96/96` tests PASS); prepared reviewed `vercel.json` patch & urgent production Storage containment proposal. |
| **Phase 03C — Additive V2 Schema, Private Storage Metadata & B2B Persistence** | **COMPLETE** | Added strictly additive fields to `Registration` (`10` columns + `UNIQUE(id, shop)` + `3` tenant indexes) and `AppSettings` (`b2bAccessSettings`, `customerAccountsVersion`; Strict B2B Mode disabled by default); added `ApprovalAuditLog` & `RegistrationFile` (with DB-enforced tenant composite FK + `ON DELETE RESTRICT` + day-1 deny-by-default RLS & `REVOKE ALL`); created & applied migration `20261204153000_phase03c_additive_b2b_audit_and_files` (`c1e68fc9820921a3bab3e729f76c6b5820431ae2d398b9288f12103b036826a1`) to isolated staging only (`27/27` migrations, `0` drift, `26/26` historical unchanged); implemented dual-read/dual-write persistence, concurrency leases, append-only audit log, atomic Storage+DB upload rollback, GDPR cleanup for new tables, and dry-run backfill utility. Verified `105/105` tests (`96` existing + `9` new Phase 03C), `typecheck`, `lint`, and isolated `build` PASS; original backups & prod unchanged. |
| **Phase 04 — Verified B2B Company Approval, Reconciliation, Revocation & Safe Retry Engine** | **COMPLETE** | Implemented 10-state approval state machine (`app/lib/b2b-approval-state.ts`), atomic lease locking & stale-worker version fencing (`claimApprovalOperationLease` / `advanceFencedApprovalOperation`), Shopify Plus/B2B capability inspector & opt-in Strict B2B validator (`app/lib/shopify-b2b-capabilities.server.ts`, disabled by default, `phase05CheckoutValidationActive: false`), and unified 15-step verified company approval, read-only reconciliation, scoped idempotent revocation & post-commit notification engine (`app/lib/b2b-approval-engine.server.ts`). Validated all `23/23` GraphQL operations against official Admin API `2026-01` schema (`Company.ordersCount { count }` corrected). Unified all manual, bulk, detail, and auto-approval paths (`shopify-company.server.ts`, `approval.server.ts`, `api.register.tsx`, `app.customers._index.tsx`, `app.customers.$id.tsx`) with Polaris Web Component progress, safe retry, company-association review, and revocation confirmation UI. Zero schema migrations added (`27/27` unchanged). Verified `123/123` tests (`105` existing + `18` new Phase 04 unit/PG `17.9`/mocked GraphQL tests), `typecheck`, `lint`, Prisma validation, and isolated `build` PASS; real live Shopify B2B integration NOT RUN; original backups & prod unchanged. |
| **Phase 05 — Native Cart & Checkout Validation Function & Strict B2B Enforcement** | **COMPLETE** | Created native Rust/WASM Shopify Cart & Checkout Validation Function (`extensions/checkout-validation/`, API `2026-01`, target `cart.validations.generate.run`, `46,283` B = `45.2 KiB` WASM, `1,152 KiB` mem, `< 360K` instr on official `function-runner-9.2.3.exe`). Implemented Off, Legacy Tag, and Opt-In Strict B2B modes (disabled by default) with fail-closed config/grant validation and `$app:approvefy` app-owned metafields (`checkout_validation_config` & `b2b_checkout_grants`, `MERCHANT_READ` / `NONE` / `NONE`). Integrated fenced grant publication, read-only reconciliation (`MISSING_CHECKOUT_GRANT`), and verified scoped revocation into Phase 04 engine (`b2b-approval-engine.server.ts`). Added idempotent validation lifecycle & timeout reconciliation (`checkout-validation-lifecycle.server.ts`, `blockOnFailure: true` for opt-in Strict B2B only, zero interference with third-party validations), non-production `shopify.app.staging-dev.toml`, and Polaris Web Components **Checkout Protection** Admin UI with Strict B2B confirmation modal (`app/components/CheckoutProtectionSection.tsx`, `app/routes/app.settings.tsx`). Validated `1/1` Function input query + `9/9` Admin GraphQL ops (`2026-01`), `6/6` Rust unit tests, `151/151` `npm test` (`123` existing + `15` real WASM + `13` local PG `17.9`/mocked Shopify), `typecheck`, `lint`, Prisma (`27/27`, 0 new migrations), isolated `build` PASS; real live Shopify checkout integration NOT RUN; original backups & prod unchanged. |
| **Phase 06 — Custom Storefront Login & Registration Experience, Official Shopify OTP & Classic Account Compatibility** | **COMPLETE** | Restored original Phase 01 roadmap definition for Phase 06. Added tenant-scoped Shopify `customerAccountsV2` account version detection (`app/lib/shopify-customer-accounts.server.ts`, `2026-01`), shared safe `return_to` redirect policy & official Shopify OTP handoff (`app/lib/storefront-auth.ts`), keyboard-accessible Login/Register tabs & authenticated status cards (`extensions-src/registration-form/registration-form.js` & `registration-form.css`), repaired guest checkout guard (`guest-checkout-guard.js` no longer hides `<shopify-account>` or intercepts `/account/login` / `/customer_authentication/login`), password-free New Customer Accounts registration (`api.config.tsx`, `api.register.tsx`) with Classic compatibility & deprecation warning in Admin Settings (`CheckoutProtectionSection.tsx`, `app.settings.tsx`). Hardened Phase 05 checkout grant publication with `metafieldsSet` `compareDigest` CAS retries (`b2b-checkout-grants.server.ts`) and compensating grant revocation on failed final DB commit or mid-flight stale worker fencing (`b2b-approval-engine.server.ts`). Verified `171/171` `npm test` (`151` existing + `20` new Phase 06), `6/6` Rust `cargo test`, WASM `function-runner-9.2.3.exe` checks, storefront asset parity, `typecheck`, `lint`, Prisma (`27/27`, 0 new migrations), isolated `build` PASS; real live Shopify OTP & checkout integration NOT RUN; original backups & prod unchanged. |
| **Phase 07 — Shopify API Modernization (`2026-10`), REST Removal, Crash-Safe Grant Outbox, Dependency Remediation & Release Readiness** | **LOCAL DEV & VERIFICATION COMPLETE** | Unified Admin GraphQL & Checkout Validation Function on `2026-10` (`app/lib/shopify-api-version.ts`, `shopify.server.ts`, `.graphqlrc.ts`, `checkout-validation/shopify.extension.toml`, `shopify.app.staging-dev.toml`; rebuilt WASM `46,283` B). Removed 100% of reachable REST Admin API calls (`0` remaining) and `"unstable"` fallbacks. Implemented Commit-Before-Grant (`grant_sync_pending` + durable `grantOutbox` + `syncPendingCheckoutGrantOutbox` crash recovery + monotonic `revocationRevision` tombstones + `compareDigest` CAS) with 0 new DB migrations. Removed reversible password writes on new registrations & fixed zero-downtime `APPROVEFY_ENCRYPTION_KEY` key rotation in `crypto.server.ts`. Removed `api-translator`/`puppeteer`, upgraded `react-router@7.18.7`, `sharp@0.35.6`, `nodemailer@10.6.3` (`93` -> `42` total advisories; `0` runtime-reachable critical, `0` runtime-reachable high). Verified `178/178` `npm test`, `6/6` Rust `cargo test`, `2026-10` WASM, real local Chromium fixture (desktop + `390x844` mobile), `typecheck`, `lint`, Prisma (`27/27`), storefront parity, isolated `build` PASS. Authored complete containment, live integration, release readiness, and rollout/rollback docs. Live Shopify/Supabase integration & production deployment remain NOT RUN / NOT AUTHORIZED. |
| **Phase 08A — Production Security Hotfix Preparation & Release Safety Verification** | **COMPLETE (LOCAL ONLY)** | Verified `origin/main` (`3b06b80`); created isolated worktree `_approvefy-hotfix-worktree` on branch `hotfix/approvefy-production-security` (preserving `feature/approvefy-v2` untouched at `178/178` PASS); provisioned isolated 26-migration local PG `17.9` DB (`approvefy_hotfix_26m_staging`, `26/26` migrations, `0` V2 tables); ported all 13 surgical production security fixes, `vercel.json` private no-store cache patch, authenticated Storage + legacy compatibility downloads, dedicated `APPROVEFY_ENCRYPTION_KEY` rotation, post-uninstall GDPR webhooks, and hotfix dependency upgrades (`0` critical, `0` runtime-reachable high; `8` prod-tree build/CLI-only). Verified `10/10` hotfix tests, `typecheck`, `prisma validate`, and `build` PASS. Zero production changes performed. |
| **Phase 08B Pre-Flight — Production Security Hotfix Final Safety Gate** | **COMPLETE (NO-GO UNTIL OWNER BLOCKERS CLEARED)** | **Deployment Discrepancy Found:** GitHub Deployments (`xloxi-com/Approvefy`) shows latest `vercel[bot]` Production deploy is **`871f329d466d8fdb82bf562c42e74ef6cbe2da09`** (2026-09-07, team `filmsaji-5568s-projects`), NOT `3b06b80` (2026-12-02, `shopify.app.toml` +8 lines only; 0 runtime diff). Verified exact 24-file hotfix SHA-256 fingerprint (`cbe518f7914b16a25c659ab13786b0c6f507e8906b19e00b2bce9ec3d9e472fa`), `0` client secret leaks, `10/10` tests, `typecheck` PASS, `0` new lint errors (`4` pre-existing in changed files / `23` full-repo from `3b06b80`), `26/26` Prisma migrations, `0` reachable critical/high CVEs, isolated `build` PASS, and Dec 3–4 backups (`3/3` DB, `5/5` Storage SHA-256 OK). Updated checklists with exact backup scripts (`prepare-pg-backup.cjs`, `run-storage-backup.ps1`), official Supabase `updateBucket({ public: false })` + Pro CDN purge guidance, 5-stage rollback compatibility matrix, and mandatory real non-prod Supabase hotfix test gate prior to Storage cutover. **NO-GO** for Phase 08B until owner clears 5 blockers (active Vercel commit/plan confirmation, Vercel Production `SUPABASE_SERVICE_ROLE_KEY`/`SUPABASE_SECRET_KEY` + `APPROVEFY_ENCRYPTION_KEY`, Supabase plan/PITR confirmation, fresh pre-deploy backups, and real non-prod Supabase hotfix test). |
| **Phase 08B — Separately Authorized Production Security Hotfix Rollout** | **STOPPED BY OWNER DECISION** | Owner explicitly stopped all Phase 08B production deployment activities. Production app (`d915bdc3b1b08393f68636970989c5e8`), `approvefy.vercel.app`, `main`, production Supabase DB & Storage, and `hotfix/approvefy-production-security` worktree remain completely untouched. |
| **Phase 08C-Dev — Isolated Live Development Store Preview (`feature/approvefy-v2`)** | **RUNNING — form elements verified + gap audit (`test-kqnmlfaz.myshopify.com`)** | Stage 1 Form Elements verification **PASS**: typecheck, lint (0 errors), storefront build, app build, suite **386/386**. Form elements contracts (stable `expandedSortKey`, protected email, search/singletons, Save/Discard, phone dial, native country, Liquid-first code paths) code-verified. Open live limitation: `[StorefrontFormSnapshot]` metafield publish warnings on preview store. Reports: `docs/approvefy-v2-form-elements-report.md`, **`docs/approvefy-v2-feature-gap-audit.md`**. Owner visual not claimed. No push/deploy/prod. |
| **Phase 08C — Real Isolated Shopify & Supabase Integration Verification** | **IN PROGRESS (DEV STORE PREVIEW ACTIVE; PLUS/B2B + Supabase still pending)** | Live store-isolated Admin preview on `test-kqnmlfaz.myshopify.com` is running. Remaining: Shopify Plus B2B, WASM Checkout Validation live, Shopify OTP, Classic account compatibility, durable outbox recovery ops, real non-production Supabase RLS tests, and Liquid-first metafield publish reliability on the preview store. |
| **Feature Gap Audit (30 features)** | **UPDATED** | Matrix: **26 COMPLETE / 4 PARTIAL / 0 MISSING / 0 BROKEN** (#29 a11y+i18n LOCAL COMPLETE; #28 conversion funnel LOCAL; #10 responsive previews LOCAL; #6 country requirements LOCAL; #19 conditional auto-approval LOCAL; #25 spam durable LOCAL; #15 Flow PARTIAL; #5 regex PARTIAL; #18 Plus B2B PARTIAL; #30 storefront perf PARTIAL — 13I bytes↓, no CWV). Full matrix: `docs/approvefy-v2-feature-gap-audit.md`. |
| **P0 Reliability Hardening** | **COMPLETE (LOCAL + PREVIEW API)** | Snapshot definition access fix; CAS + split write; live publish/read-back PASS on `test-kqnmlfaz`; validation scopes audited (staging has them; prod TOML unchanged — approval checklist); `.env.example` aligned; lint 0/0; suite was **400/400** pre-Flow. Report: `docs/approvefy-v2-p0-reliability-report.md`. |
| **Shopify Flow triggers (gap #15)** | **PARTIAL (LOCAL)** | Three native triggers + durable FlowOutbox worker + gated Cron prep + Settings UI; suite **426/426**; storefront JS/CSS Δ0. Live Flow run history **not verified**. No Flow actions. Reports: `docs/approvefy-v2-shopify-flow-report.md`, `docs/approvefy-v2-flow-outbox-implementation-report.md`. |
| **Phase 04B — Flow durable delivery audit** | **COMPLETE (PROPOSAL)** | Architecture proposal accepted as basis for 04C. Proposal: `docs/approvefy-v2-flow-outbox-proposal.md`. |
| **Phase 04C — Durable FlowOutbox** | **LOCAL COMPLETE** | Additive migration `20261206163000_phase04c_flow_outbox` applied to isolated staging/shadow only (`28/28`); transition IDs `flow_<kind>_<id>_s<seq>`; SKIP LOCKED + fencing worker; GDPR/retention; Cron example inactive. Production migrate/Cron/secrets **not done**. Report: `docs/approvefy-v2-flow-outbox-implementation-report.md`. |
| **Phase 05 — Conditional field logic (AND/OR)** | **LOCAL COMPLETE** | Shared evaluator + Advanced editor + Liquid snapshot + storefront JS + server enforcement; **no DB migration**; suite was **436/436** at Phase 05; storefront JS +5,865 B / CSS +210 B. Manual browser not claimed. Report: `docs/approvefy-v2-conditional-logic-report.md`. |
| **Customer metafield mapping (gap #13 / Phase 06 mapping)** | **LOCAL COMPLETE** | Form JSON mapping + Advanced UI + definition discovery + on-approval `metafieldsSet` (CAS, ≤25/batch) + workflow durable status; **no DB migration**; storefront JS/CSS **Δ0** at Phase 06. Live GraphQL read-back **not claimed**. Report: `docs/approvefy-v2-customer-metafield-mapping-report.md`. |
| **Advanced field validation (gap #4 / Phase 07)** | **LOCAL COMPLETE** | Shared engine + Advanced UI + tester + storefront/`api.register` parity; safePattern DSL (not unrestricted RegExp); suite was **465/465** at Phase 07; storefront JS **+6,968** B / CSS Δ0; full `npm run build` PASS. Report: `docs/approvefy-v2-advanced-validation-report.md`. |
| **Custom regex (gap #5)** | **PARTIAL** | Safe structured patterns only; unrestricted merchant RegExp blocked for ReDoS. |
| **Registration form templates (gap #7 / Phase 08)** | **LOCAL COMPLETE** | Code-defined catalog (9 templates) + Create-form gallery/preview + server `createFromTemplate` (disabled/non-default, plan gates, remapped IDs); storefront JS/CSS **Δ0**; **0** new migrations. Report: `docs/approvefy-v2-form-templates-report.md`. |
| **Form import/export (gap #8 / Phase 09)** | **LOCAL COMPLETE** | Versioned `approvefy-form` v1 portable JSON; export/import UI; validate/remap; draft-only create; advisory-lock concurrency + durable idempotency tags; custom CSS excluded; suite **496/496**; storefront **Δ0**; **0** migrations. Report: `docs/approvefy-v2-form-import-export-report.md`. |
| **Safe test registration mode (gap #11 / Phase 10)** | **LOCAL COMPLETE** | Admin Test form modal + authenticated `/app/api/test-registration`; shared pure validation; side-effect-free runner (no customers/DB/emails/Flow/uploads/metafields/snapshots); suite **521/521**; storefront **Δ0**; **0** migrations. Report: `docs/approvefy-v2-test-registration-mode-report.md`. |
| **Smart form health check (gap #12 / Phase 11)** | **LOCAL COMPLETE** | Form health panel + authenticated `/app/api/form-health-check`; deterministic diagnostics reusing Phase 05–07/plan/metafield validators; Review field + Test Mode handoff; live integrations `NOT_CHECKED`; suite **545/545**; storefront **Δ0**; **0** migrations. Report: `docs/approvefy-v2-form-health-check-report.md`. |
| **Form version history (gap #9 / Phase 12B)** | **LOCAL COMPLETE** | Additive migration `20261206190000_phase12_form_config_revision` on staging/shadow only (`29/29`); atomic CAS saves; lazy baseline; preview/compare/restore-as-draft; retention 30; GDPR/CASCADE; suite **554/554**; storefront Δ0. Production migrate **not** done. Report: `docs/approvefy-v2-form-version-history-report.md`. |
| **Phase 13A — Flow verification prep + spam hardening** | **LOCAL HARDENING COMPLETE** | Honeypot + multi-dimension RL + body gates; Flow live run-history procedure authored; durable shared RL **proposed** (no migration without approval); suite **566/566**; lint 0/0; build PASS; JS 171473/49239 gzip · CSS 44157/8199 gzip; #15 PARTIAL; #25 PARTIAL (hardened). Reports: `docs/approvefy-v2-phase13a-spam-protection-report.md`, `docs/approvefy-v2-shopify-flow-live-verification.md`. |
| **Phase 13A.2 — Distributed rate-limit proposal** | **PROPOSAL COMPLETE** | Postgres `RateLimitBucket` + atomic fixed-window upsert recommended; Redis deferred. Proposal: `docs/approvefy-v2-distributed-rate-limit-proposal.md`. |
| **Phase 13B — Durable distributed rate limiter** | **LOCAL COMPLETE** | Additive migration staging/shadow **30/30**; HMAC; streamed body; fail-closed register/phone; suite **578/578**; storefront Δ0. Production migrate/pepper/flag **not** done. Report: `docs/approvefy-v2-distributed-rate-limit-implementation-report.md`. |
| **Phase 13C — Advanced automatic approval rules** | **LOCAL COMPLETE** | Shop-scoped conditional rules in CAS JSON (**0** new migrations); pure evaluator; Settings UI; register → existing `approveCustomer`; Test Mode + Health Check; suite **598/598**; storefront Δ0. Report: `docs/approvefy-v2-automatic-approval-rules-report.md`. |
| **Phase 13D — Country-based registration requirements** | **LOCAL COMPLETE** | Field `countryRequirements` compiles to Phase 05 conditionals (**0** migrations; storefront Δ0); Form Builder UI + presets; Test/Health/import/version/template; suite **618/618**. Report: `docs/approvefy-v2-country-requirements-report.md`. |
| **Phase 13E — Responsive desktop / tablet / mobile previews** | **LOCAL COMPLETE** | Desktop/Tablet/Mobile device controls; authoritative internal widths + mirrored storefront breakpoint CSS; fit-to-panel scale; expanded modal; **0** migrations; storefront Δ0; suite **632/632**. Manual browser QA left to owner. Report: `docs/approvefy-v2-responsive-device-preview-report.md`. |
| **Phase 13F — Conversion analytics & registration funnel** | **SUPERSEDED by 13F.2** | Lifecycle dashboard shipped; views/starts completed in 13F.2. |
| **Phase 13F.2 — Privacy-preserving session funnel** | **LOCAL COMPLETE** | `RegistrationAnalyticsSession` on staging **31/31**; consent-gated storefront; app-proxy ingest; server submit attribution; dashboard funnel; 90d retention; suite **664/664**; JS +2543 / CSS Δ0; #28 COMPLETE (LOCAL). Production migrate/collection **not** activated. Report: `docs/approvefy-v2-conversion-funnel-implementation-report.md`. |
| **Phase 13G — Accessibility & localization hardening** | **LOCAL COMPLETE** | 8-locale admin/storefront packs complete; `check:i18n` PASS; admin↔storefront isolation regressions; Liquid unique IDs; login i18n; Form Builder chrome; consent attribution gate; suite **677/677**; JS +993 / CSS Δ0 vs 13F.2; **0** migrations; #29 COMPLETE (LOCAL). Manual AT/contrast/zoom **outstanding**; **not** WCAG certified. Reports: `docs/approvefy-v2-accessibility-localization-report.md`, `docs/approvefy-v2-locale-coverage-report.md`. |
| **Phase 13H — Secure large-file direct-upload proposal** | **PROPOSAL COMPLETE** | Audit confirms Vercel 4.5 MB (beta ≤20 MiB) cannot guarantee advertised 25 MB uploads via base64→`api.register`. Recommends Supabase signed direct upload into existing private bucket + `RegistrationUploadIntent`. Report: `docs/approvefy-v2-secure-direct-upload-proposal.md`. |
| **Phase 13H.2 — Secure direct document upload implementation** | **LOCAL COMPLETE** | Additive migration `20261206220000_phase13h2_registration_upload_intent` on staging **32/32** (+ shadow SQL); backup `phase13h2-20261206-214500` SHA-256 verified; `APPROVEFY_DIRECT_UPLOAD` default off; local Storage via app-proxy PUT (`APPROVEFY_LOCAL_STORAGE_DIR`); remote signed path in code (`upsert: false`, 2h TTL + 15m cleanup grace); HMAC attempt tokens; storefront direct-upload UX + 8-locale strings; staging-dev **no new** `network_access` origin; Phase tests **14/14**; full suite **691/691**; lint/typecheck/build PASS; JS **184,661 / 52,953** gzip (+9.6 KB raw). **Remote non-prod Supabase E2E BLOCKED.** Production migrate/Storage/network/flag/theme **NOT approved.** Matrix **26/4** unchanged; #26 **COMPLETE** (secure handling) + **COMPLETE (LOCAL)** architecture; **production 25 MB readiness NOT met.** Report: `docs/approvefy-v2-secure-direct-upload-implementation-report.md`. |
| **Phase 13I — Storefront performance optimization** | **LOCAL COMPLETE** | Lazy `registration-form-upload.js`; compact `COUNTRY_PHONES` + `COUNTRY_PHONES_BY_ISO`; singleton dropdown document listeners; config preload `fetchpriority` low when Liquid snapshot exists; **0** migrations (32/32 unchanged). Main JS **179,934 / 51,041** gzip, BR **42,571**; lazy upload **5,377 / 2,161** gzip; CSS **44,157 / 8,199** (Δ0). Engineering targets 160k/46k/42k CSS **not met**. Phase tests **14/14**; full suite **705/705**; lint/typecheck/build **PASS**. Remote Supabase E2E still **BLOCKED**; production 25 MB blocker **preserved**; #30 **PARTIAL** (no field CWV). Report: `docs/approvefy-v2-performance-optimization-report.md`. |
| **Phase 13J — Shopify integration compatibility & controlled live verification** | **AUDIT COMPLETE (LIVE BLOCKED)** | Compatibility matrix + Flow/B2B/metafield/checkout/snapshot/scope/network/PCD/safePattern audits vs Admin **2026-10** docs (MCP unavailable). Preview **not running**; staging session **401** on read-only GraphQL — no live Flow run history / Plus lifecycle / metafield read-back. Phase tests **20/20**; full suite **725/725**; lint/typecheck/build/i18n **PASS**; storefront Δ0; **0** migrations; **no** live mutations; #5/#15/#18/#30 **PARTIAL**. Reports: `docs/approvefy-v2-shopify-integration-verification-report.md`, `docs/approvefy-v2-owner-live-verification-checklist.md`. |
| **Phase 13J.1 — Preview auth recovery** | **AUTH VERIFIED** | Owner OAuth refreshed offline Session; Admin GraphQL HTTP 200; Basic partner-dev; snapshots/validations readable. Report: `docs/approvefy-v2-preview-auth-recovery-report.md`. |
| **Phase 13J.2 — AppInstall checkout-guard GraphQL fix** | **FIXED** | Same-line `#graphql` EOF bug fixed. Report: `docs/approvefy-v2-appinstall-checkout-guard-fix-report.md`. |
| **Phase 13J.3 — Controlled live verification** | **READ-ONLY COMPLETE / GUARD SYNC PENDING** | Validation `Approvefy Checkout Protection` enabled, mode **`legacy_tag`**, revision 8, `blockOnFailure=false`. Definition `approvefy.checkout_guard` present; **values absent**. Staging Settings `updatedAt` still 2026-12-05 — owner Save did not hit this preview’s sync path. Rust Function **7/7**; checkout Node suites PASS. Flow run-history / metafield E2E / Plus B2B still blocked. Report: `docs/approvefy-v2-controlled-live-verification-report.md`. |
| **Phase 13J.4 — Checkout guard Save routing & sync recovery** | **LOCAL RECOVERY COMPLETE** | Confirmed prior Save never reached this preview. Structured sync diagnostics + idempotent `resyncCheckoutGuardMetafields` + UI Resync control. Report: `docs/approvefy-v2-checkout-guard-sync-recovery-report.md`. |
| **Phase 13J.5 — Authorized checkout_guard live sync** | **SUCCESS** | Owner Option B executed via existing `syncCheckoutGuardMetafield` (`cg_13j5_mxc9znrh`). App + shop values present; content hash match; Validation `legacy_tag` / revision **8** / `blockOnFailure=false` preserved. Report: `docs/approvefy-v2-checkout-guard-live-sync-report.md`. |
| **Phase 13J.6 — Storefront & checkout enforcement verification** | **LOCAL+READONLY COMPLETE / E2E OWNER-GATED** | Policy matrix derived for `legacy_tag`+popup; Liquid/JS/Function contracts audited; bypass limitations documented; Theme Editor `designMode` exclusion patched; suite **759/759**; Rust **7/7**; JS/CSS Δ0; Liquid **99509**. Report: `docs/approvefy-v2-checkout-enforcement-verification-report.md`. |
| **Phase 13J.7 — Authorized synthetic checkout fixtures** | **FIXTURES READY (auth via 13J.7A)** | T2 reused + T3/T4 created on `test-kqnmlfaz`; tags read back; FlowOutbox **0**; browser/OTP still owner-gated. Report: `docs/approvefy-v2-checkout-e2e-test-fixtures-report.md`. |
| **Phase 13J.7A — Offline token lifecycle & durable auth recovery** | **COMPLETE (local+staging)** | Root cause: expected 60m expiring offline AT + raw Session token probes bypassing SDK refresh. Fixed `getOfflineAccessTokenForShop` / storefront tags / staging helper + local SDK proxy. Report: `docs/approvefy-v2-offline-token-lifecycle-report.md`. |
| **Phase 13J.7B — Offline auth security + checkout E2E readiness** | **COMPLETE (audit; E2E owner-gated)** | Diagnostic proxy hardened to named read-only ops + production/Vercel fail-closed; fixture/policy read-back PASS; OTP email mutation **stopped pending approval**; theme ENOENT diagnosed as transient CLI race. Report: `docs/approvefy-v2-offline-auth-security-audit-report.md`. |
| **Phase 13J.7C — Final auth integrity & checkout E2E readiness** | **COMPLETE (integrity; E2E owner-gated)** | Guard hash `fe64ae…` vs `fd1221…` = **algorithm difference** (rawByteEqual); diagnostic behavioral denials verified; distributed refresh proposal (no impl); PCD owner docs; T2/T3/T4 read-back PASS; email mutations prepared not executed; Flow 13J.8 proposal only. Reports: `docs/approvefy-v2-final-auth-integrity-report.md`, `docs/approvefy-v2-distributed-token-refresh-proposal.md`. |
| **Phase 13J.7D — Distributed offline refresh design** | **APPROVED** | Owner approved dedicated lease + staging migration + flag-gated impl; production migrate/flag out of scope. Proposal: `docs/approvefy-v2-distributed-token-refresh-proposal.md`. |
| **Phase 13J.7E — Distributed offline refresh implementation** | **LOCAL COMPLETE (staging)** | `OfflineTokenRefreshLease` migration **33/33** staging/shadow; `FencedPrismaSessionStorage`; multi-process refresh **1** external call; flag default off; suite **817/817**; production not activated. Report: `docs/approvefy-v2-distributed-token-refresh-implementation-report.md`. |
| **Phase 13J.7E.1 — Token-exchange race finalization** | **LOCAL PARTIAL** | Prewarm before `authenticate.admin`; wait budget 14s; revoke tombstones; suite **830/830**; multi-process refresh **1**; residual first-install dual exchange (no SDK pre-HTTP hook). Report: `docs/approvefy-v2-token-exchange-race-finalization-report.md`. |
| **Phase 13J.7F — Auth checkpoint freeze & manual checkout evidence** | **PACKAGE READY** | Auth frozen **LOCAL PARTIAL**; no further speculative auth work; Admin GraphQL **200**; fixtures T2/T3/T4 PASS; checkout policy unchanged (`legacy_tag`/r8); `npm run build` deferred (Prisma DLL lock); browser matrix NOT_TESTED/BLOCKED. Report: `docs/approvefy-v2-manual-checkout-evidence-report.md`. |
| **Registration first-paint fix (post-13J.7F)** | **LOCAL FIX / M5 FAIL pending re-verify** | Root cause: block-suffixed Liquid ids missed by `#custom-registration-*` CSS/JS → honeypot visible + flash. Inline honeypot hide + marker selectors. **13J.7G.1:** collapsed duplicated `:is()` CSS (**49219→45452**); Liquid **99655**. Suite **840/840**. Report: `docs/approvefy-v2-registration-first-paint-fix-report.md`. |
| **Theme Editor settings cleanup** | **LOCAL COMPLETE** | App Embed / Registration Form / Header Register schemas simplified; Admin metafields authoritative; legacy theme JSON still read; handles unchanged. Suite **1096/1096**; Rust **7/7**; Liquid **84,172/102,400**; guard JS **45,449 B**; typecheck/lint/i18n/storefront/build PASS. Visual not claimed. Report: `docs/approvefy-v2-theme-editor-cleanup-report.md`. |
| **Smart account menu & theme compatibility** | **LEGACY EXPERIENCE UI REMOVED** | Admin: one Customer account card (native menu + auth tabs). Storefront: custom dropdown retired; stored experiences + `direct_registration` preserved. Suite **1118/1118**; Rust **7/7**; Liquid **84,342**; guard JS **44,198/11,093 gzip**. Report: `docs/approvefy-v2-remove-legacy-customer-account-experience-report.md`. |
| **Phase 08D — Optional/Required V2 Feature Completion** | **IN PROGRESS** | Most optional features LOCAL COMPLETE. Next: owner browser evidence (13J.7F) → authorized OTP emails → Flow 13J.8 / Plus B2B / production gates. |
| **Phase 08E — Final Release Verification** | **PENDING** | End-to-end pre-release signoff across V2 branch + live integration evidence. |
| **Phase 17 — PCD remediation** | **STAGING COMPLETE / REVIEW NOT READY** | DSAR encrypted merchant delivery, access logs, retention dry-run, auto-approval opt-out, policy drafts; Email/Phone ACCESS_DENIED. Report: `docs/approvefy-v2-phase17-pcd-remediation-report.md`. |
| **Phase 18 — Final PCD compliance & release readiness** | **STAGING READY / PROD & REVIEW NOT READY** | Build unlock; DPA acceptance `2026-12-08.v1`; owner checklist; production plan (prepare only); suite **1192/1192**; Rust **7/7**; staging **35/35**. Report: `docs/approvefy-v2-phase18-final-compliance-report.md`. |
| **Phase 09 — Separately Authorized V2 Production Release** | **BLOCKED** | Blocked until Phases 08B, outbox trigger, 08C, 08D, and 08E are complete and explicitly authorized. |

---

## 3. Verified Backup & Staging Artifact Locations (Outside Git Repository)

Base off-repo backup directory:
`D:\Code Project\shopify apps\Approvefy\Approvefy\_approvefy-v2-backups\`

- **Phase 02A–02C Source Checkpoints:** `approvefy-phase02a-20261204-035505` (`30/30`), `approvefy-phase02b-checkpoint-20261204-041635` (`37/37`), `approvefy-phase02c-checkpoint-20261204-043303` (`42/42`)
- **Off-Repo Backup Passphrase (NTFS ACL restricted):** `_keys\approvefy-backup-passphrase.key`
- **Production PostgreSQL Encrypted Backup (re-verified `3/3` OK):** `prod-db\pg-backup-2026-12-03T23-23-29Z`
- **Production Supabase Storage Encrypted Backup (re-verified `5/5` OK):** `prod-storage\storage-all-buckets-2026-12-04T08-50-44Z\b2b-uploads`

Isolated local staging directory (outside Git):
`D:\Code Project\shopify apps\Approvefy\Approvefy\_approvefy-v2-staging\`
- Local PG `17.9` (`127.0.0.1:55433`, `approvefy_v2_staging` at **35/35** migrations & `approvefy_v2_shadow`)
- Phase 13H.2 pre-migrate backup: `backups\phase13h2-20261206-214500`
- Isolated local private Storage (`storage`)

---

## 4. Outstanding Production Follow-Ups (Explicit Owner Approval Required)

### 4A. Production release blockers (Phase 13B/13C recorded)

1. Production **RateLimitBucket** migration not applied.
2. Production **FormConfigRevision** migration not applied.
3. Production HMAC pepper not configured or verified.
4. Durable rate limiter production activation not approved.
5. Live Shopify Flow run-history evidence pending (preview + auth ready — owner Flow UI / authorized synthetic runs).
6. Shopify Plus B2B verification pending (`test-kqnmlfaz` is Basic partner-dev; companies query works but Plus lifecycle not verified).
7. **Vercel request body limit vs advertised 25 MB uploads:** default function body **4.5 MB**; public-beta larger bodies up to **20 MiB** still below 25 MB. App-level ~27 MB limit does **not** override hosting. **Phase 13H.2 (LOCAL):** direct-upload architecture implemented behind `APPROVEFY_DIRECT_UPLOAD` — **does not** clear production blocker until prod migration, private Storage, `network_access`, CORS, theme deploy, and flag enablement are separately approved. Legacy base64 path remains production-limited on Vercel.

### 4A.1 Consolidated production / release blocker register (Phase 13J.7F — additive; nothing downgraded)

| # | Blocker | Notes |
|---|---|---|
| A1 | First-install / missing-Session token-exchange race | Auth **LOCAL PARTIAL**; no SDK pre-HTTP lease |
| A2 | Ambiguous token rotation → merchant reauthorization | Documented; not exactly-once external refresh |
| A3 | Full `npm run build` Prisma DLL EPERM | `query_engine-windows.dll.node` locked by preview tree (20832/5948/7188); schema SHA mismatch blocks soft reuse; defer stop-preview generate (see 13J.7F report §3) |
| A4 | Production database migrations | Includes RateLimitBucket, FormConfigRevision, FlowOutbox, RegistrationUploadIntent, OfflineTokenRefreshLease, analytics, etc. — **not** applied to production |
| A5 | `APPROVEFY_OFFLINE_REFRESH_COORDINATOR` production activation | Default off; staging-only until fleet-ready |
| A6 | PCD Level 2 approval | Owner gate for protected customer data scopes/ops |
| A7 | Owner-controlled OTP email requirements | T2/T3/T4 still non-deliverable emails; mutation + OTP separately authorized |
| A8 | Actual checkout enforcement evidence | Browser matrix M1–M9 NOT_TESTED/BLOCKED |
| A9 | Shopify Flow run history | Live verification still pending |
| A10 | Shopify B2B / Plus lifecycle | Basic partner-dev store limitation |
| A11 | Customer metafield live verification | Remaining live metafield E2E gaps |
| A12 | Remote isolated Supabase Storage + actual 25 MB upload | Local Storage ≠ remote; Vercel body limit preserved |
| A13 | Browser performance & accessibility verification | Phase 13I/13E manual checklists incomplete |
| A14 | Remaining safePattern product limitation | DSL not unrestricted RegExp (#4 LOCAL COMPLETE with product constraint retained) |
| A15 | Production scheduling & activation prerequisites | Cron, durable flags, secrets, containments in §4A/§4B |

### 4B. Prior follow-ups

1. **Urgent Production Containment Release (Prioritize Ahead of Phase 07):**
   - Apply reviewed `vercel.json` patch removing static `/api/config` `public, s-maxage=300` CDN override.
   - Configure dedicated `APPROVEFY_ENCRYPTION_KEY` in Vercel production env (legacy AES-CBC records remain readable via `SHOPIFY_API_SECRET`).
   - Execute two-step containment on production `b2b-uploads` Storage (drop 3 public write policies immediately; drop public `SELECT` & flip `public = false` immediately after deploying authenticated download routes).
2. **Real Non-Production Supabase Integration Tests:** Provision an isolated non-production Supabase project to run live Supabase PostgREST + Storage RLS integration tests (distinct from local PG `17.9` role/RLS tests passed in Phase 03C).
3. **Production Dependency Advisories:** `44` pre-existing advisories (`1` critical, `33` high, `9` moderate, `1` low) analyzed for runtime reachability in `docs/approvefy-v2-phase-03c-report.md` §6.2; schedule controlled maintenance PRs (never `--force`).
4. **PITR Status:** Remains **`UNVERIFIED`** (requires owner check in Supabase Dashboard).

---

## 5. Exact Next Required Action

1. **Owner Decision Recorded:** All Phase 08B production deployment activities remain **STOPPED**. Production Approvefy, `main`, production Supabase, and production `.env` remain unchanged.
2. **Completed (2026-12-06):** P0 reliability hardening — snapshot publish fix + scope/env/lint; suite was **400/400**; `docs/approvefy-v2-p0-reliability-report.md`.
3. **Completed (2026-12-06):** Shopify Flow triggers local PARTIAL — suite was **416/416**; `docs/approvefy-v2-shopify-flow-report.md`. Gap matrix **12/11/7/0**.
4. **Completed (2026-12-06):** Phase 04C durable FlowOutbox LOCAL — staging/shadow migration **28/28**; was suite **426/426**; `docs/approvefy-v2-flow-outbox-implementation-report.md`. Production migrate/Cron/secrets **not done**.
5. **Completed (2026-12-06):** Phase 05 conditional AND/OR LOCAL — suite **436/436**; `docs/approvefy-v2-conditional-logic-report.md`. Gap matrix **13/11/6/0**.
6. **Completed (2026-12-06):** Phase 13A spam hardening + Flow live-verification procedure — suite **566/566**; lint 0/0; build PASS; honeypot + multi-dimension RL; **no** CAPTCHA / new migration. Reports: `docs/approvefy-v2-phase13a-spam-protection-report.md`, `docs/approvefy-v2-shopify-flow-live-verification.md`.
7. **Completed (2026-12-06):** Phase 13A.2 distributed rate-limit **proposal** — `docs/approvefy-v2-distributed-rate-limit-proposal.md`.
8. **Completed (2026-12-06):** Phase 13B durable RL **LOCAL** — staging/shadow **30/30**; suite **578/578**; #25 COMPLETE LOCAL. Report: `docs/approvefy-v2-distributed-rate-limit-implementation-report.md`.
9. **Completed (2026-12-06):** Phase 13C conditional automatic approval **LOCAL** — **0** new migrations; suite **598/598**; #19 COMPLETE LOCAL. Report: `docs/approvefy-v2-automatic-approval-rules-report.md`.
10. **Completed (2026-12-06):** Phase 13D country-based requirements **LOCAL** — **0** new migrations; suite **618/618**; #6 COMPLETE LOCAL. Report: `docs/approvefy-v2-country-requirements-report.md`.
11. **Completed (2026-12-06):** Phase 13E responsive Desktop/Tablet/Mobile previews **LOCAL** — **0** migrations; storefront Δ0; suite **632/632**; #10 COMPLETE LOCAL. Manual browser QA left to owner. Report: `docs/approvefy-v2-responsive-device-preview-report.md`.
12. **Completed (2026-12-06):** Phase 13F lifecycle analytics LOCAL.
13. **Completed (2026-12-06):** Phase 13F.2 conversion funnel **LOCAL COMPLETE** — session table staging **31/31**; consent-aware collection; suite **664/664**; #28 COMPLETE (LOCAL). Production migrate/collection still blocked. Report: `docs/approvefy-v2-conversion-funnel-implementation-report.md`.
14. **Completed (2026-12-07):** Email template system redesign **LOCAL**. Five layouts, one renderer, Settings → Email split into notifications / branding / delivery. No new migration. Storefront asset delta **0**. Report: `docs/approvefy-v2-email-template-system-redesign-report.md`. Owner browser and live email-client checks are **not** done.
14b. **Completed (2026-12-07):** Email redesign **stabilization LOCAL** — gallery `borderColor` TypeScript fix (`strong`), deterministic Phase 13B staging rate-limit test, Form Builder `previewTablet` gaps closed (prose gaps **0**), Rust checkout-validation confirmed present and **7/7**. Suite **993/993**. No commit/push/deploy.
14c. **Completed (2026-12-07):** Compact Email Branding UI + logo upload/URL **LOCAL** — five-column responsive gallery, scaled full-email thumbnails, drop-zone + HTTPS URL, isolated `email-branding` local CDN (Shopify Files blocked pending `write_files`). Suite **1001/1001**. No commit/push/deploy.
14d. **Completed (2026-12-07):** Email branding template gallery simplified **LOCAL** — `s-select` Email layout dropdown + one live Desktop/Mobile preview; gallery/thumbnail path removed; logo storage unchanged. Suite **1002/1002**, Rust **7/7**, storefront Δ**0**. Report §20. No commit/push/deploy.
14e. **Completed (2026-12-07):** Email branding preview spacing fix **LOCAL** — auto-height content sizing (no fixed 720/760), tight width wrapper, sandbox `allow-same-origin` without scripts. Suite **1002/1002**, Rust **7/7**, storefront Δ**0**. Report §21. No commit/push/deploy.
14f. **Completed (2026-12-07):** Simplified notification email editor **LOCAL** — effective-content contract (editor=preview=send), compact Polaris editor, logo upload disabled (serve retained). Suite **1011/1011**, Rust **7/7**, storefront Δ**0**. Report §22. No commit/push/deploy.
14g. **Completed (2026-12-07):** Notification Message rich text editor **LOCAL** — Product Description-style `RichTextEditor.tsx` (Tiptap v3 + Polaris toolbar/overflow/source mode; colour/align/image/table), variables in toolbar, expanded sanitize, phase17 tests. Report §23. No commit/push/deploy.
14h. **Completed (2026-12-07):** RTE ↔ preview sync **LOCAL** — intentional-empty sentinel vs missing Body; cleared Message no longer revives builtins in preview/outbound. Suite **1028/1028**. Report §24. No commit/push/deploy.
15. **Next recommended owner-facing work (still local / non-prod):**
   - **Immediate:** Execute Phase 13J.7F manual checkout matrix M1–M6; return evidence for `docs/approvefy-v2-manual-checkout-evidence-report.md`.
   - Separate authorization for T2/T3/T4 owner-controlled emails + OTP before M7–M9.
   - Manual analytics checklist on `test-kqnmlfaz` (Phase 13F report §22).
   - Decide whether to approve analytics **event migration** for form views/starts.
   - Manual responsive preview checklist on `test-kqnmlfaz` (Phase 13E report §21).
   - Manual country-requirements checklist on `test-kqnmlfaz` (Phase 13D report §23).
   - Manual conditional-approval checklist (Phase 13C report §21).
   - Manual Shopify Flow run-history checklist (`docs/approvefy-v2-shopify-flow-live-verification.md`).
   - Optional spam manual checks (429 / 413 / Settings status) from Phase 13B report.
   - Manual direct-upload checklist on `test-kqnmlfaz` (Phase 13H.2 report §26) with `APPROVEFY_DIRECT_UPLOAD=1` + local Storage.
   - Manual storefront performance checklist (Phase 13I report §24) — first paint / network / lazy upload / CWV.
   - Separate approval required before **production** RateLimitBucket migrate, pepper, durable flag, FormConfigRevision migrate, FlowOutbox migrate, RegistrationUploadIntent migrate, OfflineTokenRefreshLease migrate, refresh coordinator flag, direct-upload flag/network/Storage, Cron, CAPTCHA.
   - Continue Phase 08C live walkthroughs (OTP, checkout protection, Plus/B2B when authorized).
   - Production release blockers in §4A / §4A.1 remain recorded and unchanged (nothing silently cleared).
   - **Do not start Phase 13J.8** until separately authorized.
