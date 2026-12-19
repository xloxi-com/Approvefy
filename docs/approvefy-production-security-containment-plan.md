# Approvefy — Urgent Production Storage Security Containment Plan

> **Date:** 2026-12-08  
> **Status:** ASSESSMENT COMPLETE — **STOPPED AT OWNER APPROVAL GATE**  
> **Method:** Read-only production metadata inspection + code comparison (live tip `871f329` vs prepared hotfix / V2).  
> **Emergency containment EXECUTED 2026-12-08 (owner-authorized):** write policies dropped, bucket `b2b-uploads` set `public=false`, `Public Access` dropped. Objects intact (3). Hotfix deploy + CDN plan confirmation still outstanding.

---

## Executive answers (Priority questions)

### 1. Can the production bucket safely become private **immediately**?

**No.**

Live production app (`871f329`, 2026-09-07) downloads files by **HTTP `fetch()` of the public Supabase URL**. After `public=false`, those fetches fail and Admin View/Download breaks for legacy public URLs **unless** private-compatible download code is deployed first.

**Trade-off (urgent):** Leaving `public=true` continues potential anonymous exposure (including dangerous public **INSERT/UPDATE/DELETE** policies). Flipping private *without* a hotfix temporarily interrupts merchant file downloads. **Prefer short download disruption after a prepared hotfix deploy over indefinite public exposure** — but **do not flip before hotfix deploy**.

### 2. Is a minimal compatibility hotfix required first?

**Yes.**

Use the **already prepared Phase 08B / `hotfix/approvefy-production-security` worktree** (private-compatible `/app/download-file` via service-role `downloadFileFromStorage`, legacy public URL parse + private `storage://` writes).  
**Do not** bundle unfinished Approvefy V2 (35 migrations / Phase 17–18) into this containment cutover.

Ordering rule (non-negotiable):

1. Fresh encrypted backups + checksums  
2. Confirm Vercel Production has `SUPABASE_SECRET_KEY` or `SUPABASE_SERVICE_ROLE_KEY`  
3. Deploy storage-compatible hotfix app  
4. Verify authenticated downloads of **legacy public URLs** via `/app/download-file`  
5. Drop permissive `storage.objects` public policies  
6. Set `b2b-uploads` `public=false`  
7. Purge CDN cache (Pro+) / cache-bust verify  
8. **Never delete storage objects** for cache invalidation

### 3. Exact production changes requiring owner approval

| # | Change | System | Notes |
|---|---|---|---|
| A | Fresh encrypted PG + Storage backups | Ops vault | Read-only capture; SHA-256 verify |
| B | Confirm/add Production storage secret key | Vercel env | `SUPABASE_SERVICE_ROLE_KEY` or `SUPABASE_SECRET_KEY` (presence only) |
| C | Optional: add `APPROVEFY_ENCRYPTION_KEY` | Vercel env | Backward-compatible; dual-read decrypt (see § Encryption) |
| D | Deploy `hotfix/approvefy-production-security` (or equivalent minimal storage hotfix) to Production | GitHub → Vercel | **Zero DB migrations**; schema stays at **26** |
| E | Drop 4 public `storage.objects` policies on `b2b-uploads` | Supabase | Names observed live (below) |
| F | `updateBucket('b2b-uploads', { public: false })` | Supabase | Dashboard or Storage API |
| G | `purgeBucketCache('b2b-uploads')` if plan supports | Supabase Pro+ | Does **not** delete objects |
| H | Legal/notification decision | Owner + counsel | Potential exposure incident (§ Incident) |

**Out of this containment cutover (separate plans):** Phase 17/18 migrate 26→35, DPA activation, production retention execute, Shopify PCD review submit.

### 4. Expected merchant impact

| Area | Impact if hotfix-then-private (correct order) | Impact if private-first (wrong order) |
|---|---|---|
| Admin View/Download of registration files | Continues via authenticated proxy | **Breaks** (prod tip fetches public URL) |
| Storefront new uploads | Continue via server/service-role; new refs become `storage://` under hotfix | May break if upload relied on anon INSERT policy |
| Raw bookmarked `.../object/public/b2b-uploads/...` URLs | **Stop working anonymously** (intended) | Same |
| Registrations without files / base64-only | Unaffected | Unaffected |
| Billing, forms, approval (non-file) | Unaffected | Unaffected |

**Scale (metadata only, 2026-12-08 probe):**

- Storage objects in `b2b-uploads`: **3** (all `registrations/*`)  
- `Registration` rows: **492**  
- Rows with public storage URL marker: **2**  
- Rows with `storage://`: **0**  
- `RegistrationFile` table: **absent** (expected at 26 migrations)

### 5. Estimated downtime

