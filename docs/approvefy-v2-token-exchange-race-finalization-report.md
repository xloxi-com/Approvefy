# Approvefy V2 — Phase 13J.7E.1 Token Exchange Race Finalization

> **Date:** 2026-12-07  
> **Branch:** `feature/approvefy-v2`  
> **Store:** `test-kqnmlfaz.myshopify.com` (dev preview only)  
> **Classification:** **LOCAL PARTIAL** (**frozen** Phase 13J.7F — no further speculative auth refactoring)  
> **Predecessor:** Phase 13J.7E (`docs/approvefy-v2-distributed-token-refresh-implementation-report.md`)  
> **Manual checkout package:** `docs/approvefy-v2-manual-checkout-evidence-report.md`

---

## 1. Verified baseline

| Signal | Value |
|---|---|
| Application tests (pre) | 817/817 |
| Application tests (post) | **830/830** (+13 Phase 13J.7E.1 / related) |
| Rust Function tests | **7/7** |
| Migrations | **33/33** (staging); **new migrations: 0** |
| New dependencies | **0** |
| Main JS / upload JS / CSS / Liquid | **Δ0** |
| Feature matrix | **26 COMPLETE / 4 PARTIAL** |
| Coordinator flag | `APPROVEFY_OFFLINE_REFRESH_COORDINATOR` default **off** |
| Preview PID 20832 | Preserved (no second preview) |
| Production migrate / flag | **Not activated** |

---

## 2. Exact SDK token-exchange lifecycle

Installed packages:

- `@shopify/shopify-app-react-router@2.1.0`
- `@shopify/shopify-api@14.0.1`

Source of truth:  
`node_modules/@shopify/shopify-app-react-router/src/server/authenticate/admin/strategies/token-exchange.ts`

Observed order inside `authenticate` when session missing / not active:

1. Embedded request carries session token (Authorization Bearer / `id_token`).
2. SDK validates session token (JWT).
3. Existing offline Session lookup via `sessionStorage.loadSession`.
4. If inactive/missing → **`api.auth.tokenExchange`** (external Shopify token endpoint) **before** any app hook.
5. Access + refresh credentials returned.
6. **`sessionStorage.storeSession(offlineSession)`**.
7. Optional online exchange + `afterAuth`.

**Confirmed:** token-exchange HTTP is **inside** the SDK strategy. There is **no** supported app callback between “decide to exchange” and “HTTP dispatch.”

---

## 3. Confirmed external credential rotation semantics

**Documented platform behaviour (not inferred):** Shopify states that for a given store you must **not** run token exchange and `refresh_token` concurrently — each path can retire the other’s refresh credential.

**Distinguished:**

| Path | When it runs | Rotates RT? |
|---|---|---|
| Official `auth.refreshToken` | Near-expiry offline Session with RT | Yes (refresh grant) |
| Token exchange (`RequestedTokenType.OfflineAccessToken`) | No valid offline Session / inactive AT | Issues new offline credentials; **documented** to invalidate peer refresh results if concurrent |
| First install (no Session) | Always exchange | New credentials; dual concurrent exchanges are a platform race |

We do **not** claim every exchange always rotates the same RT family as an in-flight refresh when no Session exists; we **do** treat concurrent exchange+refresh as unsafe per Shopify guidance.

---

## 4. Supported pre-dispatch coordination boundary

Evaluated options:

| Option | Verdict |
|---|---|
| Monkey-patch `api.auth.tokenExchange` / edit `node_modules` | **Rejected** (unsupported) |
| Custom OAuth to replace token exchange | **Rejected** (out of scope; needs separate approval) |
| Arbitrary token-endpoint forwarder | **Rejected** |
| Fenced `storeSession` only | Persistence fence only — **insufficient** alone for pre-HTTP |
| **`authenticateAdmin` prewarm** via `getOfflineAdminForShop` → leased `loadSession` refresh | **Accepted** — supported app boundary before `shopify.authenticate.admin` |

### Implemented correction

1. `app/lib/offline-session-prewarm.server.ts`  
   - Resolves shop hint (query/header/JWT dest).  
   - When flag on → `getOfflineAdminForShop` → `FencedPrismaSessionStorage.loadSession` leased refresh.  
   - Failures swallowed so first-install exchange still works.

2. `authenticateAdmin` in `app/shopify.server.ts` awaits prewarm **before** `shopify.authenticate.admin`.

3. Wait budget raised to **TTL − 1s** (14s / 15s) so waiters do not time out into parallel exchange while a leased refresh is in flight.

4. Uninstall / `shop/redact` **tombstone** leases (`lastStatus='revoked'`, generation bump) instead of delete-only fencing.

5. Create-path `storeSession` clears revoked tombstone for legitimate reinstall; refresh workers persist via CAS UPDATE only (cannot recreate after Session delete without create path).

---

## 5. Implemented correction vs remaining limitation

### Closed (when offline Session already exists)

- Near-expiry refresh is leased **before** embedded authenticate reaches token-exchange strategy.
- Concurrent background refresh + exchange **store** → single external refresh in tests (`refreshCalls === 1`).
- Persistence CAS + lease ownership/generation refuse stale writes.

### Remaining limitation (evidence-backed)

- Stock SDK still performs token-exchange HTTP **before** `storeSession` when no refreshable offline Session exists (first install / revoked Session).
- **No** official hook exists to acquire our lease before that HTTP.
- Dual concurrent first-install exchanges remain a **platform** race; we only fence persistence afterward.
- Therefore authentication coordination is **LOCAL PARTIAL**, not LOCAL COMPLETE.

Custom OAuth / SDK fork would be required for LOCAL COMPLETE — **not** implemented.

---

