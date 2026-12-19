# Approvefy — Phase 08B Production Security Hotfix Deployment Checklist

> **Status:** PREPARED — **NOT EXECUTED** (Requires explicit owner approval to begin Phase 08B)  
> **Hotfix Branch:** `hotfix/approvefy-production-security` (worktree: `D:\Code Project\shopify apps\Approvefy\Approvefy\_approvefy-hotfix-worktree`)  
> **Schema Impact:** **ZERO** database migrations (runs on existing 26-migration production schema)  
> **Shopify Scope / Config Impact:** **ZERO** new OAuth scopes, **ZERO** Shopify CLI deploy required, **ZERO** Strict B2B activation

---

## 1. Mandatory Owner Dashboard Pre-Flight Checklist (Complete BEFORE Phase 08B)

| # | Platform | Item to Confirm | Required State / Action | Status |
|---|---|---|---|---|
| 1 | **Supabase Dashboard** | Billing Plan, Daily Backup Retention & PITR | Confirm plan tier, backup retention days, and whether PITR is enabled. If PITR is OFF, document explicit owner risk acceptance before proceeding. | `[ ] Owner to verify` |
| 2 | **Vercel Dashboard (`filmsaji-5568s-projects`)** | Active Production Deployment Commit SHA & Team Plan Tier | **DISCREPANCY DETECTED IN PRE-FLIGHT:** GitHub Deployments (`xloxi-com/Approvefy`) shows latest `vercel[bot]` Production deploy is **`871f329d466d8fdb82bf562c42e74ef6cbe2da09`** (2026-09-07, `filmsaji-5568s-projects`), NOT `3b06b8042f8036f78a3751681fd55b03c0c2e764` (`2026-12-02`, `shopify.app.toml` only). Confirm in `filmsaji-5568s-projects` Vercel Dashboard: (a) active live commit SHA, (b) why `3b06b80` did not trigger Vercel deploy, and (c) Vercel team plan tier (Hobby vs Pro — needed for V2 Phase 08D scheduler design). | `[ ] Owner to verify (BLOCKER)` |
| 3 | **Vercel Dashboard (`filmsaji-5568s-projects`)** | Production Environment Variables | Confirm `DATABASE_URL`, `DIRECT_URL`, `SHOPIFY_API_KEY`, `SHOPIFY_API_SECRET`, `SUPABASE_URL`, and **EITHER `SUPABASE_SERVICE_ROLE_KEY` OR `SUPABASE_SECRET_KEY`** exist in Vercel Production (local `.env` has `SUPABASE_SECRET_KEY` only — do NOT assume Vercel Production has it!). Confirm NO `VITE_*` client exposure. | `[ ] Owner to verify (BLOCKER)` |
| 4 | **Vercel Dashboard** | New `APPROVEFY_ENCRYPTION_KEY` | Ready to add cryptographically random 64-hex-char (256-bit) key generated locally via clipboard (never printed/committed). | `[ ] Ready for Step 2` |
| 5 | **Shopify Partner Dashboard** | App URL, Redirect URLs & App Proxy | Confirm App URL, Allowed Redirection URLs, and App Proxy subpath match active Vercel production domain. | `[ ] Owner to verify` |
| 6 | **Shopify Partner Dashboard** | Protected Customer Data (PCD) Access | Confirm Level 1 & Level 2 PCD approval status for customer name/email/phone/address fields. | `[ ] Owner to verify` |
| 7 | **Shopify Partner Dashboard** | Existing OAuth Scopes | Confirm production scopes remain unchanged (hotfix adds zero scopes). | `[ ] Owner to verify` |
| 8 | **Shopify Partner Dashboard** | Storefront Network Access Declarations | Confirm `shopify.app.toml` network access declaration matches Partner Dashboard. | `[ ] Owner to verify` |
| 9 | **Shopify Partner Dashboard** | Compliance Webhooks (`customers/data_request`, `customers/redact`, `shop/redact`) | Confirm endpoints point to `/webhooks/compliance` (or `/api/webhooks` — both hardened in hotfix). | `[ ] Owner to verify` |
| 10 | **Shopify & Supabase (for Phase 08C)** | Dev Store & Non-Production Supabase Project | Confirm availability of isolated Shopify Plus B2B + Classic dev stores and an isolated non-production Supabase project for Phase 08C live integration testing. | `[ ] Owner to verify` |
| 11 | **App Store Compliance** | Privacy Policy, Terms of Service & Billing Mode | Confirm live Privacy Policy/ToS URLs and production billing test mode = `false`. | `[ ] Owner to verify` |

