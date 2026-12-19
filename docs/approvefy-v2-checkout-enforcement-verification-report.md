# Approvefy V2 — Phase 13J.6 Storefront & Checkout Enforcement Verification

> **Date:** 2026-12-07  
> **Branch:** `feature/approvefy-v2` (dirty tree preserved; no commit/push/deploy)  
> **Authorized store:** `test-kqnmlfaz.myshopify.com`  
> **Status:** Local + read-only verification **COMPLETE** · Live customer/checkout E2E **OWNER-GATED** · No unauthorized mutations

Evidence classes used below:

| Class | Meaning |
|---|---|
| **L** | Local code / fixture verification |
| **C** | Live Shopify configuration read-back |
| **E** | Actual storefront/checkout enforcement (owner browser / authorized synthetic customers) |

---

## 1. Verified environment

| Check | Result | Class |
|---|---|---|
| Branch | `feature/approvefy-v2` | L |
| Preview | Single `PID=20832` reused | L |
| App | `d915bdc3b1b08393f68636970989c5e8` | C |
| Shop | `test-kqnmlfaz.myshopify.com` | C |
| Admin GraphQL 2026-10 | HTTP **200** | C |
| Staging PG | `approvefy_v2_staging` @ `127.0.0.1:55433` | L |
| Local Storage | Present | L |
| Customer accounts | `new` / NEW_CUSTOMER_ACCOUNTS | C/L |
| Production | Not used | L |

---

## 2. Authoritative checkout policy (derived, not assumed)

### Live Function policy (C)

| Field | Value |
|---|---|
| Mode | `legacy_tag` |
| enabled | true |
| requireAuthentication | true |
| approvedTagCount | 1 (`status:approved` locally) |
| configRevision | **8** |
| blockOnFailure | **false** |
| Validation resources | **1** (`Approvefy Checkout Protection`) |

### Live storefront metafield policy (C)

| Flag | Value |
|---|---|
| `redirectGuestsFromCheckout` | true |
| `blockLoggedInWithoutApprovedTag` | true |
| `showCheckoutApprovalPopup` | true |
| Experience mode (local) | `popup` |
| Content hash (app + shop) | `fe64ae17416ed016` |

### Expected behaviour matrix

| Actor / condition | A Storefront UX | B Function (`legacy_tag`) | C Platform if Function **fails to execute** (`blockOnFailure=false`) |
|---|---|---|---|
| Guest | Intercept + popup → registration URL | Block at CheckoutInteraction/Completion | Soft — checkout may proceed |
| Unregistered logged-in (no approved tag) | Intercept + popup | Block (no tag) | Soft |
| Pending registration (logged-in, no approved tag) | Intercept (pending copy when popup path used) | Block (no tag) | Soft |
| Rejected (no approved tag) | Intercept | Block (no tag) | Soft |
| Approved (has approved tag) | Allow | Allow | Soft |
| Existing customer without Approvefy registration / tag | Intercept | Block | Soft |
| Protection mode `off` | Popup/redirect still derive storefront intercept (legacy storefront-only) | Function allows | Soft |
| Missing Function config | Storefront may still use metafield/embed flags | **Fail-closed** (returns validation error) | Soft only if Function **crashes**, not when it returns errors |
| Invalid Function config | Same | **Fail-closed** | Soft on crash |
| Stale B2B grants | N/A for UX | **Ignored** in `legacy_tag` (tags only) | Soft |
| `native_only` experience | No storefront intercept | Function still enforces if enabled | Soft |

**Critical distinction:** `blockOnFailure=false` is **not** “Function fail-open on returned errors.” Returned validation errors still block checkout. Soft behaviour applies when the Function **does not execute successfully** (timeout/crash).

---

## 3. Storefront metafield consumption contract (L + C)

### Lookup order (`checkout-guard-early.liquid`)

1. Shop `approvefy.checkout_guard` (merchant-owned PUBLIC_READ)  
2. App `$app:approvefy.checkout_guard`  
3. App `approvefy.checkout_guard` alias  

Embed settings (`guest_flag` / `logged_in_flag`) OR metafield flags can enable intercept. Metafield flags override/augment redirect URL, message, approved tag.

### Consumers

| Surface | Role |
|---|---|
| App embed → `checkout-guard-early.liquid` | Parser-blocking BIN / checkout click intercept |
| `guest-checkout-guard.js` | Deferred popup UX, session mirror, OTP/`return_to` safety |
| Theme layout snippet (`approvefy-checkout-guard`) | Optional theme inject via sync service |

### Normalization / missing / malformed

