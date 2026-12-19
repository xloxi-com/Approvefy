# Approvefy V2 — Complete Appearance Functionality Audit & Fix

**Branch:** `feature/approvefy-v2`  
**Store:** `test-kqnmlfaz.myshopify.com` (isolated preview only)  
**Date:** 2026-12-07  
**Method:** Source inventory + behavioral handler/CSS/normalize tests. **No computer-use GUI automation.**

## 1. Field spacing — root cause and fix

### Root cause

Field spacing (`spacingDensity` Comfortable / Compact) updated draft state and emitted CSS variables (`--approvefy-grid-gap`, `--approvefy-field-gap`), but **Live Preview showed no visible change** because:

1. **Live Preview markup mismatch** — canvas used `<div id="custom-registration-form">` without `class="custom-registration-form-el"`. Storefront base CSS applies `display: grid` + gap only under `form.custom-registration-form-el .form-fields-grid`. Without that class, fields fell back to fixed `margin-bottom: 16px`, so `gap` (and spacing density) never applied.
2. **Hardcoded storefront gaps** — base CSS used `gap: 16px 16px` and mobile `gap: 14px` instead of `var(--approvefy-grid-gap)`, and `.custom-form-field { margin-bottom: 16px }` instead of `var(--approvefy-field-gap)`. Theme CSS set the vars, but base/mobile rules fought visibility and `--approvefy-field-gap` was unused.
3. **Low visual contrast** — Compact was previously `12px` vs Comfortable `16px` (4px), easy to miss even when wired.

### Fix applied

| Change | Detail |
|--------|--------|
| Live Preview form | `<form id="custom-registration-form" className="custom-registration-form-el" onSubmit={preventDefault}>` |
| Theme CSS | Grid `display` + `gap: var(--approvefy-grid-gap)`; field `margin-bottom: var(--approvefy-field-gap)` with grid children zeroed |
| Storefront CSS | `gap` / `margin-bottom` / mobile gap / company-tax address gap use CSS variables |
| Preview mobile CSS | `gap: var(--approvefy-grid-gap, 14px)` |
| Tokens | Compact **8px**, Comfortable **16px** (visible difference) |

Pipeline verified: Polaris select → sync `readSelectValue` → `patchTheme` → normalize → `buildThemeCss` / `resolveStorefrontAppearanceCss` → Live Preview + storefront snapshot CSS.

---

## 2. Complete Appearance control inventory (currently available UI)

| Section | Control | Theme key | Values / range | Status |
|---------|---------|-----------|----------------|--------|
| Appearance | Mode | `appearanceMode` | theme_inherit, custom | PASS |
| Appearance | Reset to theme defaults | — | → `THEME_DEFAULTS` | PASS |
| Appearance | Templates | template id | 5 premium templates | PASS |
| Dimensions | Max width | `containerMaxWidth` | 320–1500 px | PASS |
| Dimensions | Field spacing | `spacingDensity` | comfortable, compact | **PASS (fixed)** |
| Dimensions | Card layout | `cardLayout` | card, borderless | PASS |
| Dimensions | Card shadow | `cardShadow` | none, soft, medium | PASS |
| Dimensions | Card radius | `cardRadius` | 0–32 px | PASS |
| Dimensions | Card padding | `cardPadding` | 12–64 px | PASS |
| Colours | Card background | `cardBg` | hex | PASS |
| Colours | Card border | `cardBorder` | hex | PASS |
| Colours | Card text | `cardText` | hex | PASS |
| Colours | Heading | `headingColor` | hex | PASS |
| Colours | Description | `formDescriptionColor` | hex | PASS |
| Colours | Labels | `labelColor` | hex | PASS |
| Colours | Input background | `inputBg` | hex | PASS |
| Colours | Input text | `inputText` | hex | PASS |
| Colours | Input border | `inputBorder` | hex | PASS |
| Colours | Accent | `accentColor` | hex | PASS |
| Colours | Button background | `primaryButtonBg` | hex | PASS |
| Colours | Button text | `primaryButtonText` | hex | PASS |
| Colours | Error | `errorColor` | hex | PASS |
| Colours | Success | `successColor` | hex | PASS |
| Typography | Inherit font | `inheritThemeFont` | bool | PASS |
| Typography | Font family | `fontFamily` | catalog | PASS |
| Typography | Heading / Description / Label / Input / Button size | font size keys | clamped px | PASS |
| Typography | Desktop heading/description align | `formTitleTextAlign`, `formDescriptionTextAlign` | L/C/R | PASS |
| Typography | Mobile heading/description align | `*Mobile` | L/C/R | PASS |
| Fields | Input height / radius / border width | px keys | clamped | PASS |
| Fields | Border style | `inputBorderStyle` | solid, underline | PASS |
| Buttons | Style / height / width / radius | button keys | enums + px | PASS |
| Advanced | Custom CSS | `customCss` | string (form-builder) | PASS* |

**Panel counts:** 13 selects · 1 checkbox · 14 colour pickers · 13 px fields.

### Intentionally not in UI (not defects)

| Item | Classification |
|------|----------------|
| Form alignment control | **INTENTIONAL** (removed; backend `formAlign` defaults to center) |
| Form Health / device preview toolbar | **INTENTIONAL** (owner-removed) |
| Placeholder colour, font weight, input/button padding | **N/A** — no ThemeSettings / no panel control |

---

