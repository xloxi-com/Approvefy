# Approvefy V2 — Smart Account Menu & Theme Compatibility Report

> **Date:** 2026-12-08  
> **Branch:** `feature/approvefy-v2`  
> **Dev store:** `test-kqnmlfaz.myshopify.com` (isolated; no production changes)  
> **Visual / GUI / CDP verification:** **not performed** (source, Admin GraphQL, HTTP, automated tests only)  
> **Commit / push / deploy:** **not performed**

---

## Runtime root cause (Hyper observation)

**Observed:** Admin saved **Approvefy account menu**, but Hyper still opens Shopify’s **Sign in / create account** sheet; the Approvefy Login / Register dropdown does not appear.

**Exact cause (evidence-backed):**

| Check | Result |
|---|---|
| Local settings | `customerAccountExperience = "approvefy_account_menu"` |
| App-owned + shop-owned `checkout_guard` metafields | Both publish `customerAccountExperience: "approvefy_account_menu"` (updated `2026-12-07T18:47:23Z`) |
| Registration destination | `/pages/customer-registration` present; `registrationDestinationAvailable` true |
| Published MAIN theme | **Horizon** (`gid://shopify/OnlineStoreTheme/161549811759`) — `snippets/header-actions.liquid` renders `<shopify-account>` |
| Hyper theme | Role **DEMO** (`gid://shopify/OnlineStoreTheme/160362922031`); FoxEcom docs: Hyper **v1.4+** uses native `shopify-account` (Sign in / create account popup). Theme file read via Admin API returns **ACCESS_DENIED** for this DEMO theme (proprietary). |
| Horizon app embed | Approvefy app embed present and `disabled: false` in `config/settings_data.json` |
| Storefront HTTP | Password wall (`/password`); no Computer Use / CDP used |
| Resolver | `documentHasNativeShopifyAccount()` → `strategy: "native_shopify_account"`, `replaceable: false` → menu **not mounted** (fail closed) |

This is **not** a metafield/publication miss. The saved preference is active; the storefront correctly refuses to replace Shopify’s native account component. Hyper (and Horizon MAIN) are **native-account themes**, so Shopify’s sheet is expected.

---

## Architecture (unchanged modes)

| Mode | Behavior |
|---|---|
| `shopify_default` | Leave native theme account controls alone |
| `approvefy_account_menu` | On **compatible traditional** headers only, replace the guest account control with one Approvefy menu (Account + Welcome / Log in / Register) |
| `direct_registration` | Patch traditional account `href`s to the registration page (no auto Register inject; never hijacks `shopify-account`) |

**Single controller:** `syncHeaderAccountIconRedirectState` → `syncApprovefyAccountMenu` or href patch / restore. Automatic Register injection remains removed. **Header Register** Theme App Block remains the supported registration entry on native / unsupported headers.

---

## Actual fix (this runtime pass)

1. **Resolver hardening:** Any page-level `<shopify-account>` fails closed (`documentHasNativeShopifyAccount`), so Hyper / Horizon / Theme Store headers never get a duplicate traditional replacement.
2. **Native path:** When menu mode is selected but capability is `native_shopify_account` / unsupported: destroy any prior menu, keep native avatar, apply documented `sign-in-url` (OTP), sync Header Register labels, publish `data-approvefy-account-menu-strategy` for diagnostics.
3. **Admin Polaris messaging:** Preference ≠ activation; info banner that the experience **may fall back** to Shopify’s sheet; Header Register guidance; no invented theme-compatibility badge.
4. **Hyper fixture + contracts:** `tests/fixtures/smart-account-menu/hyper-header.html` + `smart-account-menu-hyper-runtime.test.mjs` (three modes, EN/FR, metafield/Liquid publication, restoration/a11y contracts via existing suites).

### Not done (by design)

- No hiding / Shadow DOM manipulation of `<shopify-account>`
- No forced Approvefy dropdown on Hyper / Horizon native headers
- No production, scopes, migrations, commit, push, or deploy

---

## Official Shopify / theme documentation references

