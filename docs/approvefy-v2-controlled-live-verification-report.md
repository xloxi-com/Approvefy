# Approvefy V2 — Phase 13J.3 Controlled Checkout Protection & Live Integration Verification

> **Date:** 2026-12-07  
> **Branch:** `feature/approvefy-v2` (dirty tree preserved; no commit/push/deploy)  
> **Authorized store:** `test-kqnmlfaz.myshopify.com`  
> **Status:** Read-only verification **COMPLETE** · `checkout_guard` **values still absent** · Validation Function config **ready (legacy_tag)** · Flow/metafield/B2B E2E still owner-gated

---

## Evidence classification

| Class | Status |
|---|---|
| Local implementation | GraphQL same-line fix already shipped in 13J.2; no new runtime defect found this phase |
| Authenticated development-store read-only verification | **PASS** for session, validations, snapshots, definitions |
| Live end-to-end verification | **Blocked** pending owner re-Save (guard metafields) + Flow run-history + synthetic customers |
| Production verification | None |

---

## 1. Verified environment

| Check | Result |
|---|---|
| Branch | `feature/approvefy-v2` |
| Preview | Reused single process (`PID=20832`); no duplicate |
| Store | `test-kqnmlfaz.myshopify.com` |
| Admin GraphQL 2026-10 | **HTTP 200** · `expiredByClock=false` |
| Staging DB | `approvefy_v2_staging` @ `127.0.0.1:55433` |
| Local Storage | Isolated private path (unchanged) |
| Production resources | Not used |

---

## 2. Checkout guard metafield read-back

### Actual Shopify evidence

| Item | Result |
|---|---|
| Shop metafield **definition** `approvefy.checkout_guard` | **Present** · type `json` · storefront `PUBLIC_READ` |
| App-owned **value** `$app:approvefy.checkout_guard` | **Absent** |
| Merchant-owned **value** `approvefy.checkout_guard` | **Absent** |
| GraphQL errors on read | None |
| Local `AppSettings.updatedAt` | `2026-12-05T23:24:19.781Z` (**not** updated on 2026-12-07) |
| Local policy hints | `redirectGuestsFromCheckout=true`, `blockLoggedInWithoutApprovedTag=true`, popup on |

### Diagnosis (not assumed)

1. **Definition create succeeded** historically (`ensureCheckoutGuardDefinition` was already multiline-safe).  
2. **Value write (`metafieldsSet`) never completed** while the owner-id query was broken by same-line `#graphql` (Phase 13J.2 root cause) → empty document → EOF syntax error → sync aborted before `metafieldsSet`.  
3. After the 13J.2 fix was hot-reloaded (`vite` page reload ~12:57 AM), preview logs show admin auth but **no** `[Settings] checkout guard metafield sync` success/failure.  
4. Staging settings row was **not** touched today → the reported Settings Save did **not** persist through this isolated app instance (or did not invoke the server action that calls `syncCheckoutGuardMetafield`).

**Conclusion:** Save success in the UI ≠ metafield synchronization success. Values remain absent. **No additional GraphQL syntax defect found** in current code (same-line `#graphql` antipattern scan clean under `app/`).

### Owner authorization required for write recovery

Please perform **one** of the following against the **running** isolated preview (not a second process):

1. **Preferred:** Admin → Approvefy → Settings → Checkout Protection → make a trivial change or re-Save → confirm success toast.  
2. Or explicitly authorize a one-shot agent `metafieldsSet` using local settings (no policy change).

Then ask the agent to re-run:

`node scripts/staging/phase13j3-checkout-guard-readonly.cjs`

**Expected after success:** both app-owned and merchant-owned `checkout_guard` values present; flags align with local settings.

Do **not** change `blockOnFailure` or protection rules.

---

## 3. Checkout Function configuration (read-only)

| Field | Value |
|---|---|
| Title | `Approvefy Checkout Protection` |
| Count | **1** (no duplicates) |
| `enabled` | **true** |
| `blockOnFailure` | **false** (soft / non-blocking failure mode) |
| Function | `Approvefy B2B Checkout Validation` |
| `apiType` | `cart_checkout_validation` |
| API version | `2026-10` |
| Config metafield on validation | **Present** (+ compareDigest) |
| Config mode | **`legacy_tag`** |
| Config `enabled` | true |
| `requireAuthentication` | true |
| Company approval/contact required | false / false |
| `approvedTagCount` | 1 |
| `configRevision` | 8 |
| Scopes | `read_validations` + `write_validations` granted |