## 3. Settings that were not working correctly

| Setting | Issue | Severity |
|---------|-------|----------|
| Field spacing | Live Preview ignored density (markup + hardcoded CSS) | **Confirmed defect — fixed** |
| Field spacing (storefront mobile / base) | Hardcoded gaps could override / ignore theme vars | **Confirmed defect — fixed** |
| `--approvefy-field-gap` | Emitted but unused | Fixed (wired to margin-bottom) |

No other currently available Appearance control failed the automated CSS/normalize/handler contracts in this audit.

---

## 4. Confirmed fixes

1. Live Preview uses a **`<div class="custom-registration-form-el">`** (not `<form>`) so Shopify Admin form CSS cannot crush the 12-column grid.
2. Theme CSS includes **grid-column spans** with the 12-col grid (no crushed auto-placement flash).
3. Storefront + theme CSS use `--approvefy-grid-gap` / `--approvefy-field-gap`.
4. Compact `8px` / Comfortable `16px` tokens.
5. Live Preview stays **`visibility: hidden`** until base CSS + panel width are ready (refresh FOUC reduced).
6. Regression coverage in `phase13e9-appearance-functionality-audit.test.mjs`.

---

## 5. Live Preview ↔ storefront consistency matrix

| Control group | Draft → CSS | Live Preview | Storefront Liquid/CSS path | Status |
|---------------|-------------|--------------|----------------------------|--------|
| Field spacing | Distinct 8/16 vars | Form class + gap vars | Same vars in base + generated theme CSS | PASS |
| Dimensions (width/card) | Vars + layout rules | Shared `resolveStorefrontAppearanceCss` | Snapshot / `api.config` same resolver | PASS |
| Colours (custom mode) | Hex → CSS vars | Immediate after debounce for colours | Same | PASS |
| Typography / align | Vars + title/desc rules | Desktop vars; mobile via preview mode CSS | `@media` + preview mode mirror | PASS |
| Fields / buttons | Height, radius, style rules | Same CSS injection | Same | PASS |
| Theme inherit mode | Token fallbacks to Shopify theme vars | Same builder | Same | PASS |

**Browser visual confirmation:** NOT_TESTED (no GUI automation).

---

## 6. Save / Discard verification

| Check | Result | Evidence |
|-------|--------|----------|
| Dirty detection includes `spacingDensity` | PASS | `themeSettingsEqual` |
| Discrete spacing not debounced | PASS | `themePreviewNeedsDebounce` false |
| Reset restores comfortable default | PASS | e9 reset test |
| Rapid compact↔comfortable keeps latest | PASS | e9 rapid patch test |
| Save Bar / discard wiring | PASS* | Prior e8 + form-builder contracts |
| App Bridge Save Bar hide animation | NOT_TESTED (GUI) | — |

---

## 7. Changed files

- `app/lib/theme-settings.ts`
- `app/components/FormBuilderLivePreviewCanvas.tsx`
- `app/lib/form-builder-preview-viewport.ts`
- `extensions-src/registration-form/styles/registration-form.css`
- `extensions/registration-form/assets/registration-form.css` *(generated)*
- `tests/security/phase13e9-appearance-functionality-audit.test.mjs` *(new)*
- `tests/security/phase13e8-form-builder-complete-functional-audit.test.mjs`
- `docs/approvefy-v2-complete-appearance-functionality-audit-report.md` *(this file)*

---

## 8. Asset size comparison

| Asset | Before → After (build log) | Delta |
|-------|----------------------------|------:|
| `registration-form.css` | 45265 → 46190 bytes | **+925 B** |
| `registration-form.js` | rebuild unchanged logic | 181112 minified |
| `guest-checkout-guard.js` | rebuild | 39117 |
| `registration-form-upload.js` | rebuild | 5377 |

CSS growth is from `var(--approvefy-…)` usage (spacing wiring). No new JS dependencies.

---

## 9. Full regression results

| Gate | Result |
|------|--------|
| `npm test` | **933 pass / 0 fail** (was 916; +17 appearance audit tests) |
| Rust `cargo test` (`checkout-validation`) | **7 / 0** |
| `npm run typecheck` | PASS |
| `npm run lint` | PASS |
| `npm run check:i18n` | PASS |
| `npm run check:storefront` | PASS |
| `npm run build` | PASS |
| Isolated preview (`test-kqnmlfaz`) | Active (`run-shopify-dev-isolated`) |
| Commit / push / deploy | **Not performed** |

---

## 10. Remaining manual browser checks (isolated preview)

1. Appearance → Field spacing: switch Compact ↔ Comfortable and confirm Live Preview field gaps change immediately.
2. Save Compact, reload Form Builder, confirm Compact remains selected and preview stays tight.
3. Discard after switching spacing; confirm previous density restores.
4. Publish/save and open storefront registration page; confirm Compact/Comfortable match Admin preview.
5. Spot-check one colour, one input height, and button outline style on Live Preview.

---

## Automated vs browser

| Layer | Status |
|-------|--------|
| Automated (handlers, tokens, CSS vars, markup, storefront source, gates) | **Complete** |
| Browser / visual spacing judgment / App Bridge Save Bar | **NOT_TESTED** |

Legend: `PASS` = automated behavioral evidence · `PASS*` = wiring + prior coverage · `NOT_TESTED` = requires browser · `INTENTIONAL` / `N/A` = not current UI.
