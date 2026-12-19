# Approvefy V2 — Staged Production Rollout & Rollback Plan

> **Date:** 2026-12-04 | **Status:** **PLAN ONLY — PRODUCTION DEPLOYMENT NOT AUTHORIZED**
> **Hard Gate:** Do NOT begin Stage 1 until:
> 1. Urgent Production Containment (`docs/approvefy-v2-production-containment-plan.md`) is completed and verified.
> 2. Live Dev-Store & Non-Prod Supabase Integration Tests (`docs/approvefy-v2-live-integration-test-plan.md`) all PASS.
> 3. Supabase Dashboard **PITR retention** is confirmed by the owner.

---

## 1. Candidate Production Configuration Patches (NOT Applied to Protected Files)

### Candidate Patch A: `vercel.json`
- Remove the static `/api/config` `Cache-Control: public, s-maxage=300` header override so `app/routes/api.config.tsx` (`Cache-Control: private, no-store`) governs caching.

### Candidate Patch B: `shopify.app.toml` / `shopify.app.customer-b2b.toml`
- Update `webhooks.api_version = "2026-10"` (preserving existing `client_id`, `application_url`, `app_proxy`, and storefront network access declarations).
- Add `read_validations,write_validations` to `access_scopes.scopes` when releasing the native Cart & Checkout Validation Function (note: adding scopes triggers a one-time merchant reauthorization prompt in Shopify Admin; existing merchants who have not yet reauthorized remain safely in Checkout Protection `off` mode with zero checkout disruption).

---

## 2. Staged Production Deployment Order

1. **Stage 0 — Pre-Deployment Fresh Backup & PITR Confirmation:**
   - Capture fresh encrypted production PostgreSQL backup (`pg-backup`) and Supabase Storage backup (`storage-backup`) off-repo; verify `SHA256SUMS.txt`.
   - Confirm Supabase PITR retention window and restore target readiness.
2. **Stage 1 — Environment Variables (Vercel Production):**
   - Verify `APPROVEFY_ENCRYPTION_KEY` (>= 32 random bytes) is set alongside `SHOPIFY_API_SECRET`.
   - Confirm `SHOPIFY_APP_URL`, `DATABASE_URL`, `DIRECT_URL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`.
3. **Stage 2 — Additive Database Migration (`26` -> `27`):**
   - Run `prisma migrate deploy` against production `DIRECT_URL` ONLY after Stage 0 backup checksums pass.
   - Migration `20261204153000_phase03c_additive_b2b_audit_and_files` is strictly additive (`ADD COLUMN`, new tables `ApprovalAuditLog` & `RegistrationFile`, day-1 RLS deny-by-default); zero existing columns or rows altered or dropped.
   - Verify `Strict B2B Mode` remains `false` (`off`) by default for every existing merchant.
4. **Stage 3 — Application & Theme/Function Extension Release:**
   - Deploy V2 React Router build (`api_version = "2026-10"`, 0 REST calls, Commit-Before-Grant outbox, patched dependencies).
   - Deploy Shopify App version including `extensions/registration-form` (rebuilt assets verified) and `extensions/checkout-validation` (`2026-10` WASM, `46,283` B).
5. **Stage 4 — Private Storage Cutover:**
   - Verify authenticated file downloads in Admin, then execute Stage 3B of `docs/approvefy-v2-production-containment-plan.md` (`public = false` on `b2b-uploads`, drop public `SELECT` policy).
6. **Stage 5 — Post-Deploy Smoke Tests & Monitoring:**
   - Verify `/api/config` returns `Cache-Control: private, no-store`.
   - Verify existing merchant storefront registration form loads, Login/Register tabs render, OTP handoff redirects cleanly, and existing SMTP credentials decrypt.
   - Verify Checkout Protection defaults to `off` for existing merchants; test opt-in Legacy Tag and Strict B2B on a designated pilot merchant only.
   - Monitor Vercel function logs, PostgreSQL error rate, Shopify GraphQL throttling/userErrors, and `ApprovalAuditLog` failure events for 48 hours.

---

## 3. Emergency Checkout Disable & Zero-Destruction Rollback Procedure

### Emergency Checkout Protection Disable (< 60 seconds, zero deployment required)
- In Shopify Admin -> Approvefy -> Settings -> Checkout Protection -> click **Disable Protection** (or directly in Shopify Admin -> Settings -> Checkout -> Checkout rules -> toggle off `Approvefy Checkout Protection`). Buyers can check out immediately with zero code rollback.

### Application Rollback (Without Destructive Schema Removal)
1. **Vercel Rollback:** Promote the previous known-good production deployment in Vercel Dashboard (instant).
2. **Shopify App Version Rollback:** Release the prior Shopify App version via Shopify CLI / Partner Dashboard if an extension regression occurs.
3. **Database Rollback Policy:** **DO NOT** run `DROP TABLE` or `DROP COLUMN` on migration `20261204153000_phase03c_additive_b2b_audit_and_files` — all new columns are nullable/defaulted and backward-compatible with V1 code. Only restore from the Stage 0 encrypted backup in a catastrophic data-corruption event.