---

## 2. Step-by-Step Approval-Gated Production Rollout Sequence

> **CRITICAL ORDERING RULE:** Deploy the hotfix application code (Step 3) **BEFORE** tightening Supabase Storage `SELECT` policy and flipping `b2b-uploads` to `public = false` (Steps 4–5). Otherwise, legacy merchant file links would break during the transition window!

---

### Step 1 — Capture Fresh Pre-Deployment Encrypted Backups (MANDATORY)

- **Target Environment:** Production PostgreSQL (read-only `pg_dump`) + Production Supabase Storage `b2b-uploads` (read-only download) -> Off-repo encrypted vault `D:\Code Project\shopify apps\Approvefy\Approvefy\_approvefy-v2-backups\`
- **Files / Settings Affected:** None (read-only backup capture)
- **Prerequisites:** Owner approval for Phase 08B; existing off-repo backup passphrase key intact (`_keys\approvefy-backup-passphrase.key`)
- **Required Permissions:** Read-only PostgreSQL connection + Supabase service-role read
- **Exact Verified Commands (Execute from `d:\Code Project\shopify apps\Approvefy\Approvefy\b2b-customer-valid` ONLY during approved Phase 08B window — NEVER store output inside Git):**
  1. **Fresh Encrypted PostgreSQL Backup** (AES-256-GCM + `pg_restore --list` + metadata + `SHA256SUMS.txt` auto-verification):
     ```powershell
     $env:APPROVEFY_ALLOW_DB_BACKUP = "1"
     $env:APPROVEFY_BACKUP_PASSPHRASE_FILE = "D:\Code Project\shopify apps\Approvefy\Approvefy\_approvefy-v2-backups\_keys\approvefy-backup-passphrase.key"
     node scripts/db-backup/prepare-pg-backup.cjs --execute --confirm-read-only-source-backup --out-dir="D:\Code Project\shopify apps\Approvefy\Approvefy\_approvefy-v2-backups\prod-db"
     Remove-Item Env:APPROVEFY_ALLOW_DB_BACKUP -ErrorAction SilentlyContinue
     ```
  2. **Fresh Encrypted Supabase Storage `b2b-uploads` Backup** (masked key prompt, AES-256-GCM per-object encryption, object reconciliation, in-memory decryption verification, `SHA256SUMS.txt` verification):
     ```powershell
     powershell -ExecutionPolicy Bypass -File scripts/db-backup/run-storage-backup.ps1
     ```
  3. Confirm both `SHA256SUMS.txt` manifests report `ok: true` and object reconciliation accounts for the historical 2 missing refs & 3 unreferenced objects without modifying any source object.
- **Expected Effect:** Fresh point-in-time encrypted backups captured immediately before any change.
- **Potential Merchant Impact:** None (brief read-only load).
- **Verification Method:** All SHA-256 checksums match and encrypted archive decrypt-header check passes.
- **Rollback Method:** N/A (read-only).
- **Abort Criteria:** Any backup script error, checksum mismatch, or incomplete Storage download -> **STOP immediately**.

---

### Step 2 — Configure Dedicated `APPROVEFY_ENCRYPTION_KEY` in Vercel Production

- **Target Environment:** Vercel Dashboard -> Project -> Settings -> Environment Variables (`Production`)
- **Files / Settings Affected:** Vercel Production env var `APPROVEFY_ENCRYPTION_KEY` (and confirm `SUPABASE_SERVICE_ROLE_KEY` is present!)
- **Prerequisites:** Step 1 fresh backup verified.
- **Required Permissions:** Vercel Project Admin/Owner.
- **Procedure (Zero Terminal Print):**
  1. On owner's local machine, run:
     ```powershell
     node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('hex'))" | Set-Clipboard
     ```
  2. Paste directly into Vercel Production env var `APPROVEFY_ENCRYPTION_KEY` (mark Sensitive).
  3. Store the key securely in the owner's password manager / encrypted off-repo key vault (NEVER in Git, chat, or `.env` commits).
  4. Clear local clipboard immediately: `Set-Clipboard -Value ""`.
- **Expected Effect:** Ready for hotfix code to use AES-256-GCM with dedicated key while seamlessly decrypting existing legacy `enc:` SMTP passwords via `SHOPIFY_API_SECRET`.
- **Potential Merchant Impact:** Zero until Step 3 deploy; zero after Step 3 deploy (backward-compatible decryption verified).
- **Verification Method:** Confirm `APPROVEFY_ENCRYPTION_KEY` and `SUPABASE_SERVICE_ROLE_KEY` appear as configured Production env vars in Vercel Dashboard.
- **Rollback Method:** Remove `APPROVEFY_ENCRYPTION_KEY` ONLY if no new SMTP passwords have been written under it (see Rollback Plan).
- **Abort Criteria:** Missing `SUPABASE_SERVICE_ROLE_KEY` -> **STOP before deploying** (hotfix removes `SUPABASE_ANON_KEY` fallback!).

---

### Step 3 — Deploy Security Hotfix Application & `vercel.json` Cache Patch

- **Target Environment:** GitHub (`main` via reviewed PR from `hotfix/approvefy-production-security`) -> Vercel Production
- **Files / Settings Affected:** Exact 24-file hotfix diff (`vercel.json`, `app/lib/crypto.server.ts`, `app/lib/security.server.ts`, `app/lib/supabase.server.ts`, `app/lib/gdpr-compliance.server.ts`, `app/lib/smtp.server.ts`, `app/lib/open-billing-confirmation.client.ts`, `app/lib/approval-email.server.ts`, `app/lib/rejection-email.server.ts`, `app/lib/translate.server.ts`, `app/models/approval.server.ts`, `app/routes/app.customer-file.$id.tsx`, `app/routes/app.download-file.ts`, `app/routes/app.customers.$id.tsx`, `app/routes/app.customers._index.tsx`, `app/routes/app.export-customers.tsx`, `app/routes/api.config.tsx`, `app/routes/api.register.tsx`, `app/routes/api.check-phone.tsx`, `app/routes/webhooks.compliance.tsx`, `app/routes/api.webhooks.tsx`, `package.json`, `package-lock.json`, `tests/hotfix-security.test.mjs`).
- **Prerequisites:** Steps 1 & 2 complete; Vercel Production commit verified matching `3b06b80`.
- **Required Permissions:** GitHub repo push/merge + Vercel Production deploy.
- **Expected Effect:**
  - `/api/config` switches immediately to `Cache-Control: private, no-store, max-age=0` (CDN leakage closed).
  - Cross-tenant approvals, denials, deletions, and unauthenticated file downloads blocked immediately.
  - Admin View/Download routes all existing legacy public URLs AND new private uploads through authenticated server-side `/app/download-file`.
  - New storefront file uploads write to private tenant-scoped paths (`storage://b2b-uploads/tenants/<hash>/...`).
  - GDPR webhooks handle post-uninstall `shop/redact` cleanly.
