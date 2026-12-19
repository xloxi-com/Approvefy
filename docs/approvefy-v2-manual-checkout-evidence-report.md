# Approvefy V2 — Phase 13J.7F Manual Checkout Evidence Package

> **Date:** 2026-12-07  
> **Branch:** `feature/approvefy-v2` (dirty tree preserved; no commit/push/deploy)  
> **Store:** `test-kqnmlfaz.myshopify.com`  
> **Auth checkpoint:** **LOCAL PARTIAL** (frozen from 13J.7E.1)  
> **Status:** Manual verification package ready · browser scenarios **NOT_TESTED** until owner evidence · **no** OTP/email mutations this phase

---

## 1. Authentication checkpoint freeze

| Item | Status |
|---|---|
| Classification | **LOCAL PARTIAL** |
| Source | `docs/approvefy-v2-token-exchange-race-finalization-report.md` |
| Speculative auth refactoring | **Stopped** |
| Custom OAuth / SDK monkey-patch | **Not implemented** |
| New migration / dependency | **0** |
| Coordinator flag | `APPROVEFY_OFFLINE_REFRESH_COORDINATOR` default **off** |

### Preserved implementation surface

- SDK-backed embedded authentication (`shopify.authenticate.admin`)
- Distributed `OfflineTokenRefreshLease` + `FencedPrismaSessionStorage`
- Session refreshToken CAS persistence
- Existing-session prewarm before `authenticate.admin`
- Ambiguous refresh → merchant reauthorization (no blind RT reuse)
- Uninstall / shop-redact lease **revoke** tombstones + generation bump
- Development-only GraphQL proxy named-operation restrictions

### Explicit production release blocker (auth)

Residual **first-install / missing-Session** concurrent token-exchange race: stock SDK performs exchange HTTP before `storeSession` with no supported pre-HTTP lease hook.

---

## 2. Preview & environment (read-only)

| Check | Result |
|---|---|
| Branch | `feature/approvefy-v2` |
| App (staging-dev) | client `d915bdc3…` · name Approvefy · `shopify.app.staging-dev.toml` |
| Store | `test-kqnmlfaz.myshopify.com` |
| Admin GraphQL | **HTTP 200** via refresh-aware `preview_sdk_proxy` |
| Staging PG | `approvefy_v2_staging@127.0.0.1:55433` · migrations **33** |
| Local Storage | `_approvefy-v2-staging/storage` present |
| Preview root PID | **20832** (`run-shopify-dev-isolated.cjs --store=test-kqnmlfaz…`) |
| Shopify CLI child | PID **5948** (`shopify app dev --config=staging-dev`) |
| React Router child | PID **7188** (`@react-router/dev … dev`) |
| Duplicate isolated preview | **None** (1 × `run-shopify-dev-isolated`) |
| Production resources | **Not accessed** |
| Credentials printed | **No** |

---

## 3. Full npm build blocker (accurate)

| Signal | Detail |
|---|---|
| `npx react-router build` | **PASS** (13J.7E.1) — **not** sufficient for `npm run build` |
| `npm run build` | Runs `prisma-generate-safe.cjs --force && react-router build` |
| Failure | `EPERM: rename … query_engine-windows.dll.node.tmp* → query_engine-windows.dll.node` |
| Locked file | `node_modules/.prisma/client/query_engine-windows.dll.node` (21,182,976 bytes) |
| Soft reuse | **Refused** — generated client schema SHA ≠ current `prisma/schema.prisma` (lease model from 13J.7E) |
| Owning process class | Healthy preview tree (**20832** → **5948** → **7188**). `handle.exe` unavailable; Windows rename fails while Node holds the DLL. **Do not kill preview for this phase.** |

### Deferred safe full-build procedure (final release audit only)

1. Confirm no unpaid owner browser session depends on the live preview.  
2. Stop **only** the isolated preview tree rooted at PID 20832 (or equivalent `run-shopify-dev-isolated` process) — do **not** start a second preview.  
3. From repo root: `npm run build`.  
4. Confirm Prisma generate succeeds, then React Router build.  
5. Restart: `node scripts/staging/run-shopify-dev-isolated.cjs --store=test-kqnmlfaz.myshopify.com`.  
6. Re-verify Admin GraphQL HTTP 200.

No tracked-source changes required for the build itself. **Deferred** — not executed in 13J.7F.

---

## 4. Checkout policy read-back (unchanged)

Probe: `scripts/staging/phase13j7b-fixture-and-policy-readonly.cjs` (2026-12-07).

