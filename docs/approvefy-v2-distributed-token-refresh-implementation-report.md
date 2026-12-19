# Approvefy V2 — Phase 13J.7E Distributed Offline Token Refresh Implementation

> **Date:** 2026-12-07  
> **Branch:** `feature/approvefy-v2`  
> **Store:** `test-kqnmlfaz.myshopify.com` (dev preview only)  
> **Status:** **LOCAL IMPLEMENTATION COMPLETE** on isolated staging/shadow · production migrate/flag **NOT** activated  
> **Design:** `docs/approvefy-v2-distributed-token-refresh-proposal.md` (owner-approved)

---

## 1. Verified baseline

| Signal | Before | After |
|---|---|---|
| Application tests | 805/805 | **817/817** (+12 Phase 13J.7E) |
| Rust Function tests | 7/7 | **7/7** |
| Migrations | 32/32 | **33/33** (staging) |
| Main JS / upload JS / CSS | 179934 / 5377 / 44157 | **Δ0** |
| Liquid | 99509 | **Δ0** |
| Matrix | 26/4 | **26/4** (auth reliability hardening; not a gap-row change) |
| Preview PID 20832 | node alive | **Reused** (not restarted) |
| SDK | RR 2.1.0 · API 14.0.1 · Prisma storage 10.0.1 | Unchanged |

---

## 2. Environment isolation evidence

| Check | Result |
|---|---|
| Branch | `feature/approvefy-v2` |
| Staging identity | `approvefy_v2_staging@55433\|v=17.9` |
| Shadow identity | `approvefy_v2_shadow@55433` |
| Host/port | `127.0.0.1:55433` only |
| Safety guard (`db-migrate`) | PASS |
| Production markers | Absent from staging URLs |
| Local storage | `_approvefy-v2-staging/storage` present |
| Dev app | `shopify.app.staging-dev.toml` / client `d915bdc3…` |

Fail-closed script: `scripts/staging/phase13j7e-env-gate-and-backup.cjs`.

---

## 3. Backup and restoration rehearsal

**Directory:** `D:\Code Project\shopify apps\Approvefy\Approvefy\_approvefy-v2-staging\backups\phase13j7e-20261207-021900`

| Artifact | SHA-256 |
|---|---|
| `approvefy_v2_staging.dump` | `7B1D2E307BA42C49CD5B809B493B8DFC033B195959CEEDCEE7BA66991F8CDDF8` |
| `approvefy_v2_shadow.dump` | `2B852CD059F9B39914190025754585D36E982BB5CC4E6D1AECE85D89A4543D84` |

- `pg_restore --list` readability: PASS  
- Disposable restore rehearsal DB: migrations **32**, Session count matched, then dropped  
- Dump contents (credentials) **not printed**

---

## 4. Exact migration and schema

**Migration:** `prisma/migrations/20261207023000_phase13j7e_offline_token_refresh_lease/migration.sql`  
**Model:** `OfflineTokenRefreshLease` in `prisma/schema.prisma`

Fields: `shop`, `sessionId`, `leaseOwner`, `leaseExpiresAt`, `claimGeneration`, `refreshStarted`, `lastStatus`, `lastErrorCode`, timestamps.  
**No** access/refresh tokens. Unique `(shop, sessionId)`. RLS deny-by-default + `REVOKE ALL`.

| Database | Result |
|---|---|
| `approvefy_v2_staging` | `migrate deploy` → **33/33** |
| `approvefy_v2_shadow` | Additive SQL applied; table present |
| Production | **Not migrated** |

---

## 5–6. SDK integration architecture & interception boundaries

### Packages verified

- `@shopify/shopify-app-react-router@2.1.0`
- `@shopify/shopify-api@14.0.1`
- `@shopify/shopify-app-session-storage-prisma@10.0.1`

### Wiring

`app/shopify.server.ts` uses `new FencedPrismaSessionStorage(prisma)` for **all** SDK session I/O.

### Refresh path (guaranteed coordination)

Near-expired **offline** `loadSession` → DB lease claim → `refreshStarted=true` → official `api.auth.refreshToken` → refreshToken CAS persist → lease complete.  
SDK `ensureOfflineTokenIsNotExpired` then sees a fresh AT and does **not** refresh again.

Covers: `unauthenticated.admin`, webhooks/app-proxy/Flow offline loads, FlowOutbox, approvals, metafield sync, checkout guard sync, storefront tag lookup, diagnostic offline proxy (via same storage).

### Token-exchange path (Phase 13J.7E.1)

Embedded `authenticate.admin` token exchange HTTP still runs **inside** the SDK **before** `storeSession` (no official pre-HTTP hook).

**Mitigation shipped in 13J.7E.1:** `prewarmOfflineSessionBeforeAdminAuth` runs before `shopify.authenticate.admin`, forcing leased `loadSession` refresh when an offline Session exists. Wait budget = TTL − 1s. Uninstall/redact use **revoked** lease tombstones (generation bump).

**Remaining limitation:** first-install / missing-Session dual exchanges cannot be pre-leased. Classification: **LOCAL PARTIAL**. See `docs/approvefy-v2-token-exchange-race-finalization-report.md`.

### Custom OAuth

**None.** Refresh uses `@shopify/shopify-api` `auth.refreshToken`.

---

## 7–8. Lease acquisition, fencing, Session CAS

- Atomic `UPDATE … RETURNING` claim; TTL **15s**; monotonic `claimGeneration`  
- Expired + `refreshStarted=true` → **not** reclaimable → `ambiguous` / reauth  
- Re-read Session after claim before dispatch (peer-fresh release)  
- CAS: `UPDATE "Session" … WHERE refreshToken = $preimage` (null-safe)  
- Expiry timestamp is **not** used alone as authority  
- No DB transaction held across Shopify HTTP  

