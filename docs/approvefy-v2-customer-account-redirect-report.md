# Approvefy V2 — Shopify-Native Customer Account Redirect

> **Date:** 2026-12-07  
> **Branch:** `feature/approvefy-v2`  
> **Environment:** isolated `test-kqnmlfaz` development (no production access)  
> **API version:** Admin GraphQL / Functions `2026-10`  
> **Safety:** no commit, push, merge, deploy, new scopes, or destructive DB changes

---

## Summary

Stabilized **Redirect header customer account icon to registration form** and fixed Register-link **cart overlap** by removing absolute positioning and adopting a fail-closed, flow-based header placement resolver.

Primary acceptance rule: **Approvefy must never knowingly break the merchant header.** Unsafe layouts skip injection.

---

## Overlap root cause (confirmed)

The previous Register alternative used **`position: absolute`** (plus optional parent `position: relative`) beside `<shopify-account>`. In real header action rows the cart icon is a sibling in the same flex/grid cluster. Absolute placement took the Register link **out of flow**, so the cart stayed at its original coordinates and the Register control painted on top of it.

### Removed conflicting implementation

| Removed | Why |
|---|---|
| `.approvefy-account-register-alt { position: absolute; … z-index; transform; inset-inline-start }` | Caused cart overlap; violated flow layout |
| `data-approvefy-account-alt-pos` + `parent.style.position = 'relative'` | Forced theme layout mutation |
| Hardcoded left/right offsets / negative margins | Not used (and still banned) |

---

## Placement strategy (current)

Priority:

1. **Traditional account-link redirect** (existing href patch) when themes expose header `/account` anchors.
2. **Native `<shopify-account>`** + documented `sign-in-url` (unchanged; avatar sheet preserved).
3. **Flow-based Register control** only when a compatible flex/inline-flex/grid action container is found within the header — inserted as a normal-flow sibling after the account flex item.
4. **Compact icon mode** (24×24 glyph, 44×44 hit target) under 749px viewport or dense action rows (&lt;220px).
5. **Fail closed:** if no compatible container, merchant Theme App Block already present, overflow, or cart overlap after insert → remove Register and keep the native header.
6. **Merchant-controlled:** Theme App Block **Header Register link** (`enabled_on.groups: ["header"]`) for OS 2.0 headers that accept `@app` blocks; Admin copy also guides merchants to add the registration page to store navigation.

Auto-inject never wraps theme nodes, never enters Shadow DOM, never uses continuous polling (reuse existing MutationObserver + debounced resize validation only).

---

## Official contracts used

| Source | Usage |
|---|---|
| [`CustomerAccountsV2`](https://shopify.dev/docs/api/admin-graphql/2026-10/objects/CustomerAccountsV2) | Existing detection query on Admin API `2026-10` |
| [Customer sign-in links](https://shopify.dev/docs/storefronts/themes/sign-in) | Locale / `return_to` OTP policy |
| [`shopify-account`](https://shopify.dev/docs/api/storefront-web-components/components/shopify-account) | Documented `sign-in-url` only |
| [TAE UX (header app blocks)](https://shopify.dev/docs/apps/build/online-store/theme-app-extensions/ux) | Icon 24×24, hit target 44×44, inherit theme styles |
| [App blocks](https://shopify.dev/docs/storefronts/themes/architecture/blocks/app-blocks) | Merchant-placed Header Register block |
| [Verify app-block support](https://shopify.dev/docs/apps/build/online-store/verify-support) | Prefer app blocks where supported; no new scopes |

---

## Theme structures tested (structural fixtures + geometry)

Automated fixtures in `tests/fixtures/header-register/theme-structures.html` and `THEME_STRUCTURE_FIXTURES`:

| Structure | Auto-inject expected |
|---|---|
| Dawn-like `header__icons` flex | Yes (if space safe) |
| Horizon-like header actions flex | Yes (if space safe) |
| Refresh inline-flex | Yes |
| Sense/Craft grid actions | Yes |
| Trade separate desktop/mobile flex headers | Yes (per header instance) |
| RTL flex action row | Yes (logical `margin-inline-start`) |
| Sticky header flex clone | Yes (existing observer re-sync) |
| Premium absolute-stacked icons / vintage float / non-header custom | **No** (fail closed) |
| Merchant Header Register app block already present | **No** (skip auto-inject) |

Representative widths covered in geometry tests: **320 → 1920**.  
These are **structural/geometry** checks — not live visual screenshots.

---

## Asset sizes (measured)

### Theme-safe placement baseline → size optimization

| Asset | Before optimization | **After** | Δ raw | gzip before → after |
|---|---:|---:|---:|---|
| Liquid TAE (all `.liquid`) | 101,726 B | **83,145 B** | **−18,581** | n/a (platform counts raw) |
| Liquid capacity remaining | 674 B | **19,255 B** | — | under **95,000** target |
| `guest-checkout-guard.js` | 45,270 B / gz 11,823 | **45,051 B / gz 11,762** | −219 | −61 |
| `guest-checkout-guard.css` | 5,783 B / gz 1,683 | **3,501 B / gz 1,158** | −2,282 | −525 |
| `header-register.css` (shared Register styles) | 1,529 B / gz 576 | **1,951 B / gz 595** | +422 | +19 |
| Combined Register CSS | 7,312 B | **5,452 B** | **−1,860** | deduped into one file |

### Removed / compacted

- Expanded phone `<option>` / `case/when` dial snippets → compact pipe tables + Liquid loops (same Liquid-first labels/dials).
- Duplicate Register rules removed from `guest-checkout-guard.css`; single source `header-register.css` loaded by app embed + Header Register block.
- Auto-inject skips whenever `[data-approvefy-header-register-block]` exists (no duplicate Register controls).

---

## Verification results

| Check | Result |
|---|---|
| `npm run typecheck` | **PASS** |
| `npm run lint` | **PASS** |
| `npm run check:i18n` | **PASS** |
| `npm run check:storefront` | **PASS** |
| Isolated `npm run build` | **PASS** |
| Rust `cargo test` | **7/7 PASS** |
| Account-icon + placement contracts | **PASS** |
| Full isolated `npm test` (post size opt) | **1089/1089 PASS**, **0 skipped** |

No new migrations, dependencies, or API scopes. GraphQL `2026-10`, metafield sync, destination availability, Liquid-first registration, checkout protection, and Log in / Sign up tabs independence preserved.

---

## Compatibility limitations (unchanged + clarified)

1. `<shopify-account>` **avatar click cannot be redirected** via documented APIs.
2. Auto Register injection requires a **flex/grid header action container** and passes overflow/overlap checks — not every theme.
3. Destination availability still syncs on Settings Save.
4. App embed required for storefront guard; Header Register app block is optional merchant placement.
5. No Computer Use / GUI visual proof in this phase.

---

## Owner manual visual checks (`test-kqnmlfaz`)

Structural tests cannot replace live header screenshots. Please verify:

1. [ ] Guest + redirect on: Register sits in the header action row **without covering cart**, search, or account.
2. [ ] Desktop text / mobile icon presentation; keyboard focus ring visible.
3. [ ] Disable redirect → Register removed; native account + cart unchanged.
4. [ ] Logged-in customer → no Register alt.
5. [ ] Horizon/Dawn (or current theme): avatar still opens native sheet; OTP/`return_to` intact.
6. [ ] Optional: add **Header Register link** app block in Theme Editor header → auto-inject skipped; block controllable.
7. [ ] Unsupported/custom header → no broken layout (Register absent is OK); registration page in navigation works.
8. [ ] RTL / sticky header / resize across ~320–1440 widths.