| Window | Estimate |
|---|---|
| Hotfix deploy only | ~1–5 minutes deploy/propagation; no planned app outage |
| Policy drop + private flip | Seconds; **0** planned merchant downtime if hotfix verified first |
| CDN cache residual for previously fetched public URLs | Up to ~CDN TTL (often ≤ ~3600s) until purge/expiry — **not** fixed by deleting objects |
| Wrong-order private flip without hotfix | File download outage until hotfix deploy or (unsafe) re-public |

### 6. Cache invalidation and exposure assessment

#### Cache invalidation (safe)

1. After `public=false`, call Supabase `purgeBucketCache('b2b-uploads')` on Pro+ (owner-authorized).  
2. Verify with cache-bust: `curl -sI "<legacy-public-url>?v=containment-$(date)"` → must **not** be `200`.  
3. Optionally purge Vercel Data Cache for `/api/config` if hotfix patches cache headers.  
4. **Never** delete or rewrite customer objects to “clear cache.”

#### Exposure assessment (potential ≠ confirmed access)

| Finding | Detail |
|---|---|
| Bucket `public` | **`true`** since created **2026-03-04** |
| Object count | **3**; oldest **2026-03-04**, newest **2026-11-13** |
| RLS / policies (live) | **Public SELECT, INSERT, UPDATE, DELETE** on `storage.objects` for `b2b-uploads` (policy names: `Public Access`, `Allow Uploads`, `Allow Updates`, `Allow Deletes`) |
| Data categories at risk | Registration document uploads (IDs/business docs as merchants configured) — **contents not inspected** |
| Anonymous public endpoint | HEAD to nonexistent public object returned **400** (public routing reachable) |
| Storage access logs | **UNAVAILABLE in DB** for object access; only `auth.audit_log_entries` found — **cannot confirm or deny unauthorized downloads from DB alone** |
| Classification | **Potential customer-data exposure** due to public read (+ write/delete). **Confirmed unauthorized access: NOT ESTABLISHED** without provider/CDN access logs |
| Notification | **Flag for owner + legal review** (merchant notice / Shopify / regulators) — engineering does not decide duty to notify |

**Preserve evidence:** keep AFYENC1 backups (`pg-backup-2026-12-03…` 3/3 SHA OK; `storage-all-buckets-2026-12-04…` 5/5 SHA OK); export Supabase Storage/API logs from Dashboard if available **before** policy changes; do not wipe audit trails.

### 7. Verification and rollback procedures

#### Pre-flip verification (after hotfix deploy, before private)

- [ ] Authenticated Admin download of a **legacy** `.../object/public/b2b-uploads/...` registration file → **200** via `/app/download-file`  
- [ ] Unauthenticated `/app/download-file` → **401/302**  
- [ ] `SUPABASE_SECRET_KEY` / service role present in Vercel Production  
- [ ] Non-prod Supabase dry-run of private cutover (per Phase 08B checklist) **PASS**

#### Post-flip verification

- [ ] `SELECT public FROM storage.buckets WHERE id='b2b-uploads'` → `false`  
- [ ] Anonymous GET/HEAD of known public URL (+ cache-bust) → not **200**  
- [ ] Authenticated legacy + new file downloads still **200**  
- [ ] Object count unchanged (**3** unless new uploads) — **no deletions**

#### Rollback (security-preserving)

See `docs/approvefy-production-hotfix-rollback-plan.md`:

- **Never** restore public INSERT/UPDATE/DELETE/list policies as “fix.”  
- If downloads fail after private: **fix forward** on hotfix download path / signed URL; ensure service-role key.  
- Temporary re-`public=true` only as last-resort **≤24h** with incident ticket (owner+legal) — still keep write policies off if possible.

### 8. Remaining production release blockers (beyond immediate containment)

| Blocker | Notes |
|---|---|
| Public bucket + permissive policies | Contained only after owner-approved Steps E–G |
| Live tip still `871f329` | Hotfix not deployed |
| Dedicated `APPROVEFY_ENCRYPTION_KEY` | NOT VERIFIED on Vercel Production |
| Phase 17/18 / migrations 26→35 | Separate release; privacy tables absent |
| DPA activation | Keep unfinished; no silent accept |
| Production retention execute | Keep **disabled** / dry-run only |
| Legal publish / counsel OPEN items | Separate |
| Email/Phone Level 2 | Shopify permission gate |
| Vendor MFA / audit-log attestations | Owner |

---

## Priority 1 — Path & capability assessment

### Public URL generation (production tip `871f329`)

- Uploads call `getPublicUrl` and store HTTPS `.../storage/v1/object/public/b2b-uploads/...` in registration `customData`.  
- No `storage://` private scheme on live tip.

### Download paths

| Path | Prod tip `871f329` | Hotfix / V2 branch |
|---|---|---|
| `/app/download-file` | Auth admin → **`fetch(publicUrl)`** | Auth + tenant ownership → **`downloadFileFromStorage`** (service role; works after private) |
| `/app/customer-file/...` | Serves base64 and/or storage refs | V2/hotfix: storage via `downloadFileFromStorage` |
| Direct browser to public Supabase URL | Works while `public=true` | Stops after private (intended) |

