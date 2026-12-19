# Approvefy V2 — Remove Legacy Customer Account Experience

> **Date:** 2026-12-08  
> **Branch:** `feature/approvefy-v2`  
> **Store:** `test-kqnmlfaz.myshopify.com`  
> **Commit / push / deploy / production:** **not performed**  
> **GUI / CDP:** **not used**  
> **Destructive migration / new permissions:** **none**

---

## Summary

Settings → Store → Customer account is now one compact Polaris card focused on the **Native Shopify account menu** (select menu, Add/Remove Register with confirm, status) plus **Show Log in / Sign up tabs**. The three-way Customer account experience dropdown and blue compatibility banners are removed. Custom Approvefy header dropdown rendering is retired on the storefront.

---

## Removed (UI)

- Customer account experience `s-select` and options: Shopify default / Approvefy account menu / Direct registration
- Large blue `tone="info"` compatibility / activation banners
- Separate Native Shopify account menu card (merged into Customer account)
- Unused Admin copy: experience labels/help, redirect-sign-in checkbox strings, disable-leaves-links note, Header Register wall of warnings tied to the dropdown

## Removed (storefront)

- `createApprovefyAccountMenu` / `syncApprovefyAccountMenu` / capability replace path
- Layout/overlap helpers only used by the injected dropdown
- `.approvefy-account-menu*` CSS from `header-register.css`
- Unused storefront translation keys: `account_menu_account_label`, `account_menu_welcome`, `account_menu_log_in`, `account_menu_trigger_aria`  
  (kept `account_menu_register` for Header Register + menu mutation label)

## Kept (compatibility — no silent merchant migration)

| Item | Behavior |
|---|---|
| Stored `customerAccountExperience` | Still read/written on save via `resolveCustomerAccountExperience` / dual-write with `redirectSignInLinksToFormPage` — UI no longer changes it |
| `approvefy_account_menu` | Leftover DOM cleaned; native `sign-in-url` + Header Register path (no custom dropdown) |
| `direct_registration` | Traditional header href patching preserved |
| `shopify_default` | No patching |
| Header Register app block | Optional fallback retained |
| Native menu Add/Remove Register | Confirm-gated; Orders/Profile preserved |
| OTP / checkout protection / approval / localization / post-login | Unchanged |
| No Shadow DOM / theme file edits / duplicate header buttons | Unchanged |

---

## Asset sizes

| Asset | Before | After |
|---|---:|---:|
| Liquid TAE | 84,342 | **84,342** (&lt; 95 KB) |
| `guest-checkout-guard.js` | 50,994 / 13,080 gzip | **44,198 / 11,093 gzip** |
| `header-register.css` | ~menu+register rules | **1,955 / 600 gzip** (Register only) |
| Storefront EN keys | 134 | **130** |

---

## Verification (actual)

| Check | Result |
|---|---|
| typecheck | **PASS** |
| lint | **PASS** |
| check:i18n | **PASS** (130 EN keys) |
| check:storefront / build:storefront | **PASS** |
| npm run build | **PASS** |
| Isolated tests | **1118/1118** |
| Rust `cargo test` | **7/7** |

---

## Manual verification (Horizon + Hyper on test-kqnmlfaz)

1. Admin → Settings → Store: confirm single Customer account card (no experience dropdown / blue banner).
2. Refresh menu status → Add Register (confirm) → sheet shows Register; Orders/Profile intact.
3. Remove Register (confirm) only removes registration items.
4. Themes with stored `direct_registration`: traditional account links still redirect when destination published.
5. Themes with stored `approvefy_account_menu`: no custom Approvefy dropdown; native sheet + Header Register / menu Register.
6. OTP login, checkout protection, and approval flows unchanged.