## 6. Lease TTL and ambiguous outcome verification

| Rule | Evidence |
|---|---|
| TTL 15s | `OFFLINE_TOKEN_REFRESH_LEASE_TTL_MS` |
| Wait budget 14s | `OFFLINE_TOKEN_REFRESH_WAIT_BUDGET_MS = TTL - 1000` |
| `refreshStarted` before HTTP | `markOfflineRefreshDispatchStarted` before `refreshFn` |
| Expired + `refreshStarted` not reclaimable | Unit: `ambiguous_refresh` |
| Stale persist rejected | Ownership + generation; uninstall mid-refresh test |
| No DB TX across Shopify HTTP | Short statements only |
| Ambiguous ≠ blind retry | Claim refuses; needs reauth path preserved |

TTL expiry is **not** treated as proof the external request failed.

---

## 7. Uninstall / redaction / reinstall fencing

| Step | Behaviour |
|---|---|
| Uninstall webhook | `revokeOfflineRefreshLeasesForShop` (tombstone + gen++) **before** Session delete |
| `shop/redact` | Same revoke |
| Active refresh mid-uninstall | CAS/ownership fails; Session not recreated by refresh path |
| Reinstall create | `clearRevokedOfflineRefreshLeaseForInstall` then store; gen++ |
| Prior generation | `findOfflineRefreshLeaseOwnership` fails |

**Not claimed safe solely because rows were deleted** — tombstones + generation are required.

Synthetic staging PG fixtures only; **no** live uninstall/reinstall.

---

## 8. Multi-process / concurrency results (actual)

### Unit / staging PG (`phase13j7e1-token-exchange-race.test.mjs`)

| Scenario | External refresh calls | Outcome |
|---|---|---|
| Refresh then competing exchange store | **1** | Refresh credentials persisted |
| Competing storeSession writers | 0 (no refresh) | Single coherent CAS winner |
| Uninstall mid-refresh | **1** (in-flight) | Persist rejected; Session absent; lease `revoked` |
| Slow TTL + refreshStarted | 0 new claims | `ambiguous_refresh` |
| Flag off prewarm | 0 | no-op |

### Multi-process harness (`phase13j7e-multiprocess-concurrency.cjs`)

| Metric | Result |
|---|---|
| External refresh calls | **1** |
| Rejected | **0** |
| Winners | **1** |
| Adopted peers | ≥1 |
| Wall | ~467 ms |
| Live Shopify rotation | **Not used** |

**Honesty:** these tests cover leased refresh, persistence fencing, and simulated exchange **store** contention. They do **not** claim full coverage of stock SDK HTTP token-exchange under two real Shopify exchanges (would require live token endpoint).

---

## 9. Valid-token query overhead

| Path | Lease touches |
|---|---|
| Valid AT outside refresh window | **0** (unit verified) |
| Prewarm with valid Session | loadSession only; **0** lease claims |
| Flag off | **0** coordinator work |

---

## 10. Changed files

- `app/lib/offline-session-prewarm.server.ts` (**new**)
- `app/shopify.server.ts`
- `app/lib/offline-token-refresh-flag.server.ts`
- `app/lib/offline-token-refresh-lease.server.ts`
- `app/lib/fenced-prisma-session-storage.server.ts`
- `app/lib/gdpr-compliance.server.ts`
- `app/routes/webhooks.app.uninstalled.tsx`
- `tests/security/phase13j7e-offline-refresh-coordinator.test.mjs`
- `tests/security/phase13j7e1-token-exchange-race.test.mjs` (**new**)
- `scripts/staging/phase13j7e-multiprocess-concurrency.cjs`
- Docs: this report + implementation/proposal/checkpoint/gap updates

---

## 11. Full regression (this phase)

| Check | Result |
|---|---|
| Touched-file ESLint | PASS |
| Full-project ESLint | PASS |
| `tsc --noEmit` | PASS |
| `check:i18n` | PASS |
| `check:storefront` | PASS (JS 179934 / upload 5377 / CSS 44157; Liquid **99509**) |
| 7E + 7E.1 security tests | **25/25 PASS** |
| `npm test` | **830/830 PASS** |
| Rust `cargo test` | **7/7 PASS** |
| Multi-process harness | **ok: true**, externalRefreshCalls **1**, adoptedPeers ≥1, wall ~467 ms |
| `react-router build` | PASS |
| `npm run build` (prisma generate --force) | **EPERM** while preview PID 20832 locks query engine DLL (expected; raw-SQL lease path unaffected) |
| New migration | **0** |
| Storefront Δ | **0** |

---

## 12. Authentication production-readiness decision

**LOCAL PARTIAL** — do **not** mark authentication production-ready.

Reason: supported boundaries close the Session-exists refresh↔exchange race; stock SDK offers **no** supported pre-HTTP lease for token exchange on first install / missing Session. Production still requires: migrate, fleet-wide flag enable, monitoring of `ambiguous`/`needs_reauth`, owner acceptance of residual first-install dual-exchange risk.

---

## 13. Remaining release blockers

1. Residual concurrent **first-install** token exchanges (platform / SDK).  
2. Ambiguous refresh windows → merchant reauthorization.  
3. Production migration + coordinated flag rollout not done.  
4. Not exactly-once external token rotation.  
5. Phase 13J.8 / Flow / email / browser E2E still separate.

---

## Feature flag / rollout (unchanged defaults)

- Flag default **off**.  
- Staging: migrate **33/33** → enable on isolated preview only.  
- Missing schema + flag on → fail closed.  
- Mixed fleet: enable only after all instances have 13J.7E.1 build.  
- Rollback: set flag `0`.  
- No production Cron / flag activation in this phase.

**Stop.** Phase 13J.8 not started.
