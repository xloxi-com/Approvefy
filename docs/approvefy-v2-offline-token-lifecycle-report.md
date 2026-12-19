# Approvefy V2 — Phase 13J.7A Offline Token Lifecycle & Durable Authentication Recovery

> **Date:** 2026-12-07  
> **Branch:** `feature/approvefy-v2` (dirty tree preserved; no commit/push/deploy)  
> **Authorized store:** `test-kqnmlfaz.myshopify.com`  
> **App client ID:** `d915bdc3b1b08393f68636970989c5e8`  
> **Preview:** reused `PID=20832` (Shopify CLI child `5948`) — no second preview  
> **Status:** Auth recovered · Root cause confirmed · Minimal SDK-aligned fix landed · T2/T3/T4 fixtures created · **13J.7B:** diagnostic proxy hardened · **13J.7E:** distributed refresh coordinator on staging (flag default off) · See `docs/approvefy-v2-distributed-token-refresh-implementation-report.md`

---

## 1. Confirmed authentication recovery

| Check | Result |
|---|---|
| App identity | `d915bdc3b1b08393f68636970989c5e8` / staging-dev TOML |
| Store | `test-kqnmlfaz.myshopify.com` |
| Offline Session | Present · `isOnline=false` · id prefix `offline_test` |
| Access token expiry | `expiresIso≈2026-12-06T21:22:08.471Z` · `expiredByClock=false` at recovery |
| Refresh token | Present (length-only logged) · refresh expiry ≈ +90 days · not expired |
| Admin GraphQL 2026-10 | **HTTP 200** via direct Session token **and** SDK preview proxy |
| Shop identity read-back | name `TEST` · domain `test-kqnmlfaz.myshopify.com` |
| Staging PostgreSQL | `127.0.0.1:55433/approvefy_v2_staging` |
| Local Storage | `_approvefy-v2-staging/storage` |
| Tokens printed | **Never** |

---

## 2. Recurring expiration root cause

**Primary cause (expected platform behaviour):**  
`shopify.server.ts` enables `future.expiringOfflineAccessTokens: true`. Official Shopify docs: offline access tokens expire in **~60 minutes** (`expires_in=3600`) and ship with a **refresh token (~90 days)** that rotates on each refresh.

**Why diagnostics kept failing with HTTP 401:**  
Staging Admin probes (`phase13j1-session-diagnose`, earlier fixture attempts) read raw `Session.accessToken` from Prisma and called Admin GraphQL directly. That path **bypasses** the Shopify app SDK refresh implemented by `authenticate.admin` / `unauthenticated.admin` → `ensureOfflineTokenIsNotExpired` (refresh when expired or within 5 minutes of expiry, then `sessionStorage.storeSession`).

**Secondary application defect (production-relevant):**  
`getOfflineAccessTokenForShop` previously selected raw `Session.accessToken` and cached it for 60s under the outdated assumption that offline tokens only change on reinstall. With expiring offline tokens enabled, that path can hand callers an expired token for REST/raw Admin calls (storefront tag fallback, registration page offline token, customers index fallback).

**Not the cause:** missing Prisma refresh columns; missing SDK flag; wrong shop; revoked app (refresh token still present after owner OAuth); scheduled refresh polling absence.

---

## 3. Official Shopify documentation reviewed

| Topic | Source |
|---|---|
| Access token lifetimes (1h offline AT / 90d refresh) | https://shopify.dev/docs/apps/build/authentication-authorization/access-tokens |
| Migrate / enable expiring offline tokens + template auto-refresh | https://shopify.dev/docs/apps/build/authentication-authorization/migrate-to-expiring-offline-access-tokens |
| Use expiring offline access tokens (required for public apps) | https://shopify.dev/docs/apps/build/security/credentials-and-data/use-expiring-offline-access-tokens |
| Token exchange + store refresh fields | https://shopify.dev/docs/apps/build/authentication-authorization/implement-token-exchange |
| Refresh grant + rotation behaviour | https://shopify.dev/docs/apps/build/authentication-authorization/access-tokens (Token refresh) |
| Standalone refresh request shape | https://shopify.dev/docs/apps/build/authentication-authorization/authenticate-standalone-apps |
| Changelog: offline tokens support expiry (2025-12-10) | https://shopify.dev/changelog/posts/offline-access-tokens-now-support-expiry-and-refresh |

---

## 4. Installed SDK capabilities

| Package | Resolved version | Capability used |
|---|---|---|
| `@shopify/shopify-app-react-router` | **2.1.0** | `future.expiringOfflineAccessTokens`; `authenticate.admin`; `unauthenticated.admin`; `ensureOfflineTokenIsNotExpired` |
| `@shopify/shopify-api` | **14.0.1** | `api.auth.refreshToken` |
| `@shopify/shopify-app-session-storage-prisma` | **10.0.1** | Persists `refreshToken` + `refreshTokenExpires` |

SDK refreshes offline sessions automatically when callers use the official admin contexts. No custom OAuth endpoints were added for production.

---

## 5. Session storage compatibility