- **Potential Merchant Impact:** Zero disruption to existing merchants, registrations, SMTP settings, billing, forms, or themes.
- **Verification Method:**
  1. `curl -sI "https://<prod-host>/api/config?shop=<verified-shop>"` -> verify `cache-control: private, no-store, max-age=0` and NO `x-vercel-cache: HIT`.
  2. Unauthenticated `GET /app/customer-file/db-<any-id>?field=x` -> verify redirect/401 (NEVER `200`).
  3. Authenticated merchant opens an existing registration with a legacy file attachment -> verify **View** and **Download** succeed via `/app/download-file`.
  4. Verify merchant SMTP test email / settings read succeeds (legacy `enc:` decryption verified).
  5. Verify Vercel Logs show zero `Storage credentials are not configured` or `Missing encryption key` errors.
- **Rollback Method:** Instant Vercel Production rollback to previous deployment `3b06b80` (ONLY if Step 5 has not yet flipped `b2b-uploads` to private — otherwise follow Rollback Plan §2).
- **Abort Criteria:** Authenticated merchant file downloads fail OR SMTP decryption fails OR elevated 5xx rate -> **STOP immediately; DO NOT execute Steps 4–5; trigger Rollback Plan**.

---

### Step 4 — Remove 4 Overly Permissive Supabase `storage.objects` Policies (`b2b-uploads`)

