# Approvefy V2 — Distributed Offline Token Refresh Design (Phase 13J.7D)

> **Status:** **OWNER-APPROVED · IMPLEMENTED LOCALLY in Phase 13J.7E** (staging/shadow only; production flag/migrate off)  
> **Date:** 2026-12-07  
> **Branch:** `feature/approvefy-v2`  
> **Implementation report:** `docs/approvefy-v2-distributed-token-refresh-implementation-report.md`  
> **Baseline at design:** App tests **805/805** · Rust **7/7** · Migrations **32/32** · Liquid **99509** · Storefront Δ0 · Matrix 26/4  
> **Related:** `docs/approvefy-v2-final-auth-integrity-report.md`, `docs/approvefy-v2-offline-token-lifecycle-report.md`, `docs/approvefy-v2-offline-auth-security-audit-report.md`, FlowOutbox lease pattern (`FlowOutbox`)

---

## Executive verdict

| Question | Answer |
|---|---|
| Multi-instance risk confirmed? | **Yes** — concurrent refresh-token rotation + blind `storeSession` upsert can lock out a shop until re-OAuth |
| Migration mandatory for production-safe coordination? | **Yes** — avoiding a migration cannot provide durable mutual exclusion before Shopify HTTP |
| Recommended architecture | **Dedicated `OfflineTokenRefreshLease` table** + **fenced Session storage wrapper** + **load-path coordination** around official SDK refresh |
| Custom OAuth? | **No** — keep `api.auth.refreshToken` / token exchange |
| New paid dependency? | **No** |
| Implement now? | **Done locally (13J.7E)** — production activation still separately authorized |

---

## 1. Confirmed multi-instance risk

### Installed SDK behaviour (verified in `node_modules`)

| Package | Version | Relevant behaviour |
|---|---|---|
| `@shopify/shopify-app-react-router` | **2.1.0** | `ensureOfflineTokenIsNotExpired` refreshes when AT within **5 minutes** of expiry, then `sessionStorage.storeSession` |
| `@shopify/shopify-api` | **14.x** (via app) | `api.auth.refreshToken({ shop, refreshToken })` — refresh tokens **rotate** |
| `@shopify/shopify-app-session-storage-prisma` | **10.0.x** | `storeSession` = Prisma **`upsert` with no CAS / no fencing** |

Refresh entry points that all use the same storage:

1. **`unauthenticated.admin(shop)`** → `ensureValidOfflineSession` → `ensureOfflineTokenIsNotExpired` → refresh + `storeSession`  
   Used by: FlowOutbox, approvals, storefront offline helpers, `getOfflineAdminForShop`.
2. **`authenticate.admin` / token exchange** → if offline session missing or not active within 5 minutes → **token exchange** for a new offline AT + `storeSession` (not the refresh grant).  
   Used by: embedded Admin UI.
3. **Webhooks / app proxy / Flow authenticate** → same `ensureValidOfflineSession` path as (1).

Approvefy already coalesces (1) **in-process** via `inflightByShop` in `app/lib/offline-admin.server.ts`. That does **not** coordinate across Vercel/serverless instances, and does **not** wrap embedded token-exchange writes.

### Why CAS-on-Session alone is insufficient

A post-refresh `UPDATE "Session" … WHERE refreshToken = $preRefresh` reduces **stale overwrites** but **does not stop** two instances from both calling Shopify with the same refresh token. Under rotation, the second call typically fails (`invalid_subject_token` / 400). Combined with:

- blind Prisma upsert from the SDK storage package, and  
- possible “Shopify succeeded / DB write failed” windows,

the shop can enter a durable **needs reauthorization** state. Correctness requires **mutual exclusion before** the Shopify refresh HTTP call, not only CAS afterward.

### Why PostgreSQL advisory locks are rejected

| Lock type | PgBouncer transaction pool (`pgbouncer=true`, `connection_limit=1`) |
|---|---|
| Session-level advisory lock | Bound to a physical connection; unsafe/meaningless when connections are multiplexed |
| Transaction-level advisory lock | Only held while the TX is open — **cannot** span Shopify HTTP without holding a pooled connection across the network (forbidden) |

Advisory locking is therefore **not** a viable distributed refresh coordinator in this architecture.

### Why reusing FlowOutbox / RateLimitBucket is rejected

Those models encode unrelated semantics (Flow delivery / abuse counters). Using them for auth leases would create GDPR and operational coupling hazards. The **pattern** (short lease, `claimGeneration`, `dispatchStarted` / ambiguous) is reused; the **table** is not.