- Blank metafield → fall back to embed settings / defaults (`/pages/customer-registration`, default messages).  
- Malformed JSON in Liquid typically yields blank guard → flags may stay at embed defaults.  
- **Theme Editor:** deferred JS already skipped `Shopify.designMode`; early Liquid + theme snippet previously did **not** — **minimal fix applied** (13J.6).

API metafield presence ≠ browser consumption. **E** still required.

---

## 4. Rust Function input / output contract (L + C)

### Input query (`cart_validations_generate_run.graphql`, API **2026-10**)

- Buyer journey step  
- `cart.buyerIdentity` auth, customer id, `hasAnyTag($approvedTags)`  
- Customer metafield `$app:approvefy.b2b_checkout_grants` (Strict B2B only)  
- Purchasing company tuple  
- **Validation-owned** metafield `$app:approvefy.checkout_validation_config`  

**Not** read: storefront `checkout_guard` metafield.

### Enforcement gate

Only `CheckoutInteraction` and `CheckoutCompletion`.  
`CART_INTERACTION` (localization/market) intentionally **not** enforced.

### Output

`ValidationAdd` with zero or more `{ message, target: "$.cart" }` errors.

---

## 5. Checkout bypass resistance audit (L)

| Path | Storefront UX (A) | Function (B) | Limitation |
|---|---|---|---|
| Cart checkout button / form `[name=checkout]` | Covered by early intercept | Covered at checkout steps | Direct `/checkout` URL can skip UX |
| Cart drawer checkout | Covered if DOM matches selectors | Covered | Theme-custom drawers may diverge |
| Buy Now / accelerated checkout hosts | Cover overlays + selectors | Covered when checkout journey starts | Express wallets may open before UX; Function is authority |
| Dynamic checkout buttons | Covered for known Shopify hosts | Covered | Custom payment HTML may miss selectors |
| Direct `/checkout` navigation | Partial (location heuristics / later popup) | **Authoritative** | UX not security |
| Keyboard activation | Click/submit/pointer handlers | Covered | Depends on event path |
| JS disabled | Early inline script may still run; deferred JS off | **Authoritative** | Without Function, no protection |
| Theme Editor | Now skipped (`designMode`) | N/A in editor | Merchant preview must not be blocked |

**Do not claim JS popup = security.** Authoritative enforcement is the Validation Function at checkout steps.

---

## 6. Customer account compatibility (L + C)

| Item | Status |
|---|---|
| Store accounts version | `new` (NEW_CUSTOMER_ACCOUNTS) |
| `redirectSignInLinksToFormPage` | **false** (preserved — no login rewrite) |
| OTP / `customer_authentication` + `return_to` | Guard explicitly avoids intercepting login/OTP paths |
| Registration destination | `/pages/customer-registration` in metafield |
| Locale-aware paths | Locale-prefixed account URL patterns supported |
| Classic password flows | Not introduced |

---

## 7. Confirmed defects and minimal fixes

| Finding | Action |
|---|---|
| Early Liquid / theme snippet lacked Theme Editor exclusion | **Fixed** — `Shopify.designMode` early return (aligned with deferred JS) |
| No other runtime defect found in policy wiring after 13J.5 sync | None |

Liquid size: **99,333 → 99,509** (+176 B) for the exclusion patch. Still under 102,400. JS/CSS **Δ0**.

---

## 8. Local regression results

| Check | Result |
|---|---|
| Typecheck / lint / i18n / build | PASS |
| `npm test` | **759/759** (747 prior + 12 Phase 13J.6) |
| Rust Function | **7/7** |
| Migrations | **32/32** unchanged |
| Main JS / upload / CSS | Δ0 |
| Liquid | 99,509 / 102,400 |

New fixtures: `tests/security/phase13j6-checkout-enforcement-contract.test.mjs`.

---

## 9. Current metafield / validation read-back (C)

| Item | Result |
|---|---|
| App-owned `checkout_guard` | Present · flags match |
| Merchant-owned `checkout_guard` | Present · flags match |
| Content hash | `fe64ae17416ed016` both |
| Mode / revision | `legacy_tag` / **8** |
| enabled / blockOnFailure | true / false |
| Duplicates | none |
| Local Settings `updatedAt` | `2026-12-05T23:24:19.781Z` unchanged |

No repeat of 13J.5 write.

---

## 10. Proposed live test mutations (authorization boundary)

**Do not execute until separately authorized.** Prefer Test Registration Mode for non-Shopify paths; live tag/customer writes need approval.