---

## 9. Crash / ambiguous recovery

| Case | Behaviour |
|---|---|
| Crash before dispatch | Lease reclaimable (`refreshStarted=false`) |
| Crash after dispatch | `ambiguous` / `needs_reauth` — no blind RT reuse |
| Shopify OK, persist fails | In-memory CAS retry once under same fence; else reauth |
| Timeout | Waiters ≤ ~14s (TTL−1s); no uncontrolled refresh loops |

**Not claimed:** exactly-once external refresh, or recovery of a rotated RT never persisted.

---

## 10. GDPR / uninstall

- `shop/redact` / uninstall **tombstone** leases (`lastStatus=revoked`, generation++) **before** Session delete (Phase 13J.7E.1)  
- Hard `DELETE` reserved for test cleanup / idle opportunistic cleanup  
- Opportunistic idle lease cleanup (~2% chance, 30d) — **no Cron**

---

## 11. Multi-process concurrency results (measured)

Harness: `scripts/staging/phase13j7e-multiprocess-concurrency.cjs` (4 independent Node processes, mocked single-use RT).

| Metric | Result |
|---|---|
| External refresh calls | **1** |
| Rejected refresh attempts | **0** |
| Winners | **1** |
| Waiters adopted | ≥1 |
| Max waiter duration | **46 ms** (budget 2000 ms) |
| Contention wall | **267 ms** |
| Independent shops | PASS |
| Live Shopify refresh | **Not used** |

Unit suite: `tests/security/phase13j7e-offline-refresh-coordinator.test.mjs` — **12/12 PASS**.

---

## 12. Database query / latency measurements (actual)

| Path | Measured |
|---|---|
| Valid AT (`expires` > 5m) | **0** lease table touches; **0** refresh calls (unit test) |
| Expired winner | claim + mark + CAS + complete (short statements) |
| Contending waiter | Session polls ≤14s; **~299 ms** observed (13J.7E.1 harness) |
| TX across HTTP | **None** |

---

## 13. Feature flag and rollback

**Flag:** `APPROVEFY_OFFLINE_REFRESH_COORDINATOR` (default **off**)  
Documented in `.env.example`.

| Mode | Behaviour |
|---|---|
| Off | Stock PrismaSessionStorage path via wrapper delegate; lease table unused |
| On + schema present | Coordinated refresh |
| On + schema missing | **Fail closed** (no uncoordinated refresh) |

Staging enable example (local only):

```text
APPROVEFY_OFFLINE_REFRESH_COORDINATOR=1
DATABASE_URL=postgresql://postgres@127.0.0.1:55433/approvefy_v2_staging
```

Production activation: **not done**. Mixed enabled/disabled fleet during a future rollout must keep the flag on until all instances are upgraded (documentation only).

---

## 14. Changed files (implementation)

- `prisma/schema.prisma`
- `prisma/migrations/20261207023000_phase13j7e_offline_token_refresh_lease/migration.sql`
- `app/lib/offline-token-refresh-flag.server.ts`
- `app/lib/offline-token-refresh-lease.server.ts`
- `app/lib/offline-token-official-refresh.server.ts`
- `app/lib/fenced-prisma-session-storage.server.ts`
- `app/shopify.server.ts`
- `app/lib/gdpr-compliance.server.ts`
- `app/routes/webhooks.app.uninstalled.tsx`
- `.env.example`
- `tests/security/phase13j7e-offline-refresh-coordinator.test.mjs`
- `tests/security/phase03c-additive-db-and-persistence.test.mjs` (33 migrations)
- `scripts/staging/phase13j7e-*.cjs`

---

## 15. Full regression

| Check | Result |
|---|---|
| `npm test` | **817/817 PASS** |
| Rust `cargo test` | **7/7 PASS** |
| `tsc --noEmit` | **PASS** |
| ESLint (touched files) | **PASS** |
| `check:i18n` | **PASS** |
| `check:storefront` | **PASS** |
| New dependencies | **0** |
| Storefront network / origins | **Δ0** |

Prisma Client regenerate hit Windows **EPERM** while preview held `query_engine-windows.dll.node`. Coordinator uses **raw SQL** for the lease table so runtime does not require the new Prisma delegate. Regenerate when preview unlocks.

---

## 16. Preview health

Process **20832** (`node`) still present; no second `shopify app dev` started.

---

## 17. Remaining architectural limitations

1. **LOCAL PARTIAL (13J.7E.1):** first-install / no-Session token-exchange HTTP still cannot be pre-leased; Session-exists path is prewarmed.  
2. Ambiguous external rotation without persisted RT → **merchant reauthorization**.  
3. Not exactly-once Shopify refresh under all crash windows.  
4. Production migrate/flag/Cron still blocked.

---

## 18. Production prerequisites (documentation only)

1. Owner-approved production backup  
2. `migrate deploy` of `20261207023000_…` on production  
3. Prisma generate on deploy image  
4. Enable `APPROVEFY_OFFLINE_REFRESH_COORDINATOR=1` only after all instances have the build  
5. Monitor `needs_reauth` / `ambiguous` lease statuses  
6. Rollback = set flag `0` (no destructive down migration required)

---

## 19. Feature-gap matrix

**Unchanged:** **26 COMPLETE / 4 PARTIAL** (#5/#15/#18/#30). This phase is auth reliability infrastructure, not a matrix feature completion.
