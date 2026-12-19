# Approvefy V2 — Phase 13B: Durable Distributed Rate Limiter Implementation

> **Date:** 2026-12-06  
> **Branch:** `feature/approvefy-v2`  
> **Status:** **LOCAL COMPLETE** (staging + shadow only)  
> **No commit / push / deploy / production migrate / production secrets / Cron / CAPTCHA / Redis**

---

## 1. Baseline verification

| Check | Before | After |
|---|---|---|
| Suite | **566/566** | **578/578** (+12 Phase 13B) |
| Lint | 0/0 | **0/0** |
| Typecheck | PASS | **PASS** |
| Build | PASS | **PASS** |
| Migrations | 29/29 | **30/30** staging |
| Storefront JS | 171473 / 49239 gzip | **unchanged** |
| Storefront CSS | 44157 / 8199 gzip | **unchanged** |
| Extra SF requests | 0 | **0** |

Uncommitted work preserved. Preview for `test-kqnmlfaz` stopped briefly for Prisma generate unlock, then restarted with durable RL env enabled for isolated staging.

---

## 2. Official documentation reviewed

PostgreSQL `INSERT ON CONFLICT`, row locking, Prisma raw SQL / short transactions, Supabase PgBouncer `connection_limit=1` per instance (not a global DB cap), Vercel serverless pooling, Shopify app proxy auth, OWASP bot/DoS guidance. Compatible with Prisma **6.19.x**, local PG **17.9**, Admin API **2026-10**.

---

## 3. Exact schema and migration SQL

**Prisma model:** `RateLimitBucket` in `prisma/schema.prisma`  
**Migration:** `prisma/migrations/20261206210000_phase13b_rate_limit_bucket/migration.sql`

Fields: `id`, `shop`, `scope`, `keyHash` (varchar 64), `windowStart`, `count`, `expiresAt`, `createdAt`, `updatedAt`  
Unique: `(shop, scope, keyHash, windowStart)`  
Indexes: `expiresAt`, `(shop, expiresAt)`  
RLS enabled; `REVOKE ALL` from PUBLIC/anon/authenticated.

---

## 4. Local backup and checksums

**Dir:** `D:\Code Project\shopify apps\Approvefy\Approvefy\_approvefy-v2-backups\rate-limit-pre-20261206-191230`

| File | SHA-256 |
|---|---|
| `approvefy_v2_staging.dump` | `BB55AEBE9A236279F2EBD3019E49FE87412FD3AA849C8817993C7A647686934C` |
| `approvefy_v2_shadow.dump` | `3E9C44DCEF33D1A023E9FFBCC40D5EC450CCC06D59A54E9724F6B40D005D3D73` |

Safety gate: branch `feature/approvefy-v2`, host `127.0.0.1:55433`, DBs `approvefy_v2_staging` / `approvefy_v2_shadow` only.

---

## 5. Applied migration count

| Database | Result |
|---|---|
| `approvefy_v2_staging` | `migrate deploy` → **30/30** |
| `approvefy_v2_shadow` | Additive SQL applied directly → table verified |

Production migrate **not** run.

---

## 6. Atomic counter implementation

`app/lib/rate-limit-durable.server.ts`:

- Fixed-window upsert using **DB `NOW()`** floor to window seconds.
- Sorted scope/keyHash lock order inside a short transaction + `statement_timeout`.
- `INSERT … ON CONFLICT DO UPDATE SET count = LEAST(saturation, count+1) RETURNING`.
- Rejected attempts still increment (anti-retry-storm).
- **Fixed-window boundary burst** (~2× at edges) documented and accepted.

Shop check runs **before** body parse / email buckets. Email check only after shop allows and email parses.

---

## 7. HMAC privacy architecture

- Algorithm: **HMAC-SHA256**, version prefix `v1:`.
- Prefer dedicated `APPROVEFY_RATE_LIMIT_PEPPER` (≥32 chars).
- Production-like: dedicated pepper **required** (no silent encryption-key reuse).
- Local/non-prod: may derive via domain-separated HMAC from `APPROVEFY_ENCRYPTION_KEY` when pepper unset (explicit `local_derived`).
- Material: `v1|shop|scope|normalized_value` — no raw email/IP stored.
- Rotation: bump version prefix; old windows expire via `expiresAt`.

---

## 8. Actual streamed body size enforcement

- Early Content-Length advisory **and** `readRequestBodyWithLimit` / `parseRegistrationFormData`.
- Missing/malformed CL still stream-limited; oversize stops reading → **413**.
- `REGISTRATION_MAX_BODY_BYTES` = **27 MB** (25 MB file + 2 MB overhead) — preserves Premium upload contract.
- **Platform note:** Vercel serverless body limits (~4.5 MB on many plans) may still constrain large uploads at the edge; app does not silently shrink Premium file capability.

---

## 9. Trusted network identity policy

Forgeable `X-Forwarded-For` / `X-Real-Ip` are **not** used as durable rate-limit dimensions.  
`registrationRateKeys().networkKey` always `null`. Enforcement uses **shop** + **HMAC email** (register) and **shop** + **HMAC phone** (check-phone).

---

## 10. Rate-limit scope configuration

| Scope | Limit | Window |
|---|---|---|
| `register_shop` | 60 | 60s |
| `register_email` | 5 | 15m |
| `config_shop` | 120 | 60s |
| `check_phone_shop` | 60 | 60s |
| `check_phone_hash` | 10 | 60s |

