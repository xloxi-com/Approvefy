# Approvefy V2 — Phase 13A.2: Distributed Rate Limiting Architecture Proposal

> **Date:** 2026-12-06  
> **Branch:** `feature/approvefy-v2`  
> **Status:** **PROPOSAL ONLY** — no migration created, applied, or implemented  
> **Baseline:** suite **566/566**, lint **0/0**, build **PASS**, migrations **29/29**, storefront JS **171473 / 49239** gzip, CSS **44157 / 8199** gzip  
> **No commit / push / deploy / production migrate / Cron / external paid service**

---

## Executive recommendation

**Use existing PostgreSQL (Supabase + PgBouncer) with an additive `RateLimitBucket` table and atomic `INSERT … ON CONFLICT DO UPDATE … RETURNING` fixed-window counters.**

Do **not** introduce Redis/Upstash or another paid KV service for this phase. The app already depends on Postgres for durable abuse-adjacent concerns (duplicates, FlowOutbox, revisions). A single multi-row upsert per check keeps connection occupancy compatible with `connection_limit=1` serverless pooling.

**Implementation requires explicit owner approval** of: (1) additive migration on isolated staging, (2) HMAC pepper / secret-handling plan (no production secret changes in this proposal phase), (3) failure-policy defaults below.

---

## 1. Confirmed architecture gaps (with evidence)

| Gap | Evidence | Security impact |
|---|---|---|
| **Process-local authoritative limiter** | `app/lib/security.server.ts` L381–416: `rateLimitStore = new Map`, sliding timestamps in-process; `MAX_RATE_KEYS = 5000` eviction | Counters reset on cold start; **do not coordinate across Vercel instances**; attacker can fan out across lambdas |
| **Eviction is not security-preserving** | L397–399 deletes arbitrary oldest Map key under pressure | Under key churn, legitimate buckets may be dropped → **fail-open locally** |
| **Untrusted network label still used as a dimension key** | `extractUntrustedNetworkLabel` L371–378 (`X-Forwarded-For` / `X-Real-Ip`); `api.register.tsx` L203–224; `api.config.tsx` L158–159; `api.check-phone.tsx` L30–31 | Client can forge labels without platform-trusted proxy config; **shop identity remains verified**, but IP dimension alone is not trustworthy |
| **Content-Length gate is incomplete** | `registration-abuse.ts` L111–121: missing / non-finite `Content-Length` → `{ ok: true }`; `api.register.tsx` L171–181 then `await request.formData()` L243 with **no streamed byte budget** | Oversized bodies may still be buffered when CL absent/understated; platform limits exist but **app-layer size enforcement is not complete** |
| **SHA-256 truncated privacy hash is unsalted pepper** | `privacyHash` L82–85 uses domain string + value, not HMAC with server secret | Pseudonymous but **rainbow/offline crackable** for low-entropy emails if DB leaked; upgrade to keyed HMAC recommended |
| **Admin email-test limiter also process-local** | `email-customizer.server.ts` L152 `checkRateLimit(\`email-test:${shop}\`)` | Multi-instance merchants can exceed intended 1/min test email |
| **Template create soft Map** | `create-form-from-template.server.ts` L27–54 (documented soft/test only; durable path uses DB) | **Not** an authoritative registration abuse control — out of scope for RateLimitBucket |

**Not claimed as confirmed product bugs:** CDN-layer DDoS, absence of CAPTCHA, Redis absence.

---

## 2. Existing endpoint coverage

| Endpoint | Auth | Current limiter | Cost profile | Proposed durable scope |
|---|---|---|---|---|
| `POST /api/register` (app proxy) | `authenticate.public.appProxy` | shop / net / email in-memory | **Highest** (DB + Shopify + email + upload + Flow) | **Must** migrate first |
| `GET /api/config` (app proxy) | App proxy (partial public fallback when `!admin`) | `config:${shop}:${clientIp}` in-memory | Medium (DB reads, snapshot ensure) | Durable **shop** (+ optional net); keep after auth path |
| `GET /api/check-phone` (app proxy) | App proxy required | `check-phone:${shop}:${clientIp}` | Medium (DB + possible Shopify) | Durable **shop** + hashed phone dimension (enumeration) |
| Upload authorize | **No separate public signed-upload route** — uploads inside `api.register` after plan/type/size checks | Covered by register limits | High storage | Covered by register shop/email; optional future `upload` scope if split |
| Application status | Via `api.config` pending lookup for signed `logged_in_customer_id` | Config RL | Medium | Covered by config shop RL |
| Analytics | Admin (`app.customers._index` / `registration-analytics`) | Session auth, not storefront Map RL | Admin | **Out of storefront durable RL** (optional later admin RL) |
| `email-test` (admin) | Admin session | in-memory | Email send | Optional Phase B durable `admin_email_test` |
| Flow drain / webhooks | Cron HMAC / Shopify HMAC | Not Map-limited | Worker | Retention piggyback only |