- **Target Environment:** Production Supabase SQL Editor (`storage.objects` RLS policies)
- **Prerequisites:** Step 3 deployed AND verified healthy (especially authenticated `/app/download-file` and new private uploads via `service_role`!).
- **Required Permissions:** Supabase Project Owner / SQL Editor.
- **Exact Reviewed SQL (DO NOT RUN IN PHASE 08A — FOR PHASE 08B EXECUTION ONLY):**

```sql
-- Phase 08B Step 4: Inspect existing b2b-uploads policies before dropping
SELECT policyname, cmd, roles, qual, with_check
FROM pg_policies
WHERE schemaname = 'storage'
  AND tablename = 'objects'
  AND (
    qual ILIKE '%b2b-uploads%'
    OR with_check ILIKE '%b2b-uploads%'
    OR policyname ILIKE '%b2b%'
  );

-- Drop the 4 overly permissive public/anon policies on b2b-uploads
-- (Exact policy names verified in Phase 03A audit; verify SELECT output above matches before executing)
BEGIN;

DROP POLICY IF EXISTS "Allow public uploads to b2b-uploads" ON storage.objects;
DROP POLICY IF EXISTS "Allow public updates to b2b-uploads" ON storage.objects;
DROP POLICY IF EXISTS "Allow public deletes from b2b-uploads" ON storage.objects;
DROP POLICY IF EXISTS "Allow public read access to b2b-uploads" ON storage.objects;

-- Note: Supabase `service_role` bypasses RLS automatically; NO public/anon policies are needed.
-- Verify zero public/anon policies remain for b2b-uploads:
SELECT policyname, cmd, roles
FROM pg_policies
WHERE schemaname = 'storage'
  AND tablename = 'objects'
  AND (qual ILIKE '%b2b-uploads%' OR with_check ILIKE '%b2b-uploads%');

COMMIT;
```

- **Expected Effect:** Immediately blocks anonymous uploads, updates, deletions, and `list()` enumeration on `b2b-uploads`. Server-side `service_role` uploads/downloads continue unaffected.
- **Potential Merchant Impact:** Zero (all legitimate access now runs server-side via `service_role`).
- **Verification Method:**
  1. Attempt anonymous `POST` upload using anon key -> MUST return `403`.
  2. Attempt anonymous `LIST` / `DELETE` using anon key -> MUST return `403` / empty.
  3. Confirm new storefront file upload via `/api/register` succeeds (uses server-side `service_role`).
- **Rollback Method:** Never restore public write/delete/list policies! See `docs/approvefy-production-hotfix-rollback-plan.md` §3.
- **Abort Criteria:** Legitimate server-side upload via `/api/register` fails -> verify `SUPABASE_SERVICE_ROLE_KEY` in Vercel before proceeding to Step 5.

---

### Step 5 — Transition `b2b-uploads` Bucket to Private (`public = false`) & Purge CDN Cache

> **MANDATORY PRE-CUTOVER GATE:** Before running Step 4 or Step 5 against production, execute an **isolated real non-production Supabase integration test** exercising real upload (`storage://...`) -> authenticated `/app/download-file` (for both new `storage://` AND legacy `.../object/public/...` refs) -> drop 4 permissive policies -> `updateBucket('b2b-uploads', { public: false })` -> anonymous `400/404` rejection. A local disk Storage adapter alone is NOT sufficient proof of real Supabase RLS & secret-key behavior.  
> **HONEST SECURITY NOTE:** While `b2b-uploads` remains `public = true`, tenant-scoped object paths (`tenants/<shopHash>/registrations/...`) are **NOT private** — public access is only disabled once `public = false` is applied and verified.

