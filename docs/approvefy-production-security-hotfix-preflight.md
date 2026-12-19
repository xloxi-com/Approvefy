# Approvefy — Final Security Hotfix Pre-Flight

> **Date:** 2026-12-08  
> **Branch / worktree:** `hotfix/approvefy-production-security` @ `D:\Code Project\shopify apps\Approvefy\Approvefy\_approvefy-hotfix-worktree`  
> **Production baseline:** `871f329` (Vercel tip)  
> **Hotfix commit (local only, not pushed):** `b2c44e42c474c78602952e87025141bfbd50338d`  
> **Scope:** Storage containment + related production security fixes only — **no** Approvefy V2 / Phase 17–18 / migrate 26→35  
> **Status:** Local commit + fresh backups complete — **STOPPED at owner authorization gate** (no push / prod deploy / policy / key / migrate)

Related: `docs/approvefy-production-security-containment-plan.md`, `docs/approvefy-production-hotfix-deployment-checklist.md`, `docs/approvefy-production-hotfix-rollback-plan.md`.

---

## Verdict

### **NOT READY** for hotfix push/deploy (Vercel access gate)

### Current production storage (owner-authorized emergency containment — DONE)
- `b2b-uploads` **private**; all four public policies removed; **3** objects intact; anon denied; service-role OK.

### Blockers before authorized hotfix deploy (2026-12-08)

1. Vercel identity **OK**: `filmsaji-5568` / team `filmsaji-5568s-projects` / project `approvefy`.  
2. **HARD STOP:** Production env lists `SUPABASE_ANON_KEY` but **no** `SUPABASE_SECRET_KEY` and **no** `SUPABASE_SERVICE_ROLE_KEY`. Hotfix requires service-role/secret for private-bucket download/upload — deploy without it would leave Admin files broken.  
3. Owner must add Production `SUPABASE_SECRET_KEY` (or `SUPABASE_SERVICE_ROLE_KEY`) for project `yxdupqvjaubmqrolppkx`, then re-authorize push/deploy of `1694c8e…`.  
4. Supabase plan / CDN purge still **unconfirmed**.  
5. Push/deploy of `1694c8e…` **not executed** (mandatory credential check failed).

---

## Gate table (2026-12-08 final prep)

| Gate | Status |
|---|---|
| Hotfix commit SHA | **`b2c44e42c474c78602952e87025141bfbd50338d`** (local; **not pushed**) |
| Diff vs `871f329` | **25 files**; no Phase 17/18 migrations; no V2 schema; no secrets/backups in commit |
| Hotfix security tests | **10/10 PASS** |
| Typecheck | **PASS** |
| Hotfix-touched ESLint | **0 errors** |
| Full-repo ESLint (`--quiet`) | **16 baseline errors** on **untouched** files only (a11y / unused vars / presets) — **do not block hotfix** |
| Production build | **PASS** |
| Fresh PG AFYENC1 backup | **PASS** `prod-db/pg-backup-2026-12-07T23-23-27Z` — SHA **3/3 OK**; host `db.yxdupqvjaubmqrolppkx.supabase.co` |
| Fresh Storage AFYENC1 backup | **PASS** `prod-storage/storage-b2b-uploads-2026-12-07T23-23-37Z` — SHA **5/5 OK**; **3/3** objects; **78172** bytes; reconciled |
| Isolated restore | **PASS** — local disposable DB: **26** migrations, **8** tables, **492** registrations; storage decrypt **3/3** / **78172** bytes |
| Vercel Approvefy account/project | **BLOCKED** — wrong CLI identity |
| Supabase plan / CDN purge | **NOT VERIFIED** |
| Production storage secret in Vercel | **NOT VERIFIED** |

---

## 1. Diff necessity / release-risk flags (vs emergency storage hotfix)