Prisma `Session` already includes:

- `accessToken`, `expires`, `isOnline`, `shop`
- `refreshToken`, `refreshTokenExpires`
- indexes on `(shop, isOnline, expires)` / `(shop, expires)`

`PrismaSessionStorage` maps refresh fields bidirectionally. **No migration required.** Tenant isolation remains shop-scoped Session rows + existing allowlists.

---

## 6. Current automatic refresh support

| Surface | Before 13J.7A | After 13J.7A |
|---|---|---|
| Embedded admin (`authenticate.admin`) | SDK refresh | Unchanged (correct) |
| FlowOutbox / Flow triggers (`unauthenticated.admin`) | SDK refresh | Unchanged (correct) |
| `getOfflineAccessTokenForShop` | Raw DB token | Delegates to `getValidOfflineAccessTokenForShop` → `unauthenticated.admin` |
| Storefront customer tags fallback | Raw token HTTP | `getOfflineAdminForShop().admin.graphql` |
| Staging diagnostics / fixtures | Raw token | Prefer `/api/dev/offline-admin-graphql` **named read-only operations** (SDK) or refresh-aware helper — arbitrary GraphQL forwarding removed in 13J.7B |

No scheduled refresh polling was introduced.

---

## 7. Confirmed defects and local corrections

| Defect | Correction |
|---|---|
| Raw offline token reads ignore expiry | `app/lib/offline-admin.server.ts` — per-shop coalesced `unauthenticated.admin` + bounded 401 retry helper |
| `getOfflineAccessTokenForShop` stale assumption | Delegates to SDK-backed helper |
| Storefront tags raw token path | Uses offline Admin GraphQL client |
| Staging scripts bypass refresh | `scripts/staging/lib/offline-admin-graphql.cjs` + local-only `api.dev.offline-admin-graphql` proxy (recovery bearer + shop allowlist) |
| Concurrent refresh / stale overwrite (scripts) | Per-shop lock + `updateMany` conditioned on prior `refreshToken` |

**Not changed:** production secrets, Cron, checkout policy, migrations, dependencies.

---

## 8. Production authentication risk assessment

| Risk | Assessment |
|---|---|
| Embedded admin / webhooks using SDK auth | **Low** — template refresh already active |
| Background FlowOutbox | **Low** — already `unauthenticated.admin` |
| Paths that previously used raw `getOfflineAccessTokenForShop` | **Was elevated** under expiring tokens; **mitigated** by 13J.7A |
| Same architecture in production with `expiringOfflineAccessTokens: true` | Correct **if** all Admin clients go through SDK helpers; raw Session.token probes will still 401 hourly |
| Refresh token expiry (~90d without use) | Dormant shops need a successful refresh or re-OAuth before refresh expiry |

---

## 9. Regression tests

`tests/security/phase13j7a-offline-token-lifecycle.test.mjs` — **19/19 PASS** (mocked):

- Valid / expired / near-expiry classification
- Refresh persistence contracts + Prisma fields
- Concurrent refresh lock
- Stale overwrite protection
- 401 vs 403 handling contracts
- Credential redaction
- Shop isolation
- SDK source contracts

Full suite: **778/778 PASS** (759 prior + 19 new). Rust Checkout Function: **7/7 PASS**.

---

## 10. Synthetic fixture creation (authorized T2/T3/T4)

Executed via SDK preview proxy after auth HTTP 200. PCD restriction: Customer `email` field cannot be **read** by this app; fixtures identified by QA name + tags; planned emails written on create and stored in note where possible.

| ID | Action | Customer id suffix | Tags (read-back) | `status:approved` |
|---|---|---|---|---|
| T2 | reused | `10189888454703` | `approvefy-qa:pending`, `status:pending` | no |
| T3 | created | `10189890551855` | `approvefy-qa:rejected` | no |
| T4 | created | `10189890584623` | `approvefy-qa:approved`, `status:approved` | yes |

| Side effect | Result |
|---|---|
| FlowOutbox | **0 → 0** |
| checkout_guard metafields | Both present (app `$app:approvefy` + merchant `approvefy`) |
| OTP / invite emails | Not sent by GraphQL `customerCreate` path used |
| Real non-QA customers | Not modified |

**Not claimed:** browser checkout enforcement; OTP login success.

---

## 11. Remaining OTP and browser verification

- Owner-controlled mailbox still required for New Customer Accounts OTP login of T2/T3/T4.
- Guest T1 browser checks remain owner-gated.
- Theme Editor / storefront popup / Function intercept still need owner browser evidence.

---

## 12. Remaining production blockers (unchanged class)

- Feature matrix **#5 / #15 / #18 / #30 PARTIAL**
- Remote Supabase E2E / production Storage containment
- Plus B2B live lifecycle
- Owner browser CWV / checkout E2E proof
- No production deploy from this branch

Preserved: migrations **32/32**, Liquid **99509/102400**, storefront JS/CSS sizes unchanged, checkout policy revision **8**, `legacy_tag`, `blockOnFailure=false`, both checkout_guard metafields.
