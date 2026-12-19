# Approvefy — Production Security Hotfix Release Report

> **Date:** 2026-12-08 (owner freeze: credentials unchanged)  
> **Hotfix branch:** `hotfix/approvefy-production-security`  
> **Commit:** `1694c8e40addfbaf94403856bd4072bf7b405b7e` (**unchanged**)  
> **Deployment:** `dpl_3p49VwzuEFnovh5vPgTTqCKuTKYh` · **READY** · `https://approvefy.vercel.app`  
> **Supabase:** `yxdupqvjaubmqrolppkx` · plan **Free** · bucket `b2b-uploads`  
> **Owner decision:** Keep **all** existing Supabase API keys and environment credentials **unchanged**. No revoke, regenerate, rotate, or Vercel env edits from this point. Credential rotation **deferred**.

---

## Credential policy (owner freeze)

| Action | Status |
|---|---|
| Revoke / delete / regenerate / rotate keys | **DEFERRED — not performed** |
| Modify Vercel Production / Preview / Development credentials | **Frozen** — no further changes authorized |
| Keep production hotfix live | **PASS** |
| Keep storage private; public policies disabled | **PASS** |

**Note (historical, pre-freeze):** Preview `SUPABASE_SECRET_KEY` was removed earlier in this incident window. Per owner freeze, **no further Preview credential changes** without new authorization. Remaining Preview DB/Supabase URL sharing is **assessment only** below.

---

## Production functionality verification

| Check | Result |
|---|---|
| Hotfix SHA local + origin | **PASS** — `1694c8e40addfbaf94403856bd4072bf7b405b7e` |
| Deployment Ready | **PASS** — `dpl_3p49VwzuEFnovh5vPgTTqCKuTKYh` |
| App root `/` | **PASS** — HTTP 200 |
| Unauthenticated `/app/download-file` | **PASS** (denied) — HTTP 410 + `Cache-Control: private, no-store, max-age=0` |
| Bucket `public` | **PASS** — `false` |
| Public `storage.objects` policies | **PASS** — **0** |
| Objects preserved | **PASS** — **3** |
| Migrations | **PASS** — **26** |
| Registrations / sessions (counts only) | 492 / 22 (unchanged pattern) |
| Anonymous public object GET | **PASS** — denied (400) |
| Service-role list (authorized ops) | **PASS** — 3 registration objects visible |
| Hotfix automated tests | **PASS** — 6/6 (storage + tenant ownership) |
| Admin View/Download (Shopify UI) | **NOT VERIFIED** — owner manual |
| Storefront synthetic upload | **NOT VERIFIED** — owner manual |
| Approve / deny UI | **NOT VERIFIED** — owner manual |
| Live multi-shop tenant proof | **NOT VERIFIED** — owner; automated cross-tenant ref check **PASS** |

### Owner manual checklist (synthetic data only; no credential changes)

1. **Admin View/Download** — authenticated Approvefy admin → open a registration with a file → View + Download.  
2. **Storefront upload** — submit a synthetic registration with a small test file → confirm Admin can open it.  
3. **Approve / Deny** — approve one synthetic row; deny another.  
4. **Privacy** — old public Supabase URL in a logged-out browser must not return the file body.

---

## Preview database isolation assessment (read-only)

| Finding | Assessment |
|---|---|
| Preview `SUPABASE_SECRET_KEY` | **Absent** (removed pre-freeze) — Preview cannot use privileged Storage API |
| Preview `DATABASE_URL` / `DIRECT_URL` | **Shared with Production** (same Vercel env binding) |
| Preview `SUPABASE_URL` / `SUPABASE_ANON_KEY` / `SUPABASE_UPLOAD_BUCKET` | **Shared with Production** |
| Risk | Preview deployments that obtain a server runtime can still open the **production Postgres** dataset via shared DB URLs, even without Storage secret |
| Recommended (not executed) | Separate non-prod Supabase project + Preview-only `DATABASE_URL` / `DIRECT_URL` / `SUPABASE_*` — **requires owner authorization**; do not copy production secrets into staging |
| This session | **No Preview credential modifications** |

**Verdict:** Preview **privileged Storage** isolated; Preview **database isolation = FAIL** until owner authorizes a non-prod database for Preview.

---

## CDN & incident

| Item | Result |
|---|---|
| Supabase plan | **Free** — no `purgeBucketCache` |
| Cache limitation | Residual CDN TTL possible for historically public URLs; do not delete objects; do not restore public access |
| Incident / legal notification assessment | **OPEN** — owner/counsel |
| Exposed-key rotation | **DEFERRED by owner decision** (keys kept as-is) |

---

## Restrictions honored

- No Approvefy V2 deploy  
- No database migrations  
- No Shopify app release  
- No public storage restoration  
- No customer document deletion  
- No encryption key rotation  
- No GUI automation  

---

## Overall

**PASS (hotfix live; storage private; credentials frozen per owner)**  
Open: owner Shopify UI verification; Preview DB isolation remediation (authorized later); credential rotation deferred; legal notification assessment open.
