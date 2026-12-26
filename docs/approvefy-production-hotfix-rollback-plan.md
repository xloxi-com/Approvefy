# Approvefy — Phase 08B Production Security Hotfix Rollback & Safe Emergency Fallback Plan

> **Status:** HISTORICAL HOTFIX PLAN — superseded for Cloudflare cutover by `docs/approvefy-v2-production-rollout-and-rollback.md`.  
> **Core Safety Rule:** **NEVER** restore unrestricted public `INSERT`, `UPDATE`, `DELETE`, or bucket-listing policies on `b2b-uploads` as an emergency rollback!

---

## 1. Stage-by-Stage Rollback Compatibility Matrix (Critical Safety Guard)

| Rollout Stage | Safe to Roll Back App Code to `871f329` / `3b06b80`? | Exact Safe Recovery Strategy |
|---|---|---|
| **Stage A:** After setting `APPROVEFY_ENCRYPTION_KEY`, BEFORE deploying hotfix | **YES** (Zero impact; old code ignores `APPROVEFY_ENCRYPTION_KEY`) | Remove `APPROVEFY_ENCRYPTION_KEY` or leave configured. |
| **Stage B:** Immediately after deploying hotfix, BEFORE any new SMTP saves or file uploads | **YES** (Instant Vercel rollback to active pre-hotfix deployment) | Revert Vercel Production deployment; keep `vercel.json` cache fix prioritized for rapid re-deploy. |
| **Stage C:** After hotfix has written ANY new `enc:v2:` SMTP password under `APPROVEFY_ENCRYPTION_KEY` OR ANY new `storage://b2b-uploads/tenants/...` upload | **NO — DO NOT REVERT TO `871f329` / `3b06b80`!** Old app cannot decrypt `enc:v2:` records and cannot read `storage://` URIs! | **Security-Preserving Forward-Fix ONLY** (patch forward on `hotfix/approvefy-production-security`, or place affected endpoint in maintenance response while patching). Keep `APPROVEFY_ENCRYPTION_KEY` and `SHOPIFY_API_SECRET` intact! |
| **Stage D:** After dropping the 4 permissive `storage.objects` policies | **NO** (Old app falls back to `SUPABASE_ANON_KEY`, which fails once public policies are dropped) | **Fix Forward:** Ensure `SUPABASE_SERVICE_ROLE_KEY` or `SUPABASE_SECRET_KEY` is set in Vercel Production. NEVER restore public write/update/delete/list policies! |
| **Stage E:** After setting `b2b-uploads` `public = false` | **NO** (Old app fetches legacy public URLs directly, which return `400`/`404` on private buckets) | **Fix Forward:** Keep hotfix deployed; use `createSignedStorageUrl(ref, 60)` redirect in `/app/download-file` if large files hit Vercel payload limits (§3 Option A). |

### Quick Failure Triage

| Failure Scenario | Recommended Action |
|---|---|
| Elevated 5xx on `/api/config` or `/api/register` immediately after Step 3 (Stage B — zero new writes) | **Instant Vercel Deployment Rollback** to verified pre-hotfix deployment (`871f329` / `3b06b80`), while preparing rapid fix-forward. |
| Missing `SUPABASE_SERVICE_ROLE_KEY` / `SUPABASE_SECRET_KEY` causing upload/download 503 after Step 3 | **Fix Forward (< 2 min):** Add `SUPABASE_SERVICE_ROLE_KEY` (or `SUPABASE_SECRET_KEY`) in Vercel Production env vars and redeploy hotfix. |
| Legacy merchant file downloads fail after Step 5 (`public = false`) | **Diagnose & Fix Forward (< 5 min):** Check Vercel logs for `/app/download-file`. Do **NOT** revert to `871f329`/`3b06b80` and do **NOT** restore public write/delete/list policies! Use §3 Option A (short-lived signed URLs) if payload size is the cause. |
| SMTP send failure after Step 2/3 | Verify `SHOPIFY_API_SECRET` was NOT altered in Vercel (required for decrypting legacy `enc:` records). Fix forward by verifying env vars; NEVER remove `APPROVEFY_ENCRYPTION_KEY` once any new SMTP password has been saved under it. |

