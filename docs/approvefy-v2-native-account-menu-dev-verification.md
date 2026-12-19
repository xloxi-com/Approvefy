# Approvefy V2 — Native Account Menu Dev Verification

> **Date:** 2026-12-08  
> **Branch:** `feature/approvefy-v2`  
> **Store:** `test-kqnmlfaz.myshopify.com` only  
> **Commit / push / deploy / production TOML:** **not performed**  
> **GUI / CDP:** **not used**  
> **Menu mutation:** **not executed** (merchant confirm still required)

---

## Official scope verification (Admin GraphQL 2026-10)

| API | Required scope (docs) | Source |
|---|---|---|
| `Menu` / `menus` query | `read_online_store_navigation` | [Menu object](https://shopify.dev/docs/api/admin-graphql/2026-10/objects/Menu) |
| `menuUpdate` mutation | `write_online_store_navigation` | [menuUpdate](https://shopify.dev/docs/api/admin-graphql/2026-10/mutations/menuUpdate) |

---

## Isolated development configuration (owner-authorized)

### Staging TOML (`shopify.app.staging-dev.toml`) — **updated this session**

```
scopes = "…,read_online_store_navigation,…,write_online_store_navigation,…"
```

Both navigation scopes are declared **only** in staging-dev.

### Production TOML (`shopify.app.toml`)

**Unchanged.** No `read_online_store_navigation` / `write_online_store_navigation`.

### Live grants on `test-kqnmlfaz` (GraphQL `currentAppInstallation.accessScopes`)

CLI reported: `Access scopes auto-granted: … read_online_store_navigation … write_online_store_navigation …`

Probe confirmed both handles present. **`missingNavigationScopes: []`**.

---

## GraphQL verification results (actual)

| Check | Result |
|---|---|
| `read_online_store_navigation` | **Granted** |
| `write_online_store_navigation` | **Granted** |
| `menus` query | **OK** (no Access denied) |
| `customer-account-main-menu` | **Present** — `gid://shopify/Menu/245895659567`, default, **Orders** + **Profile** only |
| Registration page | `gid://shopify/Page/125838557231` handle `customer-registration` **published** |
| Destination | `/pages/customer-registration` |
| Experience metafield | `approvefy_account_menu` |
| Register link on menu | **Not present yet** (awaiting merchant Confirm in Admin) |
| Native component / Shadow DOM / theme edits | **None** |

---

## Add / Remove Register — contracts (enabled, confirm-gated)

| Behavior | Status |
|---|---|
| Add Register button | **Enabled** when scopes granted + page published + link missing |
| Opens confirm modal before write | **Yes** (`commandFor` → Confirm and add Register) |
| Server requires `confirm=1` | **Yes** (`confirmation_required` otherwise) |
| Duplicate prevention | **Yes** (`appendRegisterLinkIfMissing` / fingerprint) |
| Preserve Orders / Profile / IDs / nesting | **Yes** |
| Remove Register | Confirm modal; removes only registration matches |
| Disable experience | **Does not** auto-remove menu links |

**No `menuUpdate` was run in this session** — merchant must open Admin → Store → Native Shopify account menu → **Add Register link** → confirm.

### If Admin still shows a permission banner after refresh

1. Open Preview URL: `https://admin.shopify.com/store/test-kqnmlfaz/apps/d915bdc3b1b08393f68636970989c5e8?dev-console=show`
2. Accept any updated access-scope prompt for Approvefy on **test-kqnmlfaz only**.
3. Settings → Store → **Refresh menu status**.
4. **Add Register link to menu** → **Confirm and add Register**.

(On this restart, CLI auto-granted scopes on the development store; no extra OAuth step was required.)

---

## Regression / builds (actual this session)

| Check | Result |
|---|---|
| `npm run typecheck` | **PASS** |
| `npm run lint` | **PASS** |
| `npm run check:i18n` | **PASS** (134 EN storefront keys) |
| `npm run check:storefront` | **PASS** |
| `npm run build:storefront` | **PASS** (guard **50,994** bytes) |
| Isolated tests (`run-isolated` + `tests/**/*.test.mjs`) | **1118/1118** pass, 0 fail, 0 skipped |
| Rust `cargo test` (checkout-validation) | **7/7 PASS** |
| Liquid TAE | **84,342** (&lt; 95 KB) |
| `guest-checkout-guard.js` | **50,994 / 13,080 gzip** |
| Isolated Shopify preview | **Running** (kept up for Horizon/Hyper manual QA) |

---

## Manual owner verification (Horizon + Hyper)

Preview remains running for storefront password-walled checks:

### Signed out — desktop & mobile (~390px)
1. Theme preview (Horizon MAIN and/or Hyper DEMO).
2. Account avatar → Shopify sheet (OTP / Shop / social unchanged).
3. After merchant confirms Add Register: **Register** → `/pages/customer-registration`.
4. Orders / Profile still present; no duplicate Approvefy header Account dropdown.
5. Cart / search unaffected.

### Signed in — desktop & mobile
1. Complete Shopify OTP; return via `sign-in-url` / `return_to` if configured.
2. Checkout protection / approval workflows unchanged.

### Experience off
1. Set Customer account experience to **Shopify default** → Save.
2. Register link remains until **Remove Register link** (confirm) or Content → Menus.

---

## Remaining limitations

1. Hyper DEMO theme File API may still be ACCESS_DENIED; use docs + Horizon MAIN for structure.  
2. Visual Horizon/Hyper sheet QA not run in-agent (password wall; no GUI automation).  
3. Register link not written until merchant confirms in Admin.
