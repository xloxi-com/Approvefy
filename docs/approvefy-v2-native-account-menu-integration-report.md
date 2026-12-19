# Approvefy V2 — Native Shopify Account Menu Integration

> **Date:** 2026-12-08  
> **Branch:** `feature/approvefy-v2`  
> **Dev store:** `test-kqnmlfaz.myshopify.com`  
> **Commit / push / deploy / production:** **not performed**  
> **GUI / CDP:** **not used**

---

## Problem

With **Approvefy account menu** saved, Horizon and Hyper still show Shopify’s native account sheet **without** an Approvefy registration link. Replacing the native popup is not supported.

## Solution

Integrate with the official customer account menu:

1. Detect `<shopify-account menu="…">` (default `customer-account-main-menu` or custom handle) — light DOM only.
2. Admin **Settings → Store → Native Shopify account menu**: refresh status, select menu, confirm, then `menuUpdate`.
3. Append one **Register** item to the published registration page; preserve all existing items/IDs/order/nesting.
4. If `read_online_store_navigation` / `write_online_store_navigation` are missing: show required permissions + **manual** Content → Menus steps. **Never auto-added to production TOML / `APP_OAUTH_SCOPES`.**

Official refs: [Account component](https://shopify.dev/docs/storefronts/themes/customer-engagement/account-component), [`shopify-account`](https://shopify.dev/docs/api/storefront-web-components/components/shopify-account), [`menuUpdate`](https://shopify.dev/docs/api/admin-graphql/latest/mutations/menuUpdate).

---

## Permissions (current)

| Scope | `APP_OAUTH_SCOPES` | `shopify.app.staging-dev.toml` | Production TOML | Live on `test-kqnmlfaz` |
|---|---|---|---|---|
| `read_online_store_navigation` | **No** | **Yes** (owner-authorized) | **No** | **Granted** |
| `write_online_store_navigation` | **No** | **Yes** (owner-authorized) | **No** | **Granted** |

Add/Remove Register remain **confirm-gated**; menu was not mutated in the scopes session.

---

## Changed files

- `app/lib/customer-account-menu-integration.ts` — pure helpers  
- `app/lib/customer-account-menu-integration.server.ts` — inspect / confirm / `menuUpdate`  
- `app/lib/app-scopes.server.ts` — document optional nav scopes  
- `app/components/StoreSettingsPanel.tsx` — Polaris native menu UI + confirm modal  
- `app/routes/app.settings.tsx` — loader + intents  
- `app/lib/settings-ui-i18n.ts` — EN/FR + locales  
- `extensions-src/registration-form/guest-checkout-guard.js` — menu handle detect (`data-approvefy-shopify-account-menu`)  
- `tests/security/native-account-menu-integration.test.mjs`

Traditional account menu + Header Register fallback unchanged. No Shadow DOM / theme file / hide native component.

---

## Asset sizes

| Asset | Size |
|---|---:|
| Liquid TAE | **84,342** (under 95,000) |
| `guest-checkout-guard.js` | **50,994 / 13,080 gzip** |

---

## Verification

| Check | Result |
|---|---|
| typecheck / lint / i18n / storefront / build | **PASS** |
| Isolated tests | **1118/1118** (re-verified after staging nav scopes) |
| Rust | **7/7** |

---

## Remaining limitations

1. Staging nav scopes granted; production still lacks them until a separate owner authorization.  
2. Shopify controls native sheet layout; shared menu links may show when signed in.  
3. Custom menu handles must exist in Admin Menus.  
4. Live Hyper/Horizon sheet visual QA not run (password wall; no GUI).

## Manual storefront steps

1. Settings → Store → Native Shopify account menu → Refresh.  
2. If scopes missing: Content → Menus → open account menu → add Register → published registration page → Save.  
3. Guest on Horizon/Hyper: open account avatar → confirm Register appears.  
4. After owner grants nav scopes: Confirm and add Register in Admin; re-check sheet.  
5. Confirm traditional themes + Header Register still work; OTP / checkout protection unchanged.
