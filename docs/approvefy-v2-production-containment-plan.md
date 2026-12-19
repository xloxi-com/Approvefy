# Approvefy V2 — Urgent Production Security Containment Package

> **Date:** 2026-12-04 | **Execution Status:** **PREPARED ONLY — ZERO PRODUCTION CHANGES APPLIED**
> **Principle:** Urgent production security containment MUST be executed independently from unreleased V2 features. Do NOT deploy the entire `feature/approvefy-v2` branch solely to close an active production exposure.

---

## Containment Execution Order (7 Independent Steps)

### Step 1: Remove Unsafe Public `/api/config` CDN Caching Override (`vercel.json`)
- **Risk:** `vercel.json` currently forces `public, s-maxage=300` on `/api/config`, risking cross-tenant/cross-customer cache leakage when `logged_in_customer_id` is present.
- **Exact Patch:** Remove the `/api/config` static `Cache-Control: public, s-maxage=300` header rule from `vercel.json` so route-level `private, no-store` headers in `app/routes/api.config.tsx` are authoritative.
- **Depends on Phase 03C Migrations?** **NO.**
- **Merchant Impact:** None (slightly higher origin hit rate on `/api/config`, already backed by in-memory tenant cache).
- **Verification:** `curl -I https://<prod-host>/api/config?...` confirms `Cache-Control: private, no-store` (no `public`, no `s-maxage`).
- **Rollback:** Restore previous `vercel.json` commit if unexpected origin load spike occurs (prefer short private caching over public CDN caching).

### Step 2: Configure Dedicated `APPROVEFY_ENCRYPTION_KEY` in Production Vercel Environment
- **Risk:** Currently falls back to `SHOPIFY_API_SECRET` if `APPROVEFY_ENCRYPTION_KEY` is unset.
- **Exact Change:** Generate a random 64-char hex secret (`openssl rand -hex 32`), store in Vercel Production env as `APPROVEFY_ENCRYPTION_KEY` (and offline vault), and deploy `app/lib/crypto.server.ts` (Phase 07 rotation-safe version).
- **Compatibility:** Verified via automated test — `decryptSecretCompat` decrypts BOTH legacy `enc:` AES-CBC AND prior `enc:v2:` AES-GCM SMTP records created under `SHOPIFY_API_SECRET`, while encrypting all new writes under `APPROVEFY_ENCRYPTION_KEY`.
- **Depends on Phase 03C Migrations?** **NO.**
- **Verification:** Send a test SMTP email from an existing merchant with stored SMTP credentials + save a new SMTP password and verify round-trip.
- **Rollback:** Remove `APPROVEFY_ENCRYPTION_KEY` ONLY if zero new records were encrypted with it; otherwise retain both keys.

### Step 3: Immediate Two-Stage Containment on Production Supabase Storage (`b2b-uploads`)
- **Risk:** Four overly permissive policies on `storage.objects` for bucket `b2b-uploads` allow public/anonymous listing, upload, update, or deletion.
- **Prerequisites:** Fresh verified encrypted Storage backup (already captured `5/5` OK; capture a fresh pre-cutover delta backup right before executing).
- **Stage 3A (Immediate — Zero App Dependency):**
  - Drop the 3 overly permissive public write/update/delete policies on `storage.objects` for `b2b-uploads` (`INSERT`, `UPDATE`, `DELETE` for `anon`/`authenticated`). Server uploads already use the trusted `service_role` key, which bypasses RLS safely.
  - **Depends on Phase 03C Migrations?** **NO.**
- **Stage 3B (Immediately After Deploying Authenticated File Download Routes `/app/download-file` & `/app/customer-file/$id`):**
  - Drop the public `SELECT` policy on `storage.objects` for `b2b-uploads` and execute `UPDATE storage.buckets SET public = false WHERE id = 'b2b-uploads';`.
  - All new uploads go to private tenant-scoped paths (`<shop-hash>/<registration-id>/<uuid>.<ext>`), served exclusively via admin-authenticated short-lived signed URLs (`Cache-Control: private, no-store`).
  - **Depends on Phase 03C Migrations?** **NO** for bucket privacy; **YES** only when enabling `RegistrationFile` relational metadata tracking in V2.
- **Verification:** Confirm anonymous HTTP `GET`, `POST`, `DELETE`, and `LIST` against `b2b-uploads` return `400`/`403`, while authenticated merchant download in Admin succeeds.
- **Rollback:** Re-enable `SELECT` policy temporarily ONLY if an emergency legacy URL consumer breaks (never re-enable public `INSERT`/`UPDATE`/`DELETE`).

### Step 4: Deploy Runtime-Reachable Dependency Security Patches
- **Exact Patch:**cherry-pick/apply `package.json` & `package-lock.json` upgrades (`api-translator` removed, `react-router` & `@react-router/*` `^7.18.7`, `sharp` `^0.35.6`, `nodemailer` `^10.6.3`, `npm audit fix` transitive patches).
- **Result:** `0` runtime-reachable critical advisories, `0` runtime-reachable high advisories.
- **Depends on Phase 03C Migrations?** **NO.**
- **Verification:** `npm test`, `npm run build`, smoke test OAuth + email sending + logo image resize.
- **Rollback:** Revert `package.json` + `package-lock.json` and redeploy previous Vercel deployment.

### Step 5: Real Non-Production Supabase RLS Verification
- Execute `docs/approvefy-v2-live-integration-test-plan.md` §3 on an isolated non-production Supabase project BEFORE Stage 3B cutover to verify `anon`/`authenticated` denials and `service_role` signed URL behavior.

### Step 6: Legacy `passwordHash` Retirement Strategy (Separate Maintenance Window)
- **Zero automatic deletions in containment or V2.0.**
- After V2.0 deploys (which writes zero new reversible passwords) and active Classic merchants migrate or confirm no pending Classic activations rely on `passwordHash`:
  1. Take a fresh encrypted DB backup.
  2. Null out `passwordHash` for `status IN ('approved', 'denied')` and for all `customerAccountsVersion = 'new'` tenants in bounded batches.
  3. Drop column only in a future major release.

### Step 7: Historical Storage Cleanup Decision (Deferred)
- Preserve the 2 historical missing Storage references and 3 unreferenced Storage objects identified in Phase 03A until a separate owner-approved cleanup script is authorized.