| Field | Value |
|---|---|
| mode | `legacy_tag` |
| configRevision | **8** |
| Validation enabled | **true** |
| requireAuthentication | **true** |
| blockOnFailure | **false** |
| Validation resources | **1** — `Approvefy Checkout Protection` (id suffix `172130351`) |
| Function | `Approvefy B2B Checkout Validation` |
| App `checkout_guard` | Present · hash `fd12211228758da2` |
| Merchant `checkout_guard` | Present · matching hash |
| Authoritative approved tag | `status:approved` |
| Experience mode (local) | `popup` |
| Sync performed | **No** |

---

## 5. Fixture verification (existing only)

| ID | Customer id suffix | Tags (live) | Has `status:approved` | Duplicates | Result |
|---|---|---|---|---|---|
| T2 pending | `…54703` (`10189888454703`) | `approvefy-qa:pending`, `status:pending` | no | 0 | **PASS** |
| T3 rejected | `…51855` (`10189890551855`) | `approvefy-qa:rejected`, `status:pending` | no | 0 | **PASS** |
| T4 approved | `…84623` (`10189890584623`) | `approvefy-qa:approved`, `status:approved`, `status:pending` | **yes** | 0 | **PASS** |

No customer create/update/delete. No email mutation. No OTP. FlowOutbox **0**.

---

## 6. Owner manual browser instructions

**Storefront:** `https://test-kqnmlfaz.myshopify.com`  
**Keep preview running.** Prefer a clean / incognito window. **Stop before payment. No paid orders.**

Distinguish:

- **Storefront interception** = Approvefy popup / redirect (Liquid + `guest-checkout-guard.js`).  
- **Function enforcement** = Shopify Checkout validation error from `Approvefy B2B Checkout Validation` at CheckoutInteraction / CheckoutCompletion.

With `blockOnFailure=false`, soft pass applies only if the Function **fails to execute** (crash/timeout). Returned validation errors still block.

### Guest scenarios (no OTP)

#### M1 — Guest cart checkout

| | |
|---|---|
| Start | Logged out · empty or product cart |
| Path | Product → Add to cart → Cart → Checkout |
| Expected storefront | Popup/redirect toward registration |
| Expected Function | Block if checkout interaction/completion reached without approved tag |
| OTP | No |
| Screenshots | Popup/redirect UI + URL; if checkout opens, validation error (if shown) |
| Function observed? | Yes only if checkout steps reached and error attributed to Validation Function |

#### M2 — Guest direct checkout

| | |
|---|---|
| Start | Logged out |
| Path | Navigate to `/checkout` (or cart checkout URL) while guest |
| Expected storefront | Intercept may be partial (direct URL can skip early UX) |
| Expected Function | **Authoritative** block at interaction/completion |
| OTP | No |
| Screenshots | URL bar + any popup + Function error if present |
| Function observed? | Primary evidence path for this scenario |

#### M3 — Guest Buy Now

| | |
|---|---|
| Start | Logged out · product page |
| Path | Buy Now / accelerated checkout control |
| Expected storefront | Intercept if selectors fire; express paths may open before UX |
| Expected Function | Block when checkout journey starts |
| OTP | No |
| Screenshots | Buy Now surface + outcome |
| Function observed? | Prefer Function evidence if UX skipped |

#### M4 — Theme Editor exclusion

| | |
|---|---|
| Start | Online Store → Themes → Customize |
| Path | Open Theme Editor preview of a cart/product template with embed on |
| Expected | Guard **excluded** (`Shopify.designMode`) — editor not blocked by popup |
| Expected Function | N/A in editor |
| OTP | No |
| Screenshots | Theme Editor cart/checkout controls usable |
| Function observed? | No (N/A) |

#### M5 — Desktop registration form

| | |
|---|---|
| Start | Logged out desktop browser |
| Path | `https://test-kqnmlfaz.myshopify.com/en/pages/customer-registration` — hard refresh |
| Expected | Liquid-first form with correct styling; **no** visible honeypot “Company website”; stable phone face; no post-JS layout jump |
| OTP | No (unless testing account create separately — **not** required for this matrix cell) |
| Screenshots | Immediate first paint (before/without waiting for JS) + after settle |
| Function observed? | No |
| Status | **FAIL** observed pre-fix; code fix shipped — owner re-verify before PASS |

#### M6 — Mobile registration form