---

## 2. Application & Vercel Environment Rollback

### 2.1 Application Rollback (Vercel Instant Rollback)
1. Open Vercel Dashboard -> Project -> **Deployments**.
2. Locate the verified pre-hotfix production deployment (`3b06b8042f8036f78a3751681fd55b03c0c2e764`).
3. Click **Promote to Production** / **Instant Rollback**.
4. **Important Caveat:** If Step 3 already accepted new registrations with `storage://b2b-uploads/tenants/...` references OR Step 5 already set `public = false`, rolling back to `3b06b80` will NOT understand `storage://` URIs! In that scenario, **fix forward on the hotfix branch** rather than promoting `3b06b80`.

### 2.2 `APPROVEFY_ENCRYPTION_KEY` Handling During Rollback
- Because `crypto.server.ts` preserves backward-compatible decryption of legacy `enc:` (AES-CBC) and prior `enc:v2:` records under `SHOPIFY_API_SECRET`:
  - **NEVER delete or rotate `SHOPIFY_API_SECRET` during rollback.**
  - If any merchant saved new SMTP credentials after Step 3, those rows are encrypted with `APPROVEFY_ENCRYPTION_KEY` — removing `APPROVEFY_ENCRYPTION_KEY` would make those newly saved credentials unreadable. Keep `APPROVEFY_ENCRYPTION_KEY` backed up in the owner's encrypted vault.

---

## 3. Safer Emergency Fallback for Supabase Storage (NEVER Restore Public Write Policies!)

If a critical, unforeseen compatibility issue occurs after Step 5 (`public = false`) and a fix-forward on `/app/download-file` will take longer than acceptable merchant downtime:

### Strictly Forbidden Rollback Actions
- **DO NOT** recreate `"Allow public uploads to b2b-uploads"` (`INSERT` for `public`/`anon`).
- **DO NOT** recreate `"Allow public updates to b2b-uploads"` (`UPDATE` for `public`/`anon`).
- **DO NOT** recreate `"Allow public deletes from b2b-uploads"` (`DELETE` for `public`/`anon`).
- **DO NOT** recreate `"Allow public read access to b2b-uploads"` (`SELECT` on `storage.objects`, which allows anonymous bucket listing/enumeration!).

### Permitted Temporary Emergency Fallback (Time-Boxed, Owner-Approved Only)
1. **Option A (Preferred — Zero Public Exposure):** Generate short-lived signed URLs (`createSignedStorageUrl(ref, 60)` — already built into `app/lib/supabase.server.ts`!) and redirect authenticated `/app/download-file` requests to the 60-second signed URL instead of proxying bytes through the serverless function (useful if large files hit Vercel's 4.5 MB response payload limit!).
2. **Option B (Last-Resort Temporary Read-Only Fallback — MAX 24h Window):** Only if an unpatched external dependency requires legacy public object URLs while fixing forward:
   - Keep **ALL 4 `storage.objects` policies DROPPED** (anonymous upload, update, delete, and bucket listing remain **100% BLOCKED**!).
   - Temporarily set `UPDATE storage.buckets SET public = true WHERE id = 'b2b-uploads';` **with a mandatory incident ticket and < 24h fix-forward deadline** to return to `public = false`.
   - Never keep `public = true` as a permanent state.

---

## 4. Database & Storage Full Recovery Reference

- **Zero Schema Changes in Phase 08B:** No `prisma migrate` rollback is needed because Phase 08B introduces `0` schema migrations (`26/26` production migrations untouched).
- **Zero Production Data / Object Deletions in Phase 08B:** No rows or Storage objects are deleted or rewritten during Phase 08B.
- **Disaster Recovery:** Use the fresh Step 1 encrypted PostgreSQL backup + Storage backup (verified with SHA-256 checksums before rollout), or Supabase PITR if confirmed enabled by the owner.
