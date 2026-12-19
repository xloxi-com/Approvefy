# Approvefy V2 — Phase 13J.4 Checkout Guard Save Routing & Metafield Synchronization Recovery

> **Date:** 2026-12-07  
> **Branch:** `feature/approvefy-v2` (dirty tree preserved; no commit/push/deploy)  
> **Authorized store:** `test-kqnmlfaz.myshopify.com`  
> **Status:** Root cause **CONFIRMED** · Local recovery **IMPLEMENTED** · Live Option B sync **EXECUTED 2026-12-07** · dual read-back **PASS** (see `docs/approvefy-v2-checkout-guard-live-sync-report.md`)

---

## 1. Settings Save routing diagnosis (evidence)

| Probe | Result |
|---|---|
| Active preview | Single process `PID=20832` via `run-shopify-dev-isolated.cjs` — no duplicate |
| App client_id | `d915bdc3b1b08393f68636970989c5e8` |
| Preview URL | `https://admin.shopify.com/store/test-kqnmlfaz/apps/d915bdc3b1b08393f68636970989c5e8?dev-console=show` |
| Tunnel | `https://collect-count-fold-lightweight.trycloudflare.com` |
| Local | `http://localhost:8099/` |
| Staging DB | `approvefy_v2_staging` @ `127.0.0.1:55433` |
| Admin GraphQL | HTTP **200** (read-only probes) |
| `AppSettings.updatedAt` | **`2026-12-05T23:24:19.781Z`** (frozen; ~21h stale at probe time) |
| Preview Settings logs | **Zero** `[Settings]` / post-fix `[CheckoutGuard]` lines |
| Historical sync failures | Only `[AppInstall] … unexpected end of file` (pre-13J.2) |

### Checkout Protection Save path (code)

1. UI `CheckoutProtectionSection` → `fetcher.submit` with `intent=syncCheckoutValidation` (dedicated button; **not** gated by App Save Bar dirty-state).  
2. Action runs `syncCheckoutValidationConfiguration` (Validation Function + revision) **then** upserts experience CAS **then** `syncCheckoutGuardMetafield`.  
3. Success toast previously keyed only on Validation `res.ok`, while guard metafield failures were `.catch`-swallowed.

### What the previous “Save” was **not**

| Hypothesis | Verdict |
|---|---|
| Never submitted to **this** isolated preview | **Supported** — staging `updatedAt` unchanged; no Settings action logs |
| Blocked solely because settings unchanged | **Rejected** — Checkout Protection Save is always clickable (no dirty gate) |
| Auth failure on this instance | **Unsupported for a completed Save** — a successful `syncCheckoutValidation` always upserts AppSettings (bumps `updatedAt`) |
| Failed before metafield sync after DB write | **Unsupported** — DB write would still bump `updatedAt` |
| Reached a different application instance / host | **Plausible** if Admin was opened outside the running Preview URL / tunnel |
| UI “saved” without this preview receiving POST | **Plausible** if a different embed host answered, or Save was not actually clicked |

**Confirmed routing root cause:** No `syncCheckoutValidation` (and no other Settings POST that upserts CAS) reached this isolated preview’s staging database after the 13J.2 GraphQL fix. Historical AppInstall EOF prevented the only earlier write path from creating values. Opening Settings alone *can* fire a loader best-effort sync, but no successful post-fix sync evidence exists for this instance.

---

## 2. Confirmed secondary defects (fixed locally)

1. **Silent guard-sync failure:** Validation Save could toast success while `checkout_guard` metafields remained absent.  
2. **No idempotent repair without policy change:** Merchants had to re-Save Checkout Protection (which also increments Validation `configRevision`) to republish Liquid metafields.  
3. **Insufficient diagnostics:** Sync returned `void`; failures lacked correlation IDs / structured status.

---

## 3. Local corrections (no live Shopify writes)

| Change | Purpose |
|---|---|
| `syncCheckoutGuardMetafield` → structured `CheckoutGuardSyncResult` + sanitized logs | Track correlationId, shop, source, GraphQL/userErrors, owners written |
| Settings intent `resyncCheckoutGuardMetafields` | Idempotent Liquid metafield republish; **does not** change mode / tags / `blockOnFailure` / revision |
| `syncCheckoutValidation` returns `checkoutGuardSync` | UI shows warning when Validation ok but guard sync incomplete |
| Checkout Protection **Resync storefront guard** button | Explicit repair without toggling protection |
| AppInstall / loader / main Save source tags | Distinguish sync origins in logs |