Public storefront abuse surface that must be consistent across instances: **register, config, check-phone**.

---

## 3. Request body size enforcement findings

| Check | Status |
|---|---|
| Declared `Content-Length` > `REGISTRATION_MAX_BODY_BYTES` (2.5 MB) | **Rejected** early (`assertContentLengthAllowed`) |
| Missing `Content-Length` | **Allowed** (`return { ok: true }` L115) |
| Non-numeric / negative CL | **Allowed** (L116–117) |
| Actual streamed / multipart bytes vs declared CL | **Not enforced** in app code |
| Platform fallback | Vercel serverless request body limits apply, but are **not a substitute** for app policy |

**Proposal (implementation phase, no CAPTCHA):**

1. For `POST /api/register`, **require** a finite `Content-Length` (browsers send it for `FormData`). Missing → **411** or **400** with generic size error (not threshold disclosure beyond “too large”).
2. Optionally tee/read with a hard byte counter before `formData()` if runtime APIs allow without double-buffering; otherwise keep CL-required + existing per-file 25 MB / plan gates.
3. Do **not** silently truncate customer fields.

---

## 4. Recommended distributed limiter architecture

### Alternatives compared

| Option | Correctness multi-instance | Latency / connections | Cost / deps | Verdict |
|---|---|---|---|---|
| **A. Postgres atomic buckets** | Strong (row lock + upsert) | +1 short write RTT per check; fits PgBouncer `connection_limit=1` | Additive table only | **Recommended** |
| **B. Other existing durable infra** | FlowOutbox / revisions are wrong shape for hot counters | N/A | N/A | Reject as primary limiter |
| **C. Redis / Upstash** | Excellent | Often lower latency | New vendor, network origin, secrets, cost | **Defer** unless Postgres latency proves inadequate |

### Algorithm: **fixed window** (DB clock)

- Window start = `floor(extract(epoch from now()) / window_seconds) * window_seconds` computed in SQL with `NOW()`.
- One row per `(shop, scope, key_hash, window_start)`.
- Atomic increment via `INSERT … ON CONFLICT DO UPDATE SET count = … + 1 RETURNING count, window_start, expires_at`.
- Reject when `count > limit` (rejected attempts **still count** — intentional anti-retry-storm).

**Trade-offs:** Fixed windows allow ~2× burst at boundaries. Acceptable for spam; simpler and cheaper than true sliding windows (no timestamp arrays). Token bucket adds complexity without clear benefit for registration spam.

**Authoritative clock:** PostgreSQL `NOW()` — avoids skew across serverless instances.

---

## 5. Exact proposed database schema

### Prisma model (additive — **do not apply yet**)

```prisma
/// Phase 13B durable rate-limit counters (fixed window).
/// Stores only privacy-preserving key hashes — never raw email, IP, or documents.
model RateLimitBucket {
  id          String   @id @default(cuid())
  shop        String
  /// register_shop | register_net | register_email | config_shop | check_phone_shop | check_phone_hash | …
  scope       String
  /// HMAC-truncated truncated hash; version-prefixed (e.g. v1:hex)
  keyHash     String   @map("key_hash") @db.VarChar(64)
  /// Unix-seconds aligned window start (DB-defined)
  windowStart DateTime @map("window_start") @db.Timestamptz(6)
  count       Int      @default(0)
  /// Window end + small grace for cleanup safety
  expiresAt   DateTime @map("expires_at") @db.Timestamptz(6)
  createdAt   DateTime @default(now()) @map("created_at") @db.Timestamptz(6)
  updatedAt   DateTime @updatedAt @map("updated_at") @db.Timestamptz(6)

  @@unique([shop, scope, keyHash, windowStart], map: "RateLimitBucket_shop_scope_key_window_key")
  @@index([expiresAt], map: "RateLimitBucket_expiresAt_idx")
  @@index([shop, expiresAt], map: "RateLimitBucket_shop_expiresAt_idx")
  @@map("RateLimitBucket")
}
```