---

## 2. Recommended architecture

### Option selected: **Dedicated lease table + fenced session storage + load-path wait**

```
                    ┌─────────────────────────────────────┐
                    │  authenticate.admin / unauthenticated │
                    │  (official Shopify SDK — unchanged)   │
                    └───────────────┬─────────────────────┘
                                    │ loadSession(offline_*)
                                    ▼
              ┌─────────────────────────────────────────────┐
              │ FencedPrismaSessionStorage (app wrapper)     │
              │  - if AT valid beyond 5m: pass-through       │
              │  - if near/expired: lease claim or wait      │
              │  - storeSession: CAS / newer-expires fence   │
              └───────────┬─────────────────────┬───────────┘
                          │                     │
                          ▼                     ▼
              OfflineTokenRefreshLease     Session (tokens only)
              (no credentials)             (Shopify fields)
                          │
                          │ winner only
                          ▼
                   api.auth.refreshToken  (official; no custom OAuth)
```

**Design principle:** Intercept at **`sessionStorage.loadSession` / `storeSession`** so **every** SDK path that loads an offline session (background Admin, webhooks, app proxy, FlowOutbox, and the offline half of embedded auth) shares one coordinator. Keep calling official `api.auth.refreshToken` / token exchange. Do **not** hold a DB transaction across Shopify HTTP.

### Why not Session-column leases?

Adding `refreshLease*` columns on `Session` is tempting, but stock `PrismaSessionStorage.sessionToRow` builds a fixed field object for upsert. A dedicated lease table:

- never appears in SDK session row mapping,  
- cannot be nulled by accidental full-row upserts,  
- mirrors the proven FlowOutbox lease design,  
- stores **zero** access/refresh tokens.

---

## 3. Alternatives considered

| Option | Correctness | Migration | PgBouncer | Verdict |
|---|---|---|---|---|
| A. Status quo + in-process coalesce | Single instance only | None | N/A | Keep for preview; **reject** as production end-state |
| B. Session `refreshToken` CAS only | Stops some overwrites; **not** mutual exclusion | Optional adapter only | OK | **Insufficient** alone |
| C. Session lease columns + CAS | Good if carefully preserved across upserts | Yes (ALTER Session) | OK | Acceptable fallback; **not preferred** vs dedicated table |
| D. **Dedicated `OfflineTokenRefreshLease` + fenced storage** | Mutual exclusion + fence + ambiguous flag | Yes (new table) | OK | **Recommended** |
| E. PG advisory locks | Cannot span refresh HTTP safely | None | **Incompatible** | Reject |
| F. Redis / Upstash lock | Viable | None (new service) | N/A | Reject (new paid/ops dependency) |
| G. Custom OAuth refresh client | Full control | Maybe | OK | Reject unless SDK gap proven |

---

## 4. Migration is mandatory

**Production-safe distributed refresh coordination requires a durable lease record.**

- No-migration CAS cannot prevent double Shopify refresh.  
- Advisory locks are incompatible with transaction pooling across HTTP.  
- Therefore owner approval must include an **additive staging migration** (33rd migration when applied).  

**This phase does not create or apply that migration.** Schema below is proposal-only.

---

## 5. Exact proposed schema and SQL (proposal only — not applied)

### Prisma model

```prisma
/// Distributed offline access-token refresh lease (Phase 13J.7D design).
/// Stores NO accessToken / refreshToken / secrets. One row per offline Session id.
model OfflineTokenRefreshLease {
  id              String    @id @default(cuid())
  shop            String
  /// Shopify offline session id, e.g. offline_<shop.myshopify.com>
  sessionId       String
  leaseOwner      String?
  /// DB-clock expiry; claim allowed when NULL or < now()
  leaseExpiresAt  DateTime?
  /// Monotonic fencing token; incremented on each successful claim
  claimGeneration Int       @default(0)
  /// True after claim when Shopify refresh HTTP has been started (crash → ambiguous)
  refreshStarted  Boolean   @default(false)
  /// idle | held | refreshed | failed | ambiguous | needs_reauth
  lastStatus      String    @default("idle")
  lastErrorCode   String?
  createdAt       DateTime  @default(now())
  updatedAt       DateTime  @updatedAt

  @@unique([shop, sessionId], map: "OfflineTokenRefreshLease_shop_sessionId_key")
  @@index([shop, leaseExpiresAt], map: "OfflineTokenRefreshLease_shop_leaseExpiresAt_idx")
  @@index([leaseExpiresAt], map: "OfflineTokenRefreshLease_leaseExpiresAt_idx")
}
```

