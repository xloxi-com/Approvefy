# Approvefy V2 — Phase 13J.5 Authorized Checkout Guard Live Synchronization

> **Date:** 2026-12-07  
> **Branch:** `feature/approvefy-v2` (dirty tree preserved; no commit/push/deploy)  
> **Authorized store:** `test-kqnmlfaz.myshopify.com`  
> **Authorization:** Owner Option B — one-shot `checkout_guard` sync only  
> **Status:** **SUCCESS** — both app-owned and merchant-owned values present on Shopify read-back  
> **Follow-up:** Phase **13J.6** enforcement contract verification — `docs/approvefy-v2-checkout-enforcement-verification-report.md` (no repeat write)

---

## 1. Verified environment

| Check | Result |
|---|---|
| Branch | `feature/approvefy-v2` |
| Preview | Reused single process `PID=20832` (no duplicate) |
| App client_id | `d915bdc3b1b08393f68636970989c5e8` |
| Shop domain (GraphQL) | `test-kqnmlfaz.myshopify.com` |
| Plan | Basic App Development · partnerDevelopment=true · shopifyPlus=false |
| Admin GraphQL 2026-10 | HTTP **200**, errors `[]` (pre + post) |
| Staging PostgreSQL | `approvefy_v2_staging` @ `127.0.0.1:55433` |
| Local Storage path | Present (`_approvefy-v2-staging/storage`) |
| Production resources | Not used |

---

## 2. Authorized mutation scope

| Allowed | Actual |
|---|---|
| `metafieldsSet` via existing `syncCheckoutGuardMetafield` | **Yes** (source `phase13j5_authorized_option_b`) |
| App-owned `$app:approvefy.checkout_guard` | Written |
| Merchant-owned `approvefy.checkout_guard` | Written |
| Validation create/update / revision bump | **Not performed** |
| `blockOnFailure` / mode / tags / customers / Flow | **Not performed** |
| Unrelated metafield definitions | **Not created/updated** (definition already existed) |

Script: `scripts/staging/phase13j5-checkout-guard-authorized-sync.mjs`  
Service: `app/lib/checkout-guard-metafield.server.ts` (`syncCheckoutGuardMetafield`)

---

## 3. Actual synchronization result

| Field | Value |
|---|---|
| Correlation ID | `cg_13j5_mxc9znrh` |
| Sync status | `ok` |
| Owners attempted | 2 |
| App owner written | true |
| Shop owner written | true |
| GraphQL errors | 0 |
| userErrors | 0 |
| Overall `ok` (sync + dual read-back + policy) | **true** |

Preflight: both values **absent**. Postflight: both values **present**.

---

## 4. App-owned metafield read-back

| Field | Result |
|---|---|
| Namespace / key | `$app:approvefy` / `checkout_guard` |
| Present | **true** |
| Type | `json` |
| compareDigest | present |
| Flags | guests redirect **on**, block unapproved **on**, popup **on**, approved tag present |
| Content hash (public flags) | `fe64ae17416ed016` |
| Matches local authoritative CAS | **yes** |

Independent re-probe (`phase13j3-checkout-guard-readonly.cjs`): **confirmed present**.

---

## 5. Merchant-owned metafield read-back

| Field | Result |
|---|---|
| Namespace / key | `approvefy` / `checkout_guard` |
| Present | **true** |
| Type | `json` |
| compareDigest | present |
| Flags | same as app-owned |
| Content hash | `fe64ae17416ed016` (matches app-owned) |
| Storefront definition | `PUBLIC_READ` (pre-existing) |
| Matches local authoritative CAS | **yes** |

---

## 6. Revision and content consistency

| Item | Evidence |
|---|---|
| Expected content hash | `fe64ae17416ed016` |
| App hash | `fe64ae17416ed016` |
| Shop hash | `fe64ae17416ed016` |
| Local ↔ Shopify redirectGuests | true = true = true |
| Validation `configRevision` | **8** unchanged |
| Local `AppSettings.updatedAt` | **`2026-12-05T23:24:19.781Z` unchanged** (sync did not rewrite merchant Settings row) |
| Public keys only | true (no private/credential fields in payload schema) |

---

## 7. Checkout Function configuration

| Field | Pre | Post |
|---|---|---|
| Title | Approvefy Checkout Protection | same |
| Count | 1 | **1** (no duplicates) |
| enabled | true | true |
| blockOnFailure | false | false |
| Function | Approvefy B2B Checkout Validation | same |
| apiType / version | cart_checkout_validation / 2026-10 | same |
| mode | `legacy_tag` | `legacy_tag` |
| configRevision | 8 | **8** |

**Distinction:** Metafield sync success ≠ live checkout enforcement proof. No paid orders / checkout E2E executed.

---

## 8. Policy preservation evidence

| Policy | Preserved? |
|---|---|
| Protection mode `legacy_tag` | Yes |
| Validation enabled | Yes |
| `blockOnFailure=false` | Yes |
| Revision 8 | Yes |
| No new validation resource | Yes |
| Local Settings CAS row not mutated | Yes |
| Approval rules / customers / Flow | Untouched |

Idempotency: covered by existing mocked tests (`phase13j4` repeated sync same owners/keys). No second live write performed solely for demonstration.

---

## 9. Regression results

| Check | Result |
|---|---|
| Typecheck | PASS |
| Lint | PASS |
| i18n verify | PASS |
| Main JS | 179,934 / 51,041 gzip (**Δ0**) |
| Lazy upload JS | 5,377 / 2,161 gzip (**Δ0**) |
| CSS | 44,157 / 8,199 gzip (**Δ0**) |
| Liquid TAE | **99,333** / 102,400 (**Δ0**) |
| `npm test` | **747/747** PASS |
| Rust Function | **7/7** PASS |
| Build | PASS |
| Migrations | **32/32** (none added) |
| New dependencies | None |

---

## 10. Remaining live verification blockers

1. **Storefront / checkout enforcement E2E** (owner browser; no paid orders) — Liquid guard now has config, but enforcement not field-verified.  
2. **Shopify Flow run-history** (#15) — still PARTIAL.  
3. **Plus B2B lifecycle** (#18) — store is Basic / shopifyPlus=false.  
4. **CWV / first-paint** (#30) — still PARTIAL.  
5. **Remote Supabase Storage / 25 MB** — Phase 13K still blocked.  
6. **#5** unrestricted regex — remains PARTIAL by product stance.

**Stop:** No further live mutations without separate owner authorization.