### Exact additive SQL migration (proposed filename only)

`prisma/migrations/20261206210000_phase13b_rate_limit_bucket/migration.sql`

```sql
-- Phase 13B: durable fixed-window rate-limit buckets (additive).
CREATE TABLE IF NOT EXISTS "RateLimitBucket" (
  "id"           TEXT NOT NULL,
  "shop"         TEXT NOT NULL,
  "scope"        TEXT NOT NULL,
  "key_hash"     VARCHAR(64) NOT NULL,
  "window_start" TIMESTAMPTZ(6) NOT NULL,
  "count"        INTEGER NOT NULL DEFAULT 0,
  "expires_at"   TIMESTAMPTZ(6) NOT NULL,
  "created_at"   TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at"   TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RateLimitBucket_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "RateLimitBucket_shop_scope_key_window_key"
  ON "RateLimitBucket" ("shop", "scope", "key_hash", "window_start");

CREATE INDEX IF NOT EXISTS "RateLimitBucket_expiresAt_idx"
  ON "RateLimitBucket" ("expires_at");

CREATE INDEX IF NOT EXISTS "RateLimitBucket_shop_expiresAt_idx"
  ON "RateLimitBucket" ("shop", "expires_at");

-- Optional: encourage HOT updates / frequent vacuum on hot counters
-- ALTER TABLE "RateLimitBucket" SET (fillfactor = 70, autovacuum_vacuum_scale_factor = 0.05);
```

**Compatibility:** Additive only; no changes to existing tables. Empty on day one.

---

## 6. Atomic counter SQL design

### Single-dimension upsert (core primitive)

```sql
INSERT INTO "RateLimitBucket" AS b
  ("id", "shop", "scope", "key_hash", "window_start", "count", "expires_at", "created_at", "updated_at")
VALUES (
  $id,
  $shop,
  $scope,
  $key_hash,
  to_timestamp(floor(extract(epoch from NOW()) / $window_seconds) * $window_seconds),
  1,
  to_timestamp(floor(extract(epoch from NOW()) / $window_seconds) * $window_seconds)
    + make_interval(secs => $window_seconds + $grace_seconds),
  NOW(),
  NOW()
)
ON CONFLICT ("shop", "scope", "key_hash", "window_start")
DO UPDATE SET
  "count" = b."count" + 1,
  "updated_at" = NOW()
RETURNING b."count", b."window_start", b."expires_at";
```

- Parameterized via Prisma `$queryRaw` / `$executeRaw` tagged templates.
- **No** SELECT-then-UPDATE.
- Concurrent requests serialize on the unique index row; no lost updates.
- Autocommit / single statement — **no long transaction**.

### Multi-dimension without excessive round trips

Evaluate dimensions in **coarse → fine** order with **at most two** DB round trips on register:

1. **Early (post app-proxy auth, pre-`formData`):** one multi-row upsert for `register_shop` + optional `register_net` using `UNNEST` / `VALUES` + single `INSERT … SELECT … ON CONFLICT`.
2. **After email parsed & format-validated:** one upsert for `register_email` (high cardinality gated by shop already counting).

Example multi-row pattern:

```sql
WITH dims("scope", "key_hash", "window_seconds", "grace_seconds") AS (
  VALUES
    ($scope1::text, $hash1::text, $w1::int, $g1::int),
    ($scope2::text, $hash2::text, $w2::int, $g2::int)
),
ins AS (
  INSERT INTO "RateLimitBucket" AS b
    ("id", "shop", "scope", "key_hash", "window_start", "count", "expires_at", "created_at", "updated_at")
  SELECT
    gen_random_uuid()::text,  -- or app-supplied cuid per row
    $shop,
    d."scope",
    d."key_hash",
    to_timestamp(floor(extract(epoch from NOW()) / d."window_seconds") * d."window_seconds"),
    1,
    to_timestamp(floor(extract(epoch from NOW()) / d."window_seconds") * d."window_seconds")
      + make_interval(secs => d."window_seconds" + d."grace_seconds"),
    NOW(),
    NOW()
  FROM dims d
  ON CONFLICT ("shop", "scope", "key_hash", "window_start")
  DO UPDATE SET "count" = b."count" + 1, "updated_at" = NOW()
  RETURNING b."scope", b."count", b."window_start", b."expires_at"
)
SELECT * FROM ins;
```