**Unchanged:** protection mode, approval rules, `blockOnFailure`, Validation Function config, migrations, dependencies, storefront request surface, Liquid size.

---

## 4. Metafield contract (verified)

| Item | Value |
|---|---|
| App-owned | namespace `$app:approvefy` · key `checkout_guard` · owner `AppInstallation` · type `json` |
| Merchant-owned fallback | namespace `approvefy` · key `checkout_guard` · owner `Shop` · type `json` |
| Shop definition | Present · storefront `PUBLIC_READ` |
| Liquid consumer | `snippets/checkout-guard-early.liquid` reads shop then app metafield |
| Function config (separate) | Validation metafield `checkout_validation_config` on Validation resource — **present**, mode `legacy_tag`, revision **8**, `blockOnFailure=false` |

**Definition ≠ value historically.** Phase **13J.5** Option B wrote both values; independent read-back confirms present (content hash `fe64ae17416ed016`). Full evidence: `docs/approvefy-v2-checkout-guard-live-sync-report.md`.

---

## 5. Owner authorization — **EXECUTED** (Option B)

| Field | Result |
|---|---|
| Mutation | `metafieldsSet` via existing `syncCheckoutGuardMetafield` only (`cg_13j5_mxc9znrh`) |
| Shop | `test-kqnmlfaz.myshopify.com` |
| Validation revision | **8 unchanged** |
| `blockOnFailure` | **false unchanged** |
| Before | Both values absent |
| After | Both JSON values present; flags match local CAS |

---

## 6. Actual metafield read-back (post Option B)

| Owner | Present |
|---|---|
| App-owned value | **Yes** |
| Merchant-owned value | **Yes** |
| Shop definition | **Yes** |
| Settings vs Shopify | flags aligned (`redirectGuests` true/true/true) |

---

## 7. Checkout Function configuration status

| Field | Status |
|---|---|
| Title | Approvefy Checkout Protection |
| enabled | true |
| blockOnFailure | false |
| mode | legacy_tag |
| configRevision | 8 |
| duplicates | none |
| Live checkout enforcement E2E | **Not claimed** |

---

## 8. Regression results

| Check | Result |
|---|---|
| Typecheck | PASS |
| Lint | PASS (0 errors / 0 warnings) |
| i18n verify | PASS |
| Storefront assets | Main JS 179,934/51,041 · Upload 5,377/2,161 · CSS 44,157/8,199 (**Δ0**) |
| Liquid TAE | **99,333** / 102,400 (**Δ0**) |
| Build | PASS |
| `npm test` | **747/747** PASS |
| Rust Function | **7/7** PASS |
| New migration / deps | **None** |
| Live Shopify mutation (13J.5) | Authorized `checkout_guard` sync only |

---

## 9. Remaining blockers

1. ~~Live `checkout_guard` value write~~ **DONE** (13J.5). Storefront/checkout enforcement E2E still owner-gated.  
2. Offline session may still need Preview re-OAuth if GraphQL returns 401 later.  
3. Flow run-history (#15), Plus B2B lifecycle (#18), CWV (#30), remote Storage (13K) unchanged.  
4. #5 safe-pattern regex remains PARTIAL.

---

## 10. Changed files

- `app/lib/checkout-guard-metafield.server.ts`
- `app/routes/app.settings.tsx`
- `app/components/CheckoutProtectionSection.tsx`
- `app/lib/settings-checkout-ui-i18n.ts`
- `app/lib/app-install.server.ts`
- `tests/security/phase13j4-checkout-guard-sync-recovery.test.mjs` (new)
- `tests/security/phase13j2-appinstall-checkout-guard-graphql.test.mjs`
- `tests/security/phase08-checkout-experience-policy.test.mjs`
- `tests/security/phase08-settings-dev-compat.test.mjs`
- `scripts/staging/phase13j4-settings-probe.cjs` (new, read-only)
- `docs/approvefy-v2-checkout-guard-sync-recovery-report.md` (this file)
- Related checkpoint / checklist / integration / gap doc updates
