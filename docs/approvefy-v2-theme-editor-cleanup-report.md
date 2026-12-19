# Approvefy V2 — Theme Editor Settings Cleanup Report

> **Date:** 2026-12-07  
> **Branch:** `feature/approvefy-v2`  
> **Environment:** isolated `test-kqnmlfaz` / local verification only  
> **Visual verification:** **not performed** (no Computer Use, CDP, or browser GUI)  
> **Commit / push / deploy:** **not performed**

---

## Summary

Theme App Extension Theme Editor settings were simplified so Approvefy Admin + storefront metafield snapshots are the single merchant-facing configuration source. Native Shopify enable / Manage app / Remove block controls remain. Legacy `block.settings.*` values still present in saved theme JSON continue to be read for backward compatibility; they no longer appear as editable Theme Editor controls.

---

## Removed Theme Editor settings

### App Embed (`blocks/app-embed.liquid`)

Schema is now a single guidance paragraph. Removed from schema (no longer editable in Theme Editor):

| Setting ID | Former purpose |
|---|---|
| `enable_custom_registration` | Enable custom registration form |
| `pending_message` | Pending approval message (EN) |
| `pending_message_fr` | Pending approval message (FR) |
| `form_id` | Form to display |
| `redirect_guests_from_checkout` | Redirect guests from checkout / Buy it now |
| `block_logged_in_without_tag` | Redirect customers without approved tag |
| `guest_checkout_redirect_url` | Registration form page URL |
| `checkout_blocked_message` | Popup message |
| `approved_tag` | Approved tag |

Native App Embed enable/disable toggle is unchanged (Shopify-owned).

### Registration Form app block (`blocks/registration-form.liquid`)

Kept:

- Paragraph guidance (Form Builder ownership)
- `form_id` (optional text; empty → default form)

Removed from schema:

| Setting ID | Former purpose |
|---|---|
| `heading` | Form heading |
| `description` | Form description |
| `pending_message` | Pending message (EN) |
| `pending_message_fr` | Pending message (FR) |

No hardcoded form dropdown. Shopify Theme App Extension schema does not provide a dynamic Admin-backed form selector; optional Form ID text preserves multi-form support.

### Header Register app block (`blocks/header-register.liquid`)

Schema is guidance-only. Removed from schema (legacy reads retained):

| Setting ID | Former purpose |
|---|---|
| `label` | Custom Register label |
| `registration_path` | Custom destination path |
| `style` | `auto` / `icon` / `text` presentation |

---

## Compatibility handling

| Concern | Behavior |
|---|---|
| Existing theme JSON with removed setting keys | Liquid/JS still reads `block.settings.*` when present |
| `enable_custom_registration == false` | Still disables form asset load (explicit false preserved) |
| Checkout toggles in theme | Apply **only when** `checkout_guard` metafield is absent; never re-enable after Admin `false` |
| Redirect URL / popup / approved tag | Admin metafield wins when set; legacy theme params fill blanks only |
| Registration Form heading/description | Snapshot first; legacy theme values only if snapshot copy blank |
| Pending messages | Admin/translations primary; legacy EN/FR theme strings merge only when non-empty |
| Header Register label | Legacy locked label kept; otherwise localized via `translateGuard('registerNow')` |
| Header Register destination | `checkout_guard.guestCheckoutRedirectUrl` → legacy path → page handle default |
| Block handles / extension identity | Unchanged (`registration-form`, app-embed, registration-form, header-register) |
| Auto-inject Register vs merchant block | Merchant block wins; duplicates removed |
| New template/embed writes | Empty App Embed settings; Registration Form payload writes `form_id: ""` only |
| `syncAppEmbedCheckoutGuardSettings` | Still mirrors Admin guard into theme JSON keys for installs without a readable metafield snapshot — **non-authoritative** when metafield present |

### Release blockers

**None.** All identified legacy overrides are preserved via Liquid/JS reads of saved theme JSON. Customized merchant theme files were not modified or deleted.

---

## Configuration ownership (single source of truth)

| Concern | Owner |
|---|---|
| Form fields, heading, description, appearance | Form Builder → `storefront_form` snapshot |
| Approval messaging / pending copy | Approval Settings + Language settings |
| Checkout guest/logged-in intercept, approved tag, popup | Checkout Protection → `checkout_guard` metafield |
| Registration destination / account redirect | Store Settings → `checkout_guard` (+ related Admin settings) |
| Localized Register label | Language / storefront translation packs |
| Theme Editor | Embed on/off + optional Form ID + guidance only |