*(Implementation may use application-generated `cuid()` per row if `gen_random_uuid` extension policy differs.)*

App compares each returned `count` to the configured limit for that scope; any over → **429** + `Retry-After` = seconds until `window_start + window_seconds`.

**Tenant isolation:** every statement includes verified `session.shop`; never client-supplied shop for authoritative keys on register/check-phone.

---

## 7. Rate-limit dimension strategy

| Scope | Limit (recommended start) | Window | When | Why |
|---|---|---|---|---|
| `register_shop` | 60 | 60s | After app-proxy auth | Coarse shop burst; **low cardinality**; primary multi-instance control |
| `register_net` | 20 | 60s | With shop (if label ≠ unknown) | Secondary; **untrusted**; never sole identity |
| `register_email` | 5 | 15m | After valid email parse | Email flood without IP; **HMAC** of normalized email |
| `config_shop` | 120 | 60s | After shop known | Config scrape / snapshot pressure |
| `check_phone_shop` | 60 | 60s | After app-proxy | Enumeration / DB load |
| `check_phone_hash` | 10 | 60s | After normalized phone present | Per-phone probe limit |
| `admin_email_test` | 1 | 60s | Admin action (optional Phase B) | Prevent test-email abuse across instances |

**Preserve:** honeypot, duplicate prevention, conditional/advanced validation, uploads, FlowOutbox, revisions.

**Do not add:** formId as a separate hot dimension unless abuse evidence shows form-specific flooding beyond shop limits (shop already bounds write amplification).

**Recommended limits** match Phase 13A constants initially so behavior is familiar; tune only with metrics.

---

## 8. Privacy-preserving key design

### Problem with current `privacyHash`

Domain-separated SHA-256 truncation without a server pepper is reversible for low-entropy emails under offline attack if the table leaks.

### Proposed key material

```
key_hash = "v1:" + hex(HMAC_SHA256(pepper, `${shop}|${scope}|${normalized_value}`)).slice(0, 32)
```

- **Pepper source (priority):** dedicated `APPROVEFY_RATE_LIMIT_PEPPER` (≥ 32 chars) → else derive via HKDF/HMAC from `APPROVEFY_ENCRYPTION_KEY` with info `approvefy-rate-limit-v1` (domain separation from ciphertext keys).
- **Never store:** raw email, raw IP, passwords, documents.
- **Network:** hash untrusted label the same way; do not persist plaintext IP.
- **Rotation:** bump prefix `v1:` → `v2:`; during overlap, evaluate **new** pepper only for increments (old rows expire naturally via `expires_at`). No dual-write required if windows are short.
- **Logs:** log scope + shop + allowed/denied + count class only — never key material or email.
- **GDPR:** shop/redact deletes all buckets for `shop` (see §12). Pseudonymous hashes treated as shop-scoped telemetry with short TTL.

**This proposal does not introduce or rotate production secrets.**

---

## 9. Database connection and performance estimates

### Existing architecture (verified)

- Prisma **6.19.2** singleton (`app/db.server.ts`).
- Production guidance: `DATABASE_URL` PgBouncer **6543** `pgbouncer=true&connection_limit=1`; `DIRECT_URL` for migrate.
- Vercel region `sin1` (`vercel.json`); serverless warm instances reuse one client.

### Ops per request (proposed)

| Path | Extra DB ops | Notes |
|---|---|---|
| Legitimate register | **+1** early multi-upsert (shop±net) **+1** email upsert | Avoid N serial upserts |
| Shop-rate reject | **+1** upsert only | No `formData`, customer, email, Flow, metafield |
| Honeypot reject (after body) | +1 early already spent | No registration side effects (unchanged) |
| Config / check-phone | **+1** upsert | Before expensive lookups |