### Distinctions

| Claim | Verified? |
|---|---|
| Validation resource exists | Yes |
| Validation enabled | Yes |
| Function + config present | Yes |
| Actual checkout enforcement on storefront | **No** (no paid/checkout E2E) |

`blockOnFailure=false` means Shopify will not hard-block checkout solely because the Function errors — do not treat as fail-closed platform behavior.

---

## 4. Checkout policy test results (local)

### Derived policy (from live config + local settings)

- Function mode: **`legacy_tag`** (tag-based approval).  
- Storefront Liquid guest guard settings: guests redirected; logged-in without approved tag blocked; approval popup enabled.  
- Strict B2B company tuple enforcement: **off** on this store’s validation config.

### Rust Function tests (`extensions/checkout-validation`)

**7/7 PASS**, including:

| Fixture | Result |
|---|---|
| Mode off allows everyone | ok |
| Missing/malformed/unsupported config **fails closed** | ok |
| Legacy: blocks guest + unapproved; allows tagged | ok |
| Cart interaction not enforced as checkout step | ok |
| Strict B2B matching grant accepted | ok |
| Strict B2B tag-only without company rejected | ok |
| Strict B2B wrong company/location/contact/revoked rejected | ok |

### Node integration suites (sampled)

`phase05-checkout-validation`, `phase08-checkout-experience-policy`, `phase13j2-appinstall-checkout-guard-graphql`, `checkout-guard-snippet`: **55/55 PASS**.

Fail-open accuracy: Function **fails closed** on missing/invalid config. Platform `blockOnFailure=false` is a separate Shopify Validation setting (soft). Storefront guest guard depends on **`checkout_guard` Liquid metafield values**, which are currently **absent** → Liquid guard cannot inject config until sync succeeds.

---

## 5. AppInstall / GraphQL follow-up

| Check | Result |
|---|---|
| Multiline `#graphql` documents in checkout-guard | Present / safe |
| Same-line `#graphql query|mutation` under `app/` | **None** (comment-only mention) |
| AppInstall idempotency cache | Intact |
| Live install mutation replay | **Not** executed |

---

## 6. Shopify Flow — shortest owner guide

Keep preview running. Draft triggers appear only while `shopify app dev` is active.

### Create three harmless workflows

For each trigger below: Admin → **Flow** → Create workflow → search **Approvefy** → select trigger → add **Log output** (or internal note to yourself) → Save → turn **On** only after reviewing.

| Trigger | Handle | Notes |
|---|---|---|
| Registration submitted | `approvefy-registration-submitted` | No customer reference |
| Registration approved | `approvefy-registration-approved` | Includes customer reference |
| Registration rejected | `approvefy-registration-rejected` | No fabricated customer |

**Do not** attach marketing email actions.

### Before synthetic registration / approval / rejection — authorization gate

Required mutations / side effects (owner must explicitly approve):

1. Create synthetic customer via storefront registration (writes customer + registration rows).  
2. Optional approve/reject in Approvefy admin (customer tags/metafields may change).  
3. FlowOutbox insert + local drain may call `flowTriggerReceive`.  
4. Notification emails if SMTP/templates enabled — suppress / use catch-all.  
5. Cleanup: delete synthetic customer + registrations when done.

### Proving #15

| Level | Meaning | Status |
|---|---|---|
| 1 FlowOutbox row | Local durable queue | Not run this phase (`count` was 0 earlier) |
| 2 `flowTriggerReceive` accepted | Not proof of workflow | Not run |
| 3 Flow **run history** | Required for COMPLETE | **Missing** |

**#15 remains PARTIAL.**

---

## 7. Customer metafield — authorization package (do not execute yet)

**Scenario (synthetic only):**

1. Ensure a dedicated development metafield definition (namespace/key approved by owner).  
2. Map one non-PII registration field in Form Builder.  
3. Submit synthetic registration.  
4. Approve registration so mapping/sync runs with `only_if_empty` + `compareDigest`.  
5. Admin GraphQL read-back of that customer metafield (value may be synthetic string).  
6. Cleanup: delete customer + unregister mapping if needed.