| | |
|---|---|
| Start | Mobile viewport / device |
| Path | Same registration surface as M5 |
| Expected | Usable layout; no desktop-only breakage |
| OTP | No |
| Screenshots | Mobile form viewport |
| Function observed? | No |

### Authenticated scenarios (OTP required — **BLOCKED** until owner email authorization)

T2/T3/T4 currently use non-deliverable `@example.com` emails. Customer Accounts OTP needs an **owner-controlled** mailbox. Email mutation + OTP delivery require **separate explicit authorization** (not granted in 13J.7F).

After authorized email update + OTP login:

#### M7 — Pending customer checkout (T2 …54703)

| | |
|---|---|
| Start | Logged in as T2 · has cart or product |
| Path | Cart checkout **and** direct `/checkout` **and** Buy Now (three passes) |
| Expected storefront | Intercept / pending messaging (popup path) |
| Expected Function | **Block** (no `status:approved`) |
| OTP | **Yes** (after authorized email) |
| Screenshots | Each path: UX + Function error if shown |
| Function observed? | Required for PASS |

#### M8 — Rejected customer checkout (T3 …51855)

| | |
|---|---|
| Start | Logged in as T3 |
| Path | Cart / direct / Buy Now |
| Expected storefront | Intercept |
| Expected Function | **Block** |
| OTP | **Yes** |
| Screenshots | Each path |
| Function observed? | Required for PASS |

#### M9 — Approved customer checkout (T4 …84623)

| | |
|---|---|
| Start | Logged in as T4 (`status:approved` present) |
| Path | Cart / direct / Buy Now |
| Expected storefront | Allow (no Approvefy block popup) |
| Expected Function | **Allow** |
| OTP | **Yes** |
| Screenshots | Unblocked checkout progress **stop before payment** |
| Function observed? | Confirm absence of Approvefy validation error |

---

## 7. Evidence matrix

| Test ID | Customer state | Expected result | Actual result | Storefront intercept | Function enforcement | Screenshot | Status |
|---|---|---|---|---|---|---|---|
| M1 | Guest · cart checkout | Intercept; Function block if reached | — | — | — | — | **NOT_TESTED** |
| M2 | Guest · direct `/checkout` | Function authoritative block | — | — | — | — | **NOT_TESTED** |
| M3 | Guest · Buy Now | Intercept and/or Function block | — | — | — | — | **NOT_TESTED** |
| M4 | Theme Editor | Guard excluded | — | — | N/A | — | **NOT_TESTED** |
| M5 | Desktop registration | Form usable; no honeypot/layout flash | First-paint defect observed (honeypot “Company website” + incomplete style before JS) | N/A | N/A | Owner observation 2026-12-07 | **FAIL** — fix + CSS/Liquid opt shipped (`docs/approvefy-v2-registration-first-paint-fix-report.md`); hard-refresh re-verify still required |
| M6 | Mobile registration | Form usable | — | N/A | N/A | — | **NOT_TESTED** |
| M7 | T2 pending `…54703` | Block (UX + Function) | — | — | — | — | **BLOCKED** (OTP/email auth) |
| M8 | T3 rejected `…51855` | Block (UX + Function) | — | — | — | — | **BLOCKED** (OTP/email auth) |
| M9 | T4 approved `…84623` | Allow (UX + Function) | — | — | — | — | **BLOCKED** (OTP/email auth) |

**Update rule:** only change Actual / evidence / Status when the owner supplies real browser results. Do not fabricate screenshots or PASS claims.

---

## 8. Remaining owner actions (this track)

1. Run M1–M6 manually; return screenshots + short notes (storefront vs Function).  
2. Separately authorize owner-controlled emails for T2/T3/T4 + OTP delivery if M7–M9 are required.  
3. Do **not** place paid orders.  
4. Defer full `npm run build` until preview can be stopped (procedure in §3).  
5. Do not enable `APPROVEFY_OFFLINE_REFRESH_COORDINATOR` in production.  
6. Await separate authorization before Phase 13J.8 / Flow activation / other live mutations.

---

## 9. Related documents

- Auth freeze: `docs/approvefy-v2-token-exchange-race-finalization-report.md`  
- Refresh impl: `docs/approvefy-v2-distributed-token-refresh-implementation-report.md`  
- Integrity: `docs/approvefy-v2-final-auth-integrity-report.md`  
- Fixtures: `docs/approvefy-v2-checkout-e2e-test-fixtures-report.md`  
- Enforcement contract: `docs/approvefy-v2-checkout-enforcement-verification-report.md`  
- Checkpoint: `docs/approvefy-v2-checkpoint.md`