| Area | Necessary for storage containment? | Flag |
|---|---|---|
| `supabase.server.ts` + `download-file` / `customer-file` | **YES — core** | Required before private bucket |
| `vercel.json` private no-store | **YES — core** | Stops CDN caching of config/downloads |
| `security.server.ts` path/SSRF helpers | **YES — supporting** | Used by download/proxy paths |
| `crypto.server.ts` + SMTP wiring | **Supporting / dual-read** | Safe with `SHOPIFY_API_SECRET` fallback; dedicated key optional at first deploy |
| App Proxy identity (`api.config` / `register` / `check-phone`) | **Related hardening** | Expands blast radius beyond storage; keep only if owner accepts |
| `approval.server.ts` shop-scoping | **Related hardening** | Not required to flip bucket private; lowers cross-tenant risk |
| GDPR compliance webhook hardening | **Not required for storage emergency** | Highest unnecessary cutover risk if webhooks misbehave |
| `shopify.app.toml` `[network_access]` | **Unnecessary** | From `3b06b80` lineage; fonts/OSM allowlist only — not storage |

**Recommendation:** Ship core storage + cache + download path. Treat GDPR / App Proxy / approval extras as **accepted security bundle** already in commit `b2c44e4` — do **not** cherry-pick mid-incident unless owner demands a thinner patch (would require a new commit).

---

## 2. Fresh backup record (outside repo)

| Artifact | Path | Verify |
|---|---|---|
| PG | `...\ _approvefy-v2-backups\prod-db\pg-backup-2026-12-07T23-23-27Z` | SHA-256 **3/3**; restore **26** migs |
| Storage | `...\ _approvefy-v2-backups\prod-storage\storage-b2b-uploads-2026-12-07T23-23-37Z` | SHA-256 **5/5**; DecryptOK **3/3** |
| Quarantined invalid | `pg-backup-2026-12-07T23-22-21Z__STAGING_NOT_PROD_INVALID` | Staging tunnel dump — **do not use** |

Live bucket still **`public=true`**; recursive backup object count **3** (unchanged vs Dec 4).

---

## 3. Exact production cutover sequence (after owner clears blockers)

1. Owner switches Vercel CLI / dashboard to **Approvefy** Production project; confirms `SUPABASE_SECRET_KEY` or `SUPABASE_SERVICE_ROLE_KEY` present (do not paste values).  
2. Owner confirms Supabase plan; if **Pro+**, plan to call `purgeBucketCache('b2b-uploads')` after private flip; if **Free**, rely on CDN TTL only.  
3. Optional: set Production `APPROVEFY_ENCRYPTION_KEY` (≥16) before deploy (dual-read remains compatible without it).  
4. Push/deploy **only** `hotfix/approvefy-production-security` @ `b2c44e4…` (explicit owner authorize — **not done this session**).  
5. Verify Admin download of **legacy** public URL file; new upload returns `storage://…`.  
6. Drop 4 public `storage.objects` policies; set bucket `public=false`.  
7. Verify anonymous access denied; authenticated download OK; object count still **3**.  
8. CDN purge if Pro+; else wait TTL. **Never delete objects.**

---

## 4. Emergency private-first (if deploy remains blocked)

| Action | Merchant impact |
|---|---|
| Drop public write/update/delete/list policies + `public=false` **without** hotfix | Stops anonymous upload/overwrite/delete and public reads |
| Prod tip `871f329` still uses `fetch(publicUrl)` | **Admin View/Download of registration files breaks** until hotfix deploys |
| Authorization | **Separate explicit owner authorization required** — not executed here |

---

## Owner authorization checklist (remaining)

- [x] Local hotfix commit (no push)  
- [x] Fresh encrypted PG + Storage backups + checksums + isolated restore  
- [ ] Switch Vercel to Approvefy Production; confirm storage secret  
- [ ] Confirm Supabase plan / purge method  
- [ ] Authorize push + Production deploy of hotfix only  
- [ ] Authorize policy drop + private flip after download verification  

**STOP — no production changes in this session.**