### Proposed SQL (illustrative; filename TBD when authorized)

```sql
-- Additive only. No changes to "Session" token columns.
CREATE TABLE "OfflineTokenRefreshLease" (
  "id" TEXT NOT NULL,
  "shop" TEXT NOT NULL,
  "sessionId" TEXT NOT NULL,
  "leaseOwner" TEXT,
  "leaseExpiresAt" TIMESTAMP(3),
  "claimGeneration" INTEGER NOT NULL DEFAULT 0,
  "refreshStarted" BOOLEAN NOT NULL DEFAULT 0,
  "lastStatus" TEXT NOT NULL DEFAULT 'idle',
  "lastErrorCode" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "OfflineTokenRefreshLease_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "OfflineTokenRefreshLease_shop_sessionId_key"
  ON "OfflineTokenRefreshLease"("shop", "sessionId");

CREATE INDEX "OfflineTokenRefreshLease_shop_leaseExpiresAt_idx"
  ON "OfflineTokenRefreshLease"("shop", "leaseExpiresAt");

CREATE INDEX "OfflineTokenRefreshLease_leaseExpiresAt_idx"
  ON "OfflineTokenRefreshLease"("leaseExpiresAt");
```

**Lease TTL:** **15 seconds** (short; covers Shopify refresh RTT + store; expired leases recoverable).  
**Owner id:** opaque `hostname:pid:random` (or ULID) — never a credential.  
**Ensure row:** upsert empty lease row on first near-expiry encounter (`shop` + `sessionId`).

### Session model

**No required token-column changes.** Optional later: `tokenGeneration Int @default(0)` for explicit fencing if CAS-on-`refreshToken` proves brittle with token-exchange writers — **not** in the minimal recommended migration.

---

## 6. SDK integration boundaries

### Where coordination must occur

| Boundary | Role |
|---|---|
| `FencedPrismaSessionStorage.loadSession` | If offline + near/expired + RT present → claim lease or bounded wait; only lease owner returns a session that still carries `refreshToken` for SDK refresh; waiters re-load until AT fresh |
| Official `ensureOfflineTokenIsNotExpired` | Unchanged — winner refreshes via SDK; waiters skip refresh because AT already fresh |
| `FencedPrismaSessionStorage.storeSession` | Offline writes use **CAS**: update tokens only if stored `refreshToken` equals preimage **or** incoming `expires` is strictly newer; never blind overwrite newer rows |
| `api.auth.refreshToken` | Called only by SDK (or thin helper used solely under lease) — **no custom token URL** |
| Token exchange (`authenticate.admin`) | May mint a new offline session while a background refresh runs; **fenced storeSession** prevents clobbering a newer row; embedded path can heal via session JWT |
| `getOfflineAdminForShop` | Keep in-process coalesce as L1; distributed lease is L2 |

### SDK-internal writes can bypass app-level refresh helpers

Yes. Any code path using `config.sessionStorage.storeSession` (ensureOffline refresh, token exchange, invalidate token) **must** go through the fenced wrapper registered in `shopify.server.ts`:

```ts
sessionStorage: new FencedPrismaSessionStorage(prisma, { /* api inject / flag */ })
```

Registering fencing only inside `getOfflineAdminForShop` is **incorrect** — embedded admin and webhooks would bypass it.

### Official behaviour preserved

- `future.expiringOfflineAccessTokens: true` unchanged.  
- Refresh grant + rotation remain Shopify’s.  
- No parallel custom OAuth implementation.

---

## 7. Concurrency and fencing guarantees

### Guarantees provided

1. **At most one refresh HTTP** per offline `sessionId` while a non-expired lease is held (best-effort fleet-wide).  
2. **Waiters** observe a fresh Session (or fail bounded) without calling refresh.  
3. **Stale Session overwrites** from slower refresh completions are rejected by CAS / newer-`expires` fence.  
4. **Process crash before refreshStarted** → lease TTL expiry → peer may claim safely with same DB refresh token.  
5. **PgBouncer-safe**: claim TX and release TX are short; Shopify HTTP runs with **no** open DB transaction/connection held for the refresh.

### Claim SQL (short TX)

```sql
UPDATE "OfflineTokenRefreshLease"
SET
  "leaseOwner" = $owner,
  "leaseExpiresAt" = (NOW() AT TIME ZONE 'utc') + INTERVAL '15 seconds',
  "claimGeneration" = "claimGeneration" + 1,
  "refreshStarted" = false,
  "lastStatus" = 'held',
  "updatedAt" = NOW()
WHERE "shop" = $shop
  AND "sessionId" = $sessionId
  AND ("leaseExpiresAt" IS NULL OR "leaseExpiresAt" < (NOW() AT TIME ZONE 'utc'))
RETURNING "claimGeneration";
-- COMMIT immediately
```