### Connection occupancy

- Single-statement upsert holds one pooled connection for ~1–5 ms typical RTT to Supabase from `sin1` (order-of-magnitude; measure in staging).
- **Do not** wrap rate checks in multi-statement transactions that also call Shopify.
- Optional `SET LOCAL statement_timeout = '250ms'` inside a tiny transaction around the upsert only.

### Storage / write amplification

- Hot shop key: one row per window (~1–2 rows active).
- Email dimension: ≤ shop burst new keys/window (bounded by `register_shop`).
- Autovacuum: frequent updates → dead tuples; fillfactor + scale_factor optional.

### Latency overhead target

- p50 add ≤ **5–15 ms** per upsert RTT; register +2 RTT worst case.
- **Zero** storefront JS/CSS / network request increase (server-only).

---

## 10. Storage abuse prevention

| Control | Design |
|---|---|
| Auth first | No durable bucket write before verified app-proxy shop (register / check-phone) |
| Coarse first | `register_shop` increments **before** high-cardinality email keys |
| Bounded keys | `key_hash` ≤ 64 chars; shop/scope enums validated |
| Valid email only | Email scope only if normalized value contains `@` and length bounds |
| TTL | `expires_at` = window end + grace (e.g. +120s) |
| Cleanup | Indexed `expires_at` batch delete |
| Cardinality | Shop limit caps new email rows/min ≈ shop limit |

### Worst-case growth estimate (abuse)

Assume attacker drives shop to limit continuously:

- `register_shop`: 1 row / 60s  
- `register_net`: ≤ 60 distinct forged labels / 60s → 60 rows / min (still capped by shop reject after 60 total attempts — actually shop counts all attempts, so after 60 attempts/min further requests stop creating **new** successful path keys; increments still hit existing rows)  
- `register_email`: ≤ 60 new hashes / min if each attempt uses new email **before** email check… Order must be: **shop first**, then body, then email. After 60 shop counts, email upserts never run → **≤ ~60 email inserts/min/shop** only if shop limit allows, else 0.

Retention 15m email windows + grace → rough upper bound **O(10³)** rows per actively abused shop, not unbounded.

Global: `shops × ~few hundred` active rows under extreme multi-tenant abuse; cleanup keeps steady state small.

---

## 11. Failure policy (endpoint-specific)

| Endpoint | DB / pool failure | Rationale |
|---|---|---|
| `api.register` | **Fail closed** → **503** (or 429) + `Retry-After: 30` + generic message; **no** registration / customer / email / Flow / metafield | Expensive side effects |
| `api.check-phone` | **Fail closed** → `taken: false` + 503/429 without revealing DB errors | Enumeration + DB load |
| `api.config` | **Fail soft-open** with **short process-local emergency limit** (e.g. 30/min/shop) + warn log; prefer serving Liquid-first form over hard outage | Availability; lower irreversible cost |
| Admin email-test | Fail closed | Prevents email flood |

Never disclose limits, SQL errors, or pepper issues to clients.

In-memory Map may remain as **optional emergency shadow** for config only — **not** authoritative for register.

---

## 12. Retention and cleanup design

| Mechanism | Behavior |
|---|---|
| **Indexed expiry** | `DELETE FROM "RateLimitBucket" WHERE id IN (SELECT id FROM "RateLimitBucket" WHERE expires_at < NOW() ORDER BY expires_at ASC LIMIT $batch)` |
| **Batch size** | 100–500; no unbounded scan delete |
| **Piggyback** | Call cleanup from existing FlowOutbox drain path (`runFlowOutboxRetentionCleanup` neighbor) when drain runs — **no new dedicated production Cron required** for day-1 |
| **Opportunistic** | 1% of successful shop upserts or once per N requests: best-effort batch delete |
| **GDPR `shop/redact`** | `deleteMany({ where: { shop } })` alongside FlowOutbox / registrations |
| **Uninstall** | Covered by shop/redact; optional early delete on uninstall webhook if desired |
| **Active windows** | Predicate `expires_at < NOW()` only — never delete current window |

### Growth expectations

| Merchant | Steady-state rows (order) |
|---|---|
| Typical low traffic | &lt; 50 |
| Busy (hundreds regs/day) | &lt; 500 |
| Under active abuse (mitigated) | &lt; few thousand until cleanup |