- [Theme app extensions](https://shopify.dev/docs/apps/build/online-store/theme-app-extensions)
- [Account component (themes)](https://shopify.dev/docs/storefronts/themes/customer-engagement/account-component)
- [`shopify-account` web component](https://shopify.dev/docs/api/storefront-web-components/components/shopify-account)
- [Hyper — New customer accounts component](https://docs.foxecom.com/hyper-theme/pages-global-sections/header/new-customer-accounts-component) (v1.4.0+)
- Documented integration used: light-DOM `sign-in-url` only

---

## Theme compatibility matrix

| Structure | Strategy | Notes |
|---|---|---|
| Traditional account anchor in flex/grid header (Dawn-like) | **Replaceable** | Hide original after successful mount; restore on failure/disable |
| Native `<shopify-account>` (Hyper v1.4+, Horizon, Theme Store) | **`native_shopify_account`** | Keep Shopify sheet; `sign-in-url` for OTP; Header Register / nav for Approvefy registration |
| Unknown / no flow parent / layout unsafe | **Unsupported** | No force replace; no auto Register |
| Merchant Header Register + mounted menu | Menu hides Register block while active | Restored when menu destroyed |

**Evidence rule:** Admin does **not** claim theme-name compatibility without storefront structural evidence. Capability is runtime markup-based.

---

## Authentication behavior

- **Log in** (menu) → `buildOfficialShopifySignInUrl` with validated `return_to`
- **Register** (menu / Header Register) → configured Approvefy registration destination
- Native avatar click → Shopify account sheet (OTP / Shop / social) — preserved
- Authenticated customers → menu destroyed; originals restored
- Never intercepts logout, checkout, recover, activate; no custom password collection

---

## Admin settings

**Settings → Store → Customer account**

Select: Shopify default | Approvefy account menu | Direct registration  

- Help text states that a **saved preference is not proof the menu is active**
- Info banner when menu / direct registration selected: may fall back to Shopify native; Header Register guidance
- Legacy `redirectSignInLinksToFormPage`: `true` → `direct_registration`, `false` → `shopify_default` (never silent menu upgrade)

---

## Asset sizes

| Asset | Prior menu phase | After runtime fix | Notes |
|---|---:|---:|---|
| Liquid TAE total | 84,342 | **84,342** | Unchanged; under 95,000 |
| `guest-checkout-guard.js` | 50,135 / 12,900 gzip | **50,393 / 12,981 gzip** | Native fail-closed + strategy hint |
| `header-register.css` | 4,547 / 1,181 gzip | **4,547 / 1,181 gzip** | Unchanged |
| `registration-form.js` | 178,016 | 178,016 | Unchanged |

No new npm dependencies. No migrations. No new API scopes.

---

## Actual test results

| Check | Result |
|---|---|
| `npm run typecheck` | **PASS** |
| `npm run lint` | **PASS** |
| `npm run check:i18n` | **PASS** (134 EN storefront keys) |
| `npm run check:storefront` | **PASS** |
| `npm run build` | **PASS** |
| `node scripts/run-isolated.cjs -- npm test` | **1110/1110 PASS**, **0 skipped** |
| Rust `cargo test` (checkout-validation) | **7/7 PASS** |

Delta vs prior menu baseline 1103: **+7** Hyper/runtime contracts.

---

## Compatibility limitations

1. **Hyper / Horizon / any native `shopify-account` header:** Approvefy account menu **cannot** replace the avatar click (Shopify platform constraint). Expected UX = Shopify Sign in / create account sheet + optional Header Register for Approvefy registration.
2. Hyper DEMO theme files are not readable via Admin theme Files API (`ACCESS_DENIED`); structure inferred from FoxEcom docs + Horizon MAIN source on the same shop.
3. Capability detection is structural, not theme-name based.
4. Owner visual QA on live Hyper preview **not done** (password wall; no GUI automation in this pass).

---

## Owner manual verification checklist

1. [ ] Admin: Customer account experience select Save / Discard / reload; banner explains preference ≠ activation
2. [ ] Legacy shop with redirect previously on → Direct registration (not Account menu)
3. [ ] Account menu on Dawn-like traditional header: one control, Welcome / Log in / Register
4. [ ] Desktop: icon + Account + chevron; mobile: icon 44×44
5. [ ] Log in opens Shopify auth; Register opens Approvefy form
6. [ ] Hyper / Horizon native `shopify-account`: Shopify sheet preserved; `data-approvefy-account-menu-strategy=native_shopify_account`; Header Register works; no Shadow DOM / hide
7. [ ] Cart / search unaffected; sticky header OK
8. [ ] Escape / outside click; keyboard focus
9. [ ] Logged-in: native restored
10. [ ] Missing registration page: no forced menu
11. [ ] Design mode: no replacement
12. [ ] EN + FR (and other locales) Account / Welcome / Log in / Register
13. [ ] App embed off: no leftover hidden originals
14. [ ] Hyper trial preview: confirm app embed enabled **on that theme** (shop metafields are shared; embed is per-theme)