### After Shopify HTTP starts

```sql
UPDATE ... SET "refreshStarted" = true
WHERE "shop" = $shop AND "sessionId" = $sessionId
  AND "leaseOwner" = $owner AND "claimGeneration" = $gen;
```

### Session CAS persist (after successful refresh)

```sql
UPDATE "Session"
SET
  "accessToken" = $at,
  "expires" = $exp,
  "refreshToken" = $rt,
  "refreshTokenExpires" = $rte
WHERE "id" = $sessionId
  AND "refreshToken" = $preRefreshToken;
-- if rowcount = 0: re-read; if peer newer, adopt; else escalate
```

Also accept writes where `incoming.expires > stored.expires` (token-exchange healing) when refreshToken preimage CAS misses but the incoming session is strictly newer.

---

## 8. Failure scenarios and ambiguous recovery limitations

| Scenario | Expected result |
|---|---|
| Two instances refresh simultaneously | One wins lease; loser waits ≤ ~2s and loads fresh AT; loser does **not** call refresh |
| Owner crashes **before** Shopify request (`refreshStarted=false`) | Lease expires; peer claims with same DB RT; refresh proceeds |
| Owner crashes **after** Shopify rotates credentials (`refreshStarted=true`) | DB may still hold old RT; peer refresh with old RT **fails**; mark `ambiguous` / `needs_reauth` |
| Refresh HTTP times out (ambiguous completion) | Do **not** blindly retry with same RT; re-read Session; if unchanged and `refreshStarted`, enter **ambiguous** → prefer re-OAuth rather than second refresh |
| Shopify succeeds, DB persist fails | Critical: Shopify RT rotated, DB stale → **merchant reauthorization required**; lease `needs_reauth` |
| Stale worker overwrites newer Session | Fenced `storeSession` rejects; worker reloads |
| Lease expires during refresh | Another instance may claim; first’s later store must CAS-fail if RT changed; first must not force-write |
| App uninstalled during refresh | Refresh 400 / invalid subject → clear/delete Session + lease; stop workers; surface install |
| Refresh credentials revoked | Same as uninstall / reauth |
| Refresh credentials expired (~90d idle) | `canAutoRefresh=false` → **reauthorization**; no refresh attempt |

### Hard limitation (must not be oversold)

> A database lease **does not** recover credentials after Shopify has rotated a refresh token that was never persisted. Those cases require **merchant reauthorization** (embedded Admin OAuth / token exchange with a valid session JWT).

`refreshStarted` exists to classify crashes into “safe retry” vs “ambiguous / reauth”, analogous to FlowOutbox `dispatchStarted`.

---

## 9. Performance impact

| Path | Extra DB ops | Notes |
|---|---|---|
| Valid AT (outside 5m window) | **+0** vs today | `loadSession` only; **no** lease touch |
| Near/expired — lease winner | +1 ensure-row upsert (rare) + **1 claim UPDATE** + **1 refreshStarted UPDATE** + **1 Session CAS UPDATE** + **1 lease release UPDATE** | Dominated by Shopify HTTP RTT |
| Near/expired — waiter | **≤ N Session reads** (poll ~200ms, max **10** → ≤ **2s**) | No Shopify refresh |
| Contention | Per-shop, only in the ~5m expiry window or post-expiry burst | Low except fan-out workers at top of hour |
| Connection usage | Short statements only; compatible with `connection_limit=1` | Never hold pool slot across HTTP |
| Max wait | **≤ 2 seconds** then fail soft / 401 with retry guidance | Avoid serverless pile-ups |
| FlowOutbox | Benefits (fewer dual-refresh failures); +0 on already-fresh tokens | |
| Storefront config / Liquid | **No impact** (server-side Session only) | |
| Approval processing | Same as other `unauthenticated.admin` callers | |

Feature flag default **off** until staging soak.

---

## 10. Implementation steps (future authorized phase only)

