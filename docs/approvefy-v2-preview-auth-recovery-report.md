# Approvefy V2 — Phase 13J.1 Preview Auth Recovery Report

> **Date:** 2026-12-06  
> **Branch:** `feature/approvefy-v2` (dirty tree preserved; no commit/push/deploy)  
> **Authorized store:** `test-kqnmlfaz.myshopify.com`  
> **App client ID:** `d915bdc3b1b08393f68636970989c5e8`  
> **Config:** `shopify.app.staging-dev.toml` via `scripts/staging/run-shopify-dev-isolated.cjs`  
> **Status:** Partner CLI login **OK** · Isolated preview **RUNNING** (reused; no second process) · Owner OAuth **confirmed** · Offline Session Admin GraphQL **HTTP 200** · Read-only capability + snapshot revision probes **PASS** · **13J.7A:** recurring 401 root-caused (expiring offline AT + raw-token probes); SDK refresh path hardened; see `docs/approvefy-v2-offline-token-lifecycle-report.md`

---

## Evidence classification

| Class | Status |
|---|---|
| Local implementation | Liquid TAE size fix + diagnostic scripts + docs |
| Authenticated development-store read-only verification | **PASS** — shop / plan / scopes / companies / companyLocations / markets / metafield defs / snapshot revision metadata / validations |
| Live end-to-end verification | Not started (Flow runs, Plus lifecycle, CWV, mutations) |
| Production verification | None |

---

## Post-owner OAuth re-verification (same session)

Owner confirmed Preview URL authentication completed. Reused running isolated preview (PID node `20832` / terminal runner still `status: running`). No second `shopify app dev` started.

| Probe | Result |
|---|---|
| Offline Session | 1 row · shop `test-kqnmlfaz.myshopify.com` · `isOnline=false` · `expiredByClock=false` · `expiresIso=2026-12-06T18:26:03.721Z` |
| Admin GraphQL 2026-10 | **HTTP 200** · body keys `data`+`extensions` · `errorMessages=[]` · `authClass=http_ok_check_graphql` |
| Shop identity | name `TEST` · domain `test-kqnmlfaz.myshopify.com` |
| Plan | `Basic` · `shopifyPlus=false` · `partnerDevelopment=true` |
| Customer accounts | `NEW_CUSTOMER_ACCOUNTS` · `loginRequiredAtCheckout=false` |
| Granted scopes (API) | `read/write` companies, customers, validations, themes, online_store_pages, products, app_proxy; `read` locales, markets |
| Companies | HTTP 200 · accessible · `nodeCount=1` |
| Company locations | accessible · `nodeCount=1` |
| Markets | accessible · primary `United States` enabled |
| Customer metafield defs | ok · sample namespace `app--356436377601--approvefy` key `b2b_checkout_grants` type `json` (no values read) |
| App-owned snapshot | present · `schemaVersion=1` · revision present (len 13) · `formId` present · `fieldCount=7` · compareDigest present |
| Merchant-owned snapshot | present · same schema/revision/field metadata · compareDigest present |
| Checkout validations | 1 · title `Approvefy Checkout Protection` · `blockOnFailure=false` |
| Flow triggers (local + preview) | handles stable; preview logged `Extension initialized` ×3; FlowOutbox table OK (`count=0`) |
| Embedded admin | `http://localhost:8099/` and `/app` → **HTTP 200**; afterAuth + repeated `Authenticating admin request` for shop |
| App proxy | Tunnel + prefix `apps` / subpath `customer-approval` configured; unsigned direct hits 403/404 expected; no signed proxy E2E this phase |
| Theme extension | `http://127.0.0.1:9293/` → **HTTP 200**; afterAuth `storefrontReady=true` |

**Not claimed:** Flow UI draft visibility screenshot / run history; Plus B2B lifecycle; customer mapping E2E; signed app-proxy payload success; CWV.

---

## 1. Baseline verification