---

## 13. Migration proposal (approval required)

1. **Owner approves** this proposal + staging migrate authorization.  
2. Off-repo backup / checksum of staging (existing V2 backup scripts).  
3. Apply **only** to `approvefy_v2_staging` + shadow (→ **30/30** migrations locally).  
4. Generate Prisma client; implement `checkDurableRateLimit` behind a feature flag `APPROVEFY_DURABLE_RATE_LIMIT=1` (default off until verified).  
5. Dual-run optional: durable authoritative when flag on; keep Map for tests.  
6. Isolated PG concurrency tests (see §15).  
7. **Production migrate forbidden** until separate release authorization.

**Deployment ordering:** schema → code that tolerates missing table (flag off) → flag on staging → later prod.

---

## 14. Rollback proposal

| Stage | Action |
|---|---|
| Flag off | Immediate: set `APPROVEFY_DURABLE_RATE_LIMIT=0` → fall back to process-local Map (known weaker) |
| Code revert | Redeploy previous build; table can remain unused |
| Schema rollback | `DROP TABLE "RateLimitBucket"` only after code no longer queries it; additive drop is safe (no FK from other tables) |
| Data loss | Acceptable — counters are ephemeral security telemetry |

---

## 15. Regression testing plan

Preserve **all 566** existing tests; add isolated suite (target naming `tests/security/phase13b-distributed-rate-limit.test.mjs` + PG staging tests):

1. Atomic increment under parallel “instances” (many concurrent upserts) → exact threshold.  
2. Window boundary: count resets on next `window_start`.  
3. Expiry + cleanup batch does not delete active window.  
4. Tenant isolation: shop A counters never affect shop B.  
5. Dimensions independent (shop vs email).  
6. High-cardinality email attack stopped by shop-first order (assert email upserts not called after shop deny).  
7. Oversized CL → 413; **missing CL → reject** (new contract).  
8. Forged `X-Forwarded-For` cannot bypass shop limit.  
9. Simulated DB failure → register fail-closed; no Registration / FlowOutbox / metafield / customer side effects.  
10. `Retry-After` ≈ seconds to window end.  
11. Keys are HMAC form; raw email/IP absent from table.  
12. Pepper version prefix rotation leaves old rows to expire.  
13. GDPR shop delete removes buckets.  
14. Valid registration still succeeds under limits.  
15. Storefront JS/CSS byte Δ **0** for this phase; extra SF requests **0**.

---

## 16. Required approvals (checklist)

Before implementation:

- [ ] **Approve Postgres `RateLimitBucket` architecture** (vs Redis).  
- [ ] **Approve additive migration** on isolated staging/shadow only.  
- [ ] **Approve fail-closed register / check-phone** and soft config policy.  
- [ ] **Approve HMAC pepper plan** (dedicated env vs derive from encryption key) — **no production secret write in proposal phase**.  
- [ ] **Approve Content-Length required** for `POST /api/register`.  
- [ ] **Approve feature flag** `APPROVEFY_DURABLE_RATE_LIMIT`.  
- [ ] Explicit **non-approval** of CAPTCHA / external bot services (unchanged).  
- [ ] Explicit **non-approval** of production migrate / Cron / deploy.

---

## Compatibility with preserved controls

App proxy auth, honeypot `afy_hp_extra`, soft timing, duplicates, conditional logic, advanced validation, safePattern, secure uploads, approval workflows, metafield mapping, FlowOutbox, version history, tenant isolation — **unchanged** by this proposal. CAPTCHA remains out of scope.

---

## Feature-gap impact (when implemented)

- **#25 Spam protection / rate limiting:** remains **PARTIAL** until durable limiter is **implemented, tested, and verified** under multi-instance / staging PG; this document alone does **not** promote #25.  
- **#15 Shopify Flow:** unchanged (**PARTIAL** pending run history).

---

## Safety confirmation

- Proposal/docs only on `feature/approvefy-v2`.  
- Uncommitted work preserved.  
- **No** migration file created under `prisma/migrations/`.  
- **No** production DB access, Cron, secrets, commit, push, merge, or deploy.  
- No computer-use GUI automation; no production load testing.