1. Owner approves this design + staging migration authorization.  
2. Off-repo staging/shadow backup + SHA-256 verify (same rehearsal pattern as FlowOutbox / 13H.2).  
3. Add Prisma model + migration `2026……_phase13j7d_offline_token_refresh_lease` — apply **only** to `approvefy_v2_staging` / shadow via fail-closed wrapper.  
4. Implement `app/lib/offline-token-refresh-lease.server.ts` (claim / release / status; no tokens logged).  
5. Implement `app/lib/fenced-prisma-session-storage.server.ts` wrapping `PrismaSessionStorage`.  
6. Wire in `app/shopify.server.ts` behind `APPROVEFY_OFFLINE_REFRESH_COORDINATOR=1` (default off).  
7. Extend `shop/redact` / uninstall cleanup to `deleteMany` lease rows by `shop` (alongside Session).  
8. Keep `getOfflineAdminForShop` in-process coalesce.  
9. Tests + staging dual-process race rehearsal.  
10. Rollback: set flag off (SDK stock storage behaviour); table may remain unused (additive, safe).

### Proposed files

| File | Change |
|---|---|
| `prisma/schema.prisma` | Add `OfflineTokenRefreshLease` |
| `prisma/migrations/…_offline_token_refresh_lease/migration.sql` | Additive SQL |
| `app/lib/offline-token-refresh-lease.server.ts` | Claim/release/status |
| `app/lib/fenced-prisma-session-storage.server.ts` | Wrapper |
| `app/shopify.server.ts` | Conditional sessionStorage wiring |
| `app/lib/gdpr-compliance.server.ts` | Delete leases on `shop/redact` |
| `tests/security/phase13j7d-offline-refresh-coordinator.test.mjs` | Unit/behavioral |
| `tests/integration/…` (staging PG) | Multi-claim race |
| Docs / checkpoint / gap | Status updates |

### Backward compatibility

- Flag off → identical to current PrismaSessionStorage path.  
- Additive table → old app versions ignore it.  
- No Session column rename/drop.  
- No storefront / Liquid / Function changes.  
- No new npm dependencies.

---

## 11. Test plan

Preserve **805** application tests and **7** Rust tests; add additive coverage.

| Suite | Intent |
|---|---|
| Unit: claim exclusivity | Two parallel claims → one winner |
| Unit: waiter adopts fresh Session | Loser never calls refresh mock |
| Unit: CAS rejects stale storeSession | Older RT / older expires ignored |
| Unit: crash before `refreshStarted` | Peer claim allowed after TTL |
| Unit: crash after `refreshStarted` | Status `ambiguous` / `needs_reauth`; no blind second refresh |
| Unit: RT expired / missing | Fail closed to reauth |
| Unit: credential redaction | Logs/errors never contain `shpat_` / `shprt_` / raw RT |
| Integration (staging PG): multi-process | Two Node processes near-expiry → one Shopify refresh mock invocation |
| Integration: token-exchange vs refresh | Newer expires wins fence |
| Mutation/retry safety | Bounded wait; no infinite loop; flag off regression |
| GDPR | `shop/redact` / uninstall **tombstone** leases (generation bump; Phase 13J.7E.1) |
| Full suite | ≥805 pass + new tests; Rust 7/7 unchanged |

### Phase 13J.7E.1 addendum (implemented)

Supported boundary: prewarm offline Session before `authenticate.admin` so leased refresh runs before SDK token-exchange when a Session exists. Wait budget aligned to lease TTL−1s. Classification remains **LOCAL PARTIAL** for first-install dual exchange (no SDK pre-HTTP hook). Report: `docs/approvefy-v2-token-exchange-race-finalization-report.md`.

---

## 12. Exact owner approval required

Before any implementation phase, approve **all** of the following explicitly:

1. **Architecture:** Dedicated `OfflineTokenRefreshLease` + fenced `sessionStorage` wrapper (this document).  
2. **Additive migration** on **isolated staging/shadow only** (not production), after off-repo backup rehearsal.  
3. **Feature flag** `APPROVEFY_OFFLINE_REFRESH_COORDINATOR` default **off**; enable only on staging preview first.  
4. Acknowledgement of **ambiguous refresh limitation**: some crash/timeout windows still require **merchant reauthorization**.  
5. Confirmation that **production** migrate/flag/Cron remain **out of scope** until a later authorized release gate.  
6. Confirmation **not** to start Phase 13J.8 / Flow activation / email mutations as part of this work.

---

## Owner decision checklist

- [ ] Approve recommended architecture (dedicated lease table)  
- [ ] Approve staging-only additive migration rehearsal  
- [ ] Approve implementation phase to proceed under the flag  
- [ ] Defer / reject (remain on in-process coalesce until production scale demands it)

**Stop.** No migration file, no implementation, no dependency, no commit/push/deploy in Phase 13J.7D.