- **Target Environment:** Production Supabase Storage (`b2b-uploads` bucket ONLY — zero effect on any unrelated bucket, zero object deletion/rewriting)
- **Prerequisites:** Real non-production Supabase hotfix test PASS; Steps 3 & 4 deployed and verified (`service_role` / `sb_secret` download of existing legacy files via `/app/download-file` confirmed working!).
- **Required Permissions:** Supabase Project Owner (Dashboard or server-side Storage API with `sb_secret_...` / `service_role` key).
- **Supported Official Supabase Method (Preferred over direct SQL mutation of `storage.buckets`):**
  - **Option 1 (Supabase Dashboard — Recommended):** Storage -> `b2b-uploads` -> Bucket Settings -> toggle **Public bucket** to **OFF** -> Save.
  - **Option 2 (Official Supabase Storage JS API, run once server-side with secret key):**
    ```js
    const { error } = await supabase.storage.updateBucket("b2b-uploads", {
      public: false,
      fileSizeLimit: 25 * 1024 * 1024,
      allowedMimeTypes: ["image/jpeg", "image/png", "application/pdf"],
    });
    ```
  - **Post-Flip CDN Cache Purge (Supabase Pro Plan and above):** Previously cached public URLs may remain served by Supabase's CDN until cache expiry. On Pro+, invoke `await supabase.storage.purgeBucketCache("b2b-uploads")` using the secret key (propagates within ~60 seconds). On Free plan, manual CDN purge is unavailable and previously cached public URLs expire per CDN TTL; browser caches are never cleared remotely.
  - **Read-Only SQL Verification (Confirm bucket state):**
    ```sql
    SELECT id, name, public, updated_at
    FROM storage.buckets
    WHERE id = 'b2b-uploads';
    -- Expected: public = false
    ```

- **Expected Effect:**
  - Direct anonymous requests to `https://<project>.supabase.co/storage/v1/object/public/b2b-uploads/...` are immediately rejected by Supabase Storage (`400/404`, subject to prior edge cache expiry up to ~3600s for any previously fetched URL).
  - Authenticated merchants continue viewing and downloading **both** legacy files AND new uploads via `/app/download-file` (`service_role`).
  - Zero production Storage objects are deleted or rewritten.
- **Potential Merchant Impact:** Any external bookmark directly referencing a raw `.../object/public/b2b-uploads/...` URL outside Approvefy Admin will no longer work anonymously (intended security remediation); all Approvefy Admin View/Download buttons continue working seamlessly.
- **Verification Method:**
  1. `curl -sI "<known-legacy-public-url>"` (with cache-busting query `?v=verify08b`) -> MUST NOT return `200 OK` (returns `400`/`404`).
  2. Authenticated merchant in Approvefy Admin opens a legacy registration file -> **View** and **Download** return `200 OK` with `Cache-Control: private, no-store, max-age=0`.
  3. Authenticated merchant submits & downloads a new registration file -> returns `200 OK` from `storage://b2b-uploads/tenants/...`.
- **Rollback Method:** Follow `docs/approvefy-production-hotfix-rollback-plan.md` §3 (never restore public write/delete/list policies!).
- **Abort Criteria:** Authenticated merchant downloads fail -> inspect Vercel logs & `SUPABASE_SERVICE_ROLE_KEY`; follow safe emergency fallback in Rollback Plan.

---

### Step 6 — Post-Deployment Security Smoke Test & Cache Purge

1. Trigger Vercel Dashboard CDN/Data Cache purge (if applicable).
2. Re-verify `/api/config` returns `Cache-Control: private, no-store, max-age=0` across two consecutive requests.
3. Re-verify unauthenticated `/app/customer-file/*` and `/app/download-file` reject requests (`401`/`302`).
4. Confirm zero elevated 4xx/5xx error spikes over 30-minute observation window.
5. Record Phase 08B completion timestamp and proceed to **Phase 08C** (Real Isolated Shopify & Supabase Integration Verification) only when separately authorized.