| # | Goal | Required mutation(s) | Synthetic identity | State | Tags/grants | Email risk | Flow risk | Cleanup | Expected checkout |
|---|---|---|---|---|---|---|---|---|---|
| T1 | Guest blocked | None (browse only) | anonymous | guest | — | none | none | none | A popup; B block if reaches checkout |
| T2 | Pending customer | Create customer via storefront registration **or** Admin customer create + tag omit | `approvefy-e2e-pending+…@example.com` | pending | no approved tag | registration/approval emails if SMTP on | submitted trigger if Flow on | delete customer + registration | A intercept; B block |
| T3 | Rejected | Approve path reverse: set rejected / ensure no approved tag | `approvefy-e2e-rejected+…@example.com` | rejected | no approved tag | reject email if enabled | rejected trigger if Flow on | delete | A intercept; B block |
| T4 | Approved | Add `status:approved` tag (Admin `tagsAdd` / approval action) | `approvefy-e2e-approved+…@example.com` | approved | `status:approved` | approval email if enabled | approved trigger if Flow on | remove tag + delete customer | A allow; B allow |
| T5 | Direct checkout URL as guest | None | anonymous | guest | — | none | none | none | UX may miss; **B must block** |
| T6 | Buy Now as guest | None (product page) | anonymous | guest | — | none | none | none | A cover/popup; B block |

**Constraints for any authorized run:** disable marketing Flow actions; suppress/catch SMTP; **no paid orders**; delete synthetics afterward.

---

## 11. Owner browser checklist (no computer-use)

Preview URL:  
`https://admin.shopify.com/store/test-kqnmlfaz/apps/d915bdc3b1b08393f68636970989c5e8?dev-console=show`

| Step | Action | Expected | Evidence | Extra auth? |
|---|---|---|---|---|
| 1 | Open Preview URL above | Embedded admin loads | Screenshot | No |
| 2 | Settings → Checkout Protection | Mode Tag · status active · revision 8 · fail-closed Off | Screenshot | No |
| 3 | Storefront product as guest (incognito) | Page loads; guard assets present | Network/console optional | No |
| 4 | Add to cart → Checkout | Popup / redirect to registration | Screenshot | No |
| 5 | Buy Now if present | Same intercept | Screenshot | No |
| 6 | Confirm popup copy / Register CTA | Matches Settings popup | Screenshot | No |
| 7 | Navigate directly to `/checkout` as guest | Function should block if checkout loads | Checkout error text | No paid order |
| 8 | Synthetic pending (after auth) | Intercept + Function block | Screenshots | **Yes** (T2) |
| 9 | Synthetic rejected (after auth) | Intercept + Function block | Screenshots | **Yes** (T3) |
| 10 | Synthetic approved (after auth) | Checkout proceeds to Shopify checkout UI | Screenshot (stop before pay) | **Yes** (T4) |
| 11 | New accounts login/OTP return | No false block on `/customer_authentication` | Screenshot | Careful |
| 12 | Theme Editor open product | No checkout intercept in editor | Screenshot | No |
| 13 | Desktop + mobile viewport | Same policy behaviour | Screenshots | No |
| 14 | Capture native Function message on blocked checkout | Guest/unapproved message from validation config | Screenshot text | No |

Leave browser work to the owner.

---

## 12. Remaining production / live blockers

1. Owner §D/§S enforcement evidence (**E**)  
2. Authorized synthetic customers T2–T4 if owner wants full E2E  
3. Flow run-history (#15)  
4. Plus B2B lifecycle (#18) — store Basic / shopifyPlus=false  
5. CWV / first-paint (#30)  
6. Remote Supabase Storage / 25 MB (13K)  
7. #5 unrestricted regex PARTIAL  

Feature matrix: **26 COMPLETE / 4 PARTIAL** (unchanged).

---

## 13. Changed files (13J.6)

- `extensions/registration-form/snippets/checkout-guard-early.liquid` (Theme Editor exclusion)  
- `app/lib/checkout-guard-theme.server.ts` (same)  
- `tests/security/phase13j6-checkout-enforcement-contract.test.mjs` (new)  
- `tests/security/checkout-guard-snippet.test.mjs` (trim assignment parse)  
- `scripts/staging/phase13j6-accounts-policy-probe.cjs` (read-only)  
- Docs: this report + checklist/checkpoint/gap/live-sync updates  

**Stop:** No further live mutations without separate owner authorization.

### Phase 13J.7 update

Owner authorized T2–T4 synthetic fixtures, but Admin GraphQL **401** (expired offline Session) forced a hard stop before any `customerCreate`. See `docs/approvefy-v2-checkout-e2e-test-fixtures-report.md`.