### Staging / V2 private support

- Isolated staging uses local private adapter and/or `storage://` + authenticated proxy.  
- `createSignedStorageUrl` available for short-lived signed URLs.  
- Tenant paths `tenants/<shopHash>/...` used when shop provided.  
- **Note:** V2 defaults private mode only when `APPROVEFY_STORAGE_PRIVATE_MODE=1` or bucket name ends with `-private`; hotfix worktree defaults to private `storage://` unless `APPROVEFY_STORAGE_PRIVATE_MODE=0`.

### Exact steps to privatize (owner-executed later)

1. Deploy hotfix; verify legacy download.  
2. SQL inspect then drop:

```sql
-- Inspect
SELECT policyname, cmd, roles::text
FROM pg_policies
WHERE schemaname = 'storage' AND tablename = 'objects'
  AND (qual::text ILIKE '%b2b-uploads%' OR with_check::text ILIKE '%b2b-uploads%'
       OR policyname ILIKE '%b2b-uploads%' OR policyname ILIKE '%Public%' OR policyname ILIKE '%Allow %');

-- Drop observed permissive policies (names from 2026-12-08 probe)
DROP POLICY IF EXISTS "Public Access" ON storage.objects;
DROP POLICY IF EXISTS "Allow Uploads" ON storage.objects;
DROP POLICY IF EXISTS "Allow Updates" ON storage.objects;
DROP POLICY IF EXISTS "Allow Deletes" ON storage.objects;
```

3. Dashboard: Storage → `b2b-uploads` → Public **OFF**, or `updateBucket('b2b-uploads', { public: false })`.  
4. `purgeBucketCache('b2b-uploads')` if available.  
5. Verify; **do not delete objects**.

---

## Priority 2 — Security incident assessment

- **Treat as potential PCD/document exposure** while public + `Public Access` SELECT remains.  
- **Worse:** public INSERT/UPDATE/DELETE enables anonymous write/delete — integrity risk beyond confidentiality.  
- **Exposure window (bucket):** since **2026-03-04**; objects present through **2026-11-13** (metadata).  
- **Affected categories:** merchant-collected registration files in `b2b-uploads` (exact document types not opened).  
- **Confirmed unauthorized access:** **NOT ESTABLISHED** — storage request logs unavailable in-project; owner should pull Supabase/org logs if retained.  
- **Notifications:** escalate to owner/counsel for merchant, Shopify, and regulatory duties — engineering flags obligation review only.

---

## Priority 3 — Encryption key readiness

| Topic | Finding |
|---|---|
| Current local/prod-linked ciphertext | SMTP secrets use `enc:` / `enc:v2` via `crypto.server.ts`; dedicated `APPROVEFY_ENCRYPTION_KEY` **unset** locally; decrypt falls back to `SHOPIFY_API_SECRET` (≥16) |
| Introducing `APPROVEFY_ENCRYPTION_KEY` | **New writes** use dedicated key (`enc:v2`); **decrypt** tries dedicated then `SHOPIFY_API_SECRET` (rotation-compatible) |
| Staging DSAR tests | Use **test-only** env keys — not production |
| Production action | Owner may add dedicated key in Vercel **without** rotating/removing `SHOPIFY_API_SECRET`; **do not** generate/print keys in chat |
| Hotfix alignment | Phase 08B checklist already sequences key add before/with deploy |

**Do not** rotate or replace production keys in this session.

---

## Priority 4 — Separate production release preparation (26 → 35)

Keep **after** storage containment (or explicitly sequenced by owner):

1. Fresh encrypted DB + storage backups + SHA-256  
2. Isolated restore rehearsal  
3. Additive migrate 26→35 (Phase 03C…18) on production with `safe-db-migrate` flags  
4. Confirm RLS on new privacy tables; tenant isolation  
5. Deploy V2/Phase 17–18 build **separately** from minimal storage hotfix if preferred  
6. Post-deploy: webhook smoke, DSAR encrypt path, access logs; **DPA unfinished activation off**; **retention execute off**  
7. Rollback: prefer forward-fix additive schema; app rollback leaves new tables unused  

Details: `docs/approvefy-v2-production-release-plan.md` + Phase 08B checklist/rollback.

---

## Related artifacts

- `docs/approvefy-production-hotfix-deployment-checklist.md`  
- `docs/approvefy-production-hotfix-rollback-plan.md`  
- `docs/approvefy-v2-technical-compliance-evidence.md`  
- Hotfix worktree: `D:\Code Project\shopify apps\Approvefy\Approvefy\_approvefy-hotfix-worktree` (`hotfix/approvefy-production-security`, changes present, **not** production-deployed)

---

## Owner approval gate

**STOP.** No production storage, policy, env, migrate, or deploy actions until the owner explicitly authorizes each step above (recommended minimum: A→D→verify→E→F→G).