Theme Editor must not independently override Admin security settings when a metafield snapshot is present. Explicit `false`, intentional empty values, and saved translations remain intact. Missing/stale storefront snapshots do not weaken the Rust Cart & Checkout Validation Function (server-side).

---

## Asset sizes (exact)

Measured on `extensions/registration-form` after storefront rebuild.

| Asset class | Before (prior checkpoint) | After | Δ |
|---|---:|---:|---:|
| Liquid (all `.liquid`) | 83,145 B | **84,172 B** | +1,027 |
| Liquid budget | 102,400 B | 102,400 B | under limit |
| `guest-checkout-guard.js` | 45,051 B | **45,449 B** | +398 |
| `registration-form.js` | 178,016 B* | **178,016 B** | 0 |
| `registration-form-upload.js` | 5,377 B* | **5,377 B** | 0 |
| JS assets total | — | **228,842 B** | — |
| `registration-form.css` | — | **47,556 B** | — |
| `header-register.css` | — | **1,951 B** | — |
| `guest-checkout-guard.css` | — | **3,501 B** | — |
| CSS assets total | — | **53,008 B** | — |

\*JS before sizes from last storefront build prior to this cleanup’s guard label-sync change; Liquid before from TAE size-optimization checkpoint.

---

## Automated verification (actual results)

| Check | Result |
|---|---|
| `npm run typecheck` | **PASS** |
| `npm run lint` | **PASS** (0 errors) |
| `npm run check:i18n` | **PASS** (`I18N VERIFY PASS`, 128 EN keys) |
| `npm run check:storefront` | **PASS** |
| `npm run build` | **PASS** |
| `node scripts/run-isolated.cjs -- npm test` | **1096/1096 PASS**, **0 skipped**, **0 failed** |
| Rust `cargo test` (checkout-validation) | **7/7 PASS** |
| New contract: `theme-editor-cleanup-contract.test.mjs` | **7/7 PASS** (included in 1096) |

Baseline before this phase: **1089/1089** isolated (+7 cleanup contracts → 1096).

No new dependencies, migrations, or API scopes.

---

## Owner manual verification checklist

Not claimed as done. Owner should verify on `test-kqnmlfaz` Theme Editor + storefront:

1. [ ] App Embed: only guidance + native enable toggle; enable/disable still loads/unloads Approvefy
2. [ ] Registration Form block: Form ID + guidance only; blank Form ID → default form
3. [ ] Custom Form ID → correct form; invalid/deleted/disabled form → safe failure UX
4. [ ] Form heading/description/appearance match Form Builder (not Theme Editor)
5. [ ] Pending/translated messages match Language + Approval Settings (8 languages)
6. [ ] Checkout Protection from Admin still blocks guests / unapproved customers
7. [ ] Legacy theme JSON with old embed toggles: when metafield present, Admin wins (including false)
8. [ ] Legacy theme with `enable_custom_registration: false` still suppresses form assets
9. [ ] Account icon redirect + Header Register block (no duplicate Register links)
10. [ ] Desktop text / mobile icon Register; no cart overlap
11. [ ] Theme Editor design mode does not intercept checkout
12. [ ] Missing/stale `storefront_form` / `checkout_guard` snapshots do not weaken server-side validation
13. [ ] Save in Admin → storefront reflects config without Theme Editor edits
14. [ ] Extension still listed under same handles; deep links to App Embed still work

---

## Files touched (this cleanup)

- `extensions/registration-form/blocks/app-embed.liquid`
- `extensions/registration-form/blocks/registration-form.liquid`
- `extensions/registration-form/blocks/header-register.liquid`
- `extensions/registration-form/snippets/checkout-guard-early.liquid`
- `extensions/registration-form/snippets/registration-form-embed.liquid`
- `extensions-src/registration-form/guest-checkout-guard.js` (+ rebuilt asset)
- `app/lib/theme-app-embed.server.ts`
- `app/lib/theme-registration-template.server.ts`
- `tests/security/theme-editor-cleanup-contract.test.mjs` (new)
- `tests/security/header-register-placement.test.mjs`
- `docs/approvefy-v2-checkpoint.md`
- `docs/approvefy-v2-theme-editor-cleanup-report.md` (this file)