Flag: `APPROVEFY_DURABLE_RATE_LIMIT=1` (isolated staging preview sets this). Default off elsewhere.

---

## 11. Storage abuse protections

Verified tenant before writes; shop-first before email; allowlisted scopes; bounded key length; saturating counters; indexed expiry; opportunistic ~2% cleanup + Flow drain piggyback + GDPR delete. Shop burst caps high-cardinality email inserts.

---

## 12. Failure handling

| Endpoint | Limited | Unavailable |
|---|---|---|
| `api.register` | **429** | **503** — no customer/registration/email/metafield/Flow side effects |
| `api.check-phone` | **429** | **503** |
| `api.config` | **429** | Bounded **emergency local** (30/min/shop) — never claimed as distributed |

---

## 13. Cleanup and retention

`runRateLimitBucketCleanup` — indexed `expiresAt < NOW()`, batch ≤500.  
Does **not** depend exclusively on Flow Cron (opportunistic register/config + drain when run + GDPR). Active windows never deleted.

---

## 14. Database concurrency evidence

Isolated staging PG test: 12 concurrent upserts, limit 5 → exactly 5 allowed counts / 7 over-limit; tenant isolation shop A vs B; cleanup after force-expire; no raw email in `keyHash`.

---

## 15. Connection pool and performance

Preserved single Prisma singleton + PgBouncer `connection_limit=1` per instance. Rate checks use short transactions only (no Shopify calls inside). Local concurrent test batch completed in ~423 ms wall for 12 parallel upserts (not a production latency guarantee). Storefront Δ0.

---

## 16. Merchant UI

`SpamProtectionSection` shows mandatory security, distributed RL status from loader, honeypot, duplicate prevention, CAPTCHA not configured. No disable switches; no thresholds/HMAC keys.

---

## 17. Changed files (primary)

- `prisma/schema.prisma`, `prisma/migrations/20261206210000_phase13b_rate_limit_bucket/`
- `app/lib/rate-limit-durable.server.ts` (new)
- `app/lib/registration-abuse.ts`, `app/routes/api.register.tsx`, `api.config.tsx`, `api.check-phone.tsx`
- `app/lib/gdpr-compliance.server.ts`, `api.internal.flow-outbox-drain.tsx`
- `app/components/SpamProtectionSection.tsx`, `app/routes/app.settings.tsx`
- `scripts/staging/run-shopify-dev-isolated.cjs`, `.env.example`
- Tests: `phase13b-*.test.mjs`, updates to phase03b/03c/13a
- Docs: this report + gap/checkpoint

---

## 18. Storefront asset differences

**JS/CSS raw and gzip: Δ0.** Extra network requests: **0**. New npm deps: **0**.

---

## 19. Added regression tests

12 Phase 13B tests (schema, streamed body, multipart, wiring, HMAC, pepper policy, network policy, GDPR, assets, no Redis/CAPTCHA, PG concurrency/cleanup/tenant/email privacy).

---

## 20. Full build and test results

| Check | Result |
|---|---|
| Typecheck | PASS |
| Lint | 0/0 |
| Build | PASS |
| `npm test` | **578/578** |
| Phase 13B file | **12/12** |

---

## 21. Local rollback rehearsal

- Feature flag off → process-local fallback (weaker; documented).
- Code rollback keeps additive table (preferred).
- Do not drop `RateLimitBucket` merely to roll back app code.
- Production rollback N/A (not migrated).

---

## 22. Manual verification checklist

1. ☐ Settings → Spam protection shows “Distributed (database-backed)” on isolated preview  
2. ☐ Legitimate registration with empty honeypot succeeds  
3. ☐ Rapid register → 429 + Retry-After  
4. ☐ Oversized body → 413; no Registration/Flow row  
5. ☐ Flow run-history still owner-gated (#15)

---

## 23. Remaining limitations

- Fixed-window boundary burst  
- Durable RL off unless flag + pepper  
- Vercel platform body size may be &lt; 27 MB app limit  
- In-memory fallback when flag off is not multi-instance safe  
- No CAPTCHA; not complete bot prevention  
- Production migrate/secrets not done  

---

## 24. Production configuration prerequisites

1. Approve production migrate of `20261206210000_phase13b_rate_limit_bucket`  
2. Set `APPROVEFY_RATE_LIMIT_PEPPER` (≥32) in Vercel  
3. Set `APPROVEFY_DURABLE_RATE_LIMIT=1` after migrate verified  
4. Confirm no production Cron required for cleanup day-1 (opportunistic + eventual drain)  
5. Monitor PgBouncer/connection saturation under abuse  

---

## 25. Feature-gap matrix

| Feature | Status |
|---|---|
| **#25 Spam / rate limiting** | **PARTIAL → LOCAL COMPLETE (hardened + durable)** — still note production flag/migrate prerequisites; not “complete bot prevention” |
| **#15 Shopify Flow** | **PARTIAL** (unchanged — no run-history evidence) |

Gap audit: **21 COMPLETE / 9 PARTIAL / 0 MISSING / 0 BROKEN** — **#25 COMPLETE (LOCAL)**; **#15 Flow PARTIAL**. Production activation of durable RL remains an explicit release prerequisite.