**Mutations involved:** customer create/update, metafield set, possibly definition create.  
**Not authorized in this phase.** No customer PII retrieved.

---

## 8. B2B / Plus blocker

| Evidence | Value |
|---|---|
| Plan | Basic · `shopifyPlus=false` · partnerDevelopment |
| Companies/locations readable | Yes (prior) |
| Validation mode | `legacy_tag` (not `strict_b2b`) |
| Full company/contact lifecycle | **Not** verified |

**Requirements for eligible B2B test store (owner provision — no auto-upgrade):**

- Shopify Plus or Plus development store with Companies.  
- Isolated non-production.  
- App installable with `read/write_companies`.  
- Owner-authorized company/contact/location create + grant lifecycle.

**#18 remains PARTIAL.**

---

## 9. Storefront manual verification package (owner browser)

Leave all browser interaction to the owner. No computer-use automation. Do not claim CWV/a11y certification from this phase.

| # | Check | Path / notes | Pass? |
|---|---|---|---|
| S1 | Registration page first paint | `/pages/customer-registration` | ☐ |
| S2 | Hard refresh still renders | Ctrl/Cmd+Shift+R | ☐ |
| S3 | Native phone selector | Dial + country | ☐ |
| S4 | Conditional logic | Show/hide rules | ☐ |
| S5 | Country requirements | Country field gates | ☐ |
| S6 | Multi-step form | If enabled | ☐ |
| S7 | Eight-language pack | Switch locale | ☐ |
| S8 | Admin vs storefront language independence | Admin EN / storefront other | ☐ |
| S9 | Checkout guard popup | After `checkout_guard` sync | ☐ |
| S10 | Approved vs unapproved behavior | Synthetic accounts | ☐ |
| S11 | Analytics consent | Banner / opt-in | ☐ |
| S12 | Local direct-upload | Flag on + local Storage only | ☐ |
| S13 | Desktop / tablet / mobile layout | Resize or devices | ☐ |
| S14 | Keyboard accessibility | Tab order / focus | ☐ |

---

## 10. Remote Storage blocker

Remote Supabase direct-upload E2E and production 25 MB hosting remain **BLOCKED**. No production Storage credentials used. **Phase 13K** stays pending until an independently verified isolated Supabase environment exists.

---

## 11. Asset / Liquid sizes

| Asset | Bytes |
|---|---|
| Main JS | 179,934 / 51,041 gzip (Δ0) |
| Lazy upload JS | 5,377 / 2,161 gzip (Δ0) |
| CSS | 44,157 / 8,199 gzip (Δ0) |
| Liquid TAE | **99,333** / 102,400 (headroom 3,067) |
| Migrations | 32/32 unchanged |
| New deps | 0 |

---

## 12. Changed files (this phase)

- `scripts/staging/phase13j3-checkout-guard-readonly.cjs`  
- `scripts/staging/phase13j3-validation-config-readonly.cjs`  
- `docs/approvefy-v2-controlled-live-verification-report.md`  
- Updates: owner checklist, integration report, checkpoint, feature-gap audit  

No application runtime code changes required beyond 13J.2 GraphQL fix (already present).

---

## 13. Remaining production prerequisites (preserved)

- Production Storage public-bucket containment  
- Production migrate / Cron / analytics / direct-upload flag  
- 25 MB hosting path  
- Flow Cron secrets  
- Plus B2B lifecycle evidence  
- Field CWV evidence  
- PCD / App Store review items as previously documented  

---

## Feature-gap matrix

**26 COMPLETE / 4 PARTIAL / 0 MISSING / 0 BROKEN**

| # | Status | Why still PARTIAL |
|---|---|---|
| 5 | PARTIAL | Safe pattern DSL only |
| 15 | PARTIAL | No Flow run-history |
| 18 | PARTIAL | Basic store; no Plus lifecycle |
| 30 | PARTIAL | No field CWV / first-paint evidence |

---

## Immediate owner ask

1. Confirm Checkout Protection **Save** against the **running** isolated preview (so staging `AppSettings.updatedAt` moves and `checkout_guard` values are written).  
2. Optionally create three Flow workflows with Log-only actions (do not activate marketing).  
3. Do **not** authorize synthetic customer mutations until ready for a dedicated turn.