| Check | Actual |
|---|---|
| Branch | `feature/approvefy-v2` |
| Staging migrations | **32/32** @ `127.0.0.1:55433` / `approvefy_v2_staging` |
| Main JS / upload / CSS | **179934/51041**, **5377/2161**, **44157/8199** (Δ0 vs 13I) |
| Suite | **726/726** (725 + Liquid 100 KB guard) |
| Typecheck / lint / i18n / build | **PASS** / **0/0** / **PASS** / **PASS** |
| Matrix | **26 COMPLETE / 4 PARTIAL** (#5/#15/#18/#30) |

---

## 2. Environment safety

Isolated runner confirmed: staging PG only, local Storage under `_approvefy-v2-staging/storage`, staging-dev TOML, store allowlist `test-kqnmlfaz.myshopify.com`, production env scrubbed. **No production DB/Storage.**

---

## 3. Shopify CLI

| Item | Value |
|---|---|
| Version | **5.2.0** |
| Startup | `node scripts/staging/run-shopify-dev-isolated.cjs --store=test-kqnmlfaz.myshopify.com` |
| Confirmed flags | `--config` / `--store` / `--reset` (help-verified; `--reset` **not** used) |

---

## 4. HTTP 401 root cause (resolved)

Safe diagnose (`scripts/staging/phase13j1-session-diagnose.cjs`) **before** OAuth:

| Finding | Evidence |
|---|---|
| Shop | `test-kqnmlfaz.myshopify.com` (correct) |
| Session | Offline, id prefix `offline_test…` |
| Token | Present `shpat_` (length only logged) |
| `expires` field | Past relative to probe time |
| Live Admin | **HTTP 401** |
| Shopify message | `Invalid API key or access token (unrecognized login or wrong password)` |
| Class | **`authentication_failure`** (not HTTP 403 scope denial) |

**Root cause:** Invalid/revoked offline access token in isolated staging `Session`. CLI scope auto-grant does **not** refresh Prisma offline Session by itself.

**Resolution:** Owner opened Preview URL → app requested offline access token (`expiringOfflineAccessTokens` true) → new offline Session created → afterAuth ran. Post-OAuth diagnose: **HTTP 200**, `authClass: http_ok_check_graphql`, `errorMessages: []`. New `expiresIso` observed at `2026-12-06T18:26:03.721Z` (expiring offline token lifecycle).

Tokens / secrets were never printed.

---

## 5–6. Session recovery & preview restart

| Step | Result |
|---|---|
| Partner device-code login | **Success** (`✔ Logged in.`) — code `JGRT-KZMB` used |
| First preview attempt | **Failed**: Theme app extension Liquid **> 100 KB** (103976 bytes) |
| Liquid shrink fix | Generated phone options + comment trimming → **99333 bytes** (~3 KB headroom) |
| Second preview start | **Success** — `✅ Ready, watching for changes in your app` |
| Owner OAuth via Preview URL | **Success** — `Creating new session` + `Running afterAuth hook` |
| Duplicate processes | Avoided |

### Active preview evidence

| Item | Value |
|---|---|
| Process | Running (isolated runner; Ready + Updated) |
| Org / App / Store | XLOXI PVT LTD / Approvefy / `test-kqnmlfaz.myshopify.com` |
| Preview URL | `https://admin.shopify.com/store/test-kqnmlfaz/apps/d915bdc3b1b08393f68636970989c5e8?dev-console=show` |
| Local app | `http://localhost:8099/` |
| Theme extension preview | `http://127.0.0.1:9293` |
| Tunnel / app proxy | `https://collect-count-fold-lightweight.trycloudflare.com` (+ `/api`) |
| GraphiQL | `http://localhost:3457/graphiql` (local CLI key; do not share) |
| Dev preview updates | `✅ Updated dev preview on test-kqnmlfaz.myshopify.com` (confirmed) |

### Feature flags (isolated)

| Flag | Value |
|---|---|
| Durable rate limit | On (`1`) — staging only |
| Analytics collection | On (`1`) — staging only |
| Direct upload | Off (default) |
| Local Storage | Set |
| FlowOutbox Cron | Not enabled |
| Outbound email | Suppressed |

### AfterAuth / AppInstall notes (non-fatal)

| Event | Classification |
|---|---|
| `[AppInstall] checkout guard metafield/theme sync failed: GraphqlQueryError: syntax error, unexpected end of file` | **Root-caused in Phase 13J.2** — same-line `#graphql` commented out the owner-id query (empty document). Fixed; see `docs/approvefy-v2-appinstall-checkout-guard-fix-report.md`. |
| `themeFilesUpsert` Access denied (`write_themes` exemption) | **Expected** on many apps; storefront setup still reported `storefrontReady: true` via existing page/template path |
| Storefront setup | `registrationPageExists: true`, `registrationFormOnTemplate: true`, `pagePath: '/pages/customer-registration'` |

---

## 7. Admin GraphQL authentication result

| Check | Result |
|---|---|
| Diagnose HTTP | **200** |
| GraphQL errors | None on shop identity probe |
| Shop name | `TEST` |
| Domain | `test-kqnmlfaz.myshopify.com` |
| API version used | **2026-10** (response header + client) |

---

## 8–12. Development-store capability matrix (read-only)

Source: `scripts/staging/phase13j1-capability-readonly.cjs` after OAuth.

### Shop / plan

| Field | Value |
|---|---|
| `plan.publicDisplayName` | **Basic** |
| `plan.shopifyPlus` | **false** |
| `plan.partnerDevelopment` | **true** |
| Customer accounts | `NEW_CUSTOMER_ACCOUNTS` |
| `loginRequiredAtCheckout` | false |

### Granted scopes (from Admin API)

`read_companies`, `read_customers`, `read_locales`, `read_markets`, `read_online_store_pages`, `read_themes`, `read_validations`, `write_app_proxy`, `write_companies`, `write_customers`, `write_online_store_pages`, `write_products`, `write_themes`, `write_validations`, `read_app_proxy`, `read_products`

Session CSV (write-oriented) matches expected staging grant pattern.

### B2B

| Check | Result |
|---|---|
| Companies query HTTP | **200** |
| Accessible | **true** |
| Errors | None |
| `nodeCount` | **1** (existing company node; no create) |
| Plus plan | **No** — Basic partner development |

**#18 remains PARTIAL** — companies query works on this partner-dev store, but Shopify Plus B2B lifecycle / location end-to-end is **not** verified and plan is not Plus.

### Metafield definitions / snapshot

| Check | Result |
|---|---|
| Customer metafield defs probe | **ok** (sample count 1) |
| Sample (metadata only) | namespace `app--356436377601--approvefy`, key `b2b_checkout_grants`, type `json` — **no customer values read** |
| App-owned snapshot slot | **present** (`json`, compareDigest present) |
| Merchant-owned snapshot slot | **present** (`json`, compareDigest present) |

Definition / slot availability ≠ live customer mapping E2E.

### Checkout validation

| Check | Result |
|---|---|
| Validations list | **ok** |
| Count | **1** |
| Errors | None |

Does **not** mean validation is activated or checkout policy E2E-tested. No activation / mutation performed.

### Flow readiness

| Item | Status |
|---|---|
| Trigger handles | Stable locally: `approvefy-registration-submitted` / `-approved` / `-rejected` |
| FlowOutbox | Intact locally; Cron not enabled in isolated preview |
| Draft visibility in Flow UI | Owner must open Flow → Create workflow while preview runs |
| Live `flowTriggerReceive` / run history | **Not executed** |

**#15 remains PARTIAL** without run-history evidence.

---

## 13. Checkout validation readiness

| Item | Status |
|---|---|
| Scopes | `read_validations` / `write_validations` granted |
| Existing validation resource | 1 readable |
| Activation / rule change | **Not done** |
| Owner steps | Use existing checkout policy checklist in owner live verification doc |

---

## 14. Application health (observed)

| Signal | Evidence |
|---|---|
| Preview Ready | Yes |
| Embedded admin auth path | Offline token refresh + afterAuth |
| Storefront page path | `/pages/customer-registration` ready |
| Isolated DB | Staging session write succeeded |
| Local Storage | Unchanged isolated path |
| App proxy tunnel | Cloudflare tunnel URL active |

No real registrations, emails, or Flow executions performed.

---

## 15. Owner authentication handoff

**Completed** for this recovery: Preview URL OAuth refreshed the offline Session.

If auth regresses again (expiring offline token):

1. Keep single isolated preview process running.  
2. Open Preview URL above.  
3. Accept install / scope update if prompted.  
4. Re-run diagnose + capability scripts.  
5. Do not paste tokens into chat.

---

## 16. Confirmed local fix (preview blocker)

**Defect:** Theme app extension Liquid total **103976** bytes (> Shopify enforced **100 KB**).

**Minimal fix:** Compact phone Liquid + comment trimming → **99333** bytes; regression test in `phase13j-shopify-integration-compat.test.mjs`.

Storefront JS/CSS **unchanged**.

---

## 17. Changed files

- `scripts/generate-phone-country-liquid.mjs`  
- `extensions/registration-form/snippets/approvefy-phone-country-options.liquid` (generated)  
- `extensions/registration-form/snippets/approvefy-phone-dial.liquid` (generated)  
- `extensions/registration-form/snippets/registration-form-embed.liquid`  
- `extensions/registration-form/snippets/approvefy-storefront-form.liquid`  
- `extensions/registration-form/snippets/approvefy-storefront-form-fields.liquid`  
- `extensions/registration-form/blocks/app-embed.liquid`  
- `extensions/registration-form/blocks/registration-form.liquid`  
- `tests/security/phase12-phone-country-selector.test.mjs`  
- `tests/security/phase13j-shopify-integration-compat.test.mjs`  
- `scripts/staging/phase13j1-session-diagnose.cjs`  
- `scripts/staging/phase13j1-capability-readonly.cjs`  
- Docs: this report + integration / checklist / checkpoint / gap / flow live verification  

---

## 18. Verification results

| Check | Result |
|---|---|
| Typecheck | PASS |
| Lint | 0 errors / 0 warnings |
| i18n | PASS |
| Storefront check | PASS |
| Build | PASS |
| Tests | **726/726** |
| Migrations | 32/32 unchanged |
| Liquid total | **99333** bytes (≤ 102400) |
| Admin GraphQL (post-OAuth) | **HTTP 200** + shop identity |
| Capability probe | **ok: true** |

---

## Remaining blockers

1. ~~AppInstall checkout-guard GraphQL syntax error~~ **FIXED in 13J.2** (same-line `#graphql` comment).  
2. ~~`checkout_guard` metafields absent~~ **Synced in 13J.5**; both present as of 13J.7A fixture run.  
3. **themeFilesUpsert** exemption denial (expected; page path still ready).  
4. Flow draft UI confirmation + run-history (#15).  
5. Plus B2B lifecycle (#18) — Basic partner-dev store.  
6. CWV / first-paint (#30); safePattern (#5).  
7. Prior production blockers unchanged.  
8. Live mutations still require **separate explicit owner authorization** (T2–T4 synthetic create was authorized and completed in 13J.7A).  
9. ~~Recurring offline Session HTTP 401 on raw-token probes~~ **Root-caused + mitigated in 13J.7A** — use SDK / preview proxy; see offline-token lifecycle report.

## Feature-gap matrix

**26 COMPLETE / 4 PARTIAL / 0 MISSING / 0 BROKEN** — post-OAuth read-only verification does **not** promote #5/#15/#18/#30 to COMPLETE.

---

## Phase 13J.7A addendum (offline token lifecycle)

| Item | Result |
|---|---|
| Reused preview | `PID=20832` (no second process) |
| Post-reauth GraphQL | **HTTP 200** (direct + SDK proxy) |
| Refresh token metadata | Present · ~90d expiry · value never printed |
| Root cause | Expected 60m expiring offline AT + diagnostic/raw `Session.accessToken` bypass of SDK refresh |
| App fix | `offline-admin.server.ts` + `getOfflineAccessTokenForShop` / storefront tags use SDK |
| Staging fix | `scripts/staging/lib/offline-admin-graphql.cjs` + `api.dev.offline-admin-graphql` |
| Full report | `docs/approvefy-v2-offline-token-lifecycle-report.md` |
