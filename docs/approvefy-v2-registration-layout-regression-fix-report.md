# Approvefy V2 — Registration Form Layout Regression Fix

**Branch:** `feature/approvefy-v2`  
**Store:** `test-kqnmlfaz.myshopify.com` (isolated preview only)  
**Date:** 2026-12-07  
**Method:** Source diff + behavioral CSS/normalize tests. **No computer-use GUI automation.**

## 1. Exact regression root cause

The Field spacing fix correctly introduced `--approvefy-grid-gap` / `--approvefy-field-gap`, but **`buildThemeCss()` also re-declared the full 12-column layout** with high-specificity `#custom-registration-form` / `#custom-registration-container` selectors:

- `display: grid` + `grid-template-columns: repeat(12, …)`
- Default `grid-column: span 12` + `min-width: 0`
- `field-w-30/50/100` span overrides
- `#custom-registration-container .custom-form-field { margin-bottom: var(--approvefy-field-gap) }`

That duplicated authority already owned by `registration-form.css` and created:

| Symptom | Mechanism |
|---------|-----------|
| Crushed / clipped phone input in Live Preview | Extra `min-width: 0` + layout fights in the flex phone row |
| Crowded / uneven Compact spacing | ID-level `margin-bottom` competed with grid `gap` (and nested fields) |
| Risk of wrong column behaviour | Theme CSS re-asserting spans instead of leaving `field-w-*` to base CSS |

**Valid parts kept:** gap CSS variables, Compact `8px` / Comfortable `16px` tokens, Live Preview `<div class="custom-registration-form-el">` (no Admin `<form>` FOUC), preview ready visibility gate.

**Note on screenshots:** Admin showed Blank registration form; storefront showed B2B Company — different form configs. Full-width stacked fields on B2B are expected when fields are `field-w-100`. Side-by-side First/Last Name only when `field-w-50` is configured.

---

## 2. Previous versus corrected layout

| Layer | Broken (post spacing fix) | Corrected |
|-------|---------------------------|-----------|
| Theme CSS | Re-declared grid + spans + field margins | **Only** `gap: var(--approvefy-grid-gap)` |
| Base CSS | Owns grid + `field-w-*` + label 6px | Unchanged ownership; gap uses CSS vars |
| Live Preview | Div + class (good) but theme layout CSS fought it | Same div/class; theme no longer overrides columns |
| Submit | Preview lacked `form-final-step` | `custom-submit-btn form-final-step` + `> .custom-submit-btn { margin-top: 20px }` |

---

## 3. Field width corrections

- Default direct children remain **`grid-column: span 12`** (full width) in base CSS.
- Half-width only via configured **`field-w-50`** (span 6); **`field-w-30`** span 4; **`field-w-100`** span 12.
- Theme CSS no longer forces spans — no automatic First/Last side-by-side unless the form config sets width 50.

---

## 4. Spacing and padding corrections

| Concern | Contract |
|---------|----------|
| Comfortable field-group gap | `16px` via `--approvefy-grid-gap` |
| Compact field-group gap | `8px` via `--approvefy-grid-gap` |
| Label → input | Fixed **`6px`** (not tied to density) |
| Input horizontal padding | `0 12px` (unchanged) |
| Card padding | `--approvefy-card-padding` (unchanged by density) |
| Grid children margins | `margin-bottom: 0` so **gap alone** spaces field groups |
| Submit separation | **`20px`** `margin-top` (independent of Compact/Comfortable) |

---

## 5. Phone selector verification

| Check | Result |
|-------|--------|
| `.custom-phone-field` / wrapper `width: 100%` | PASS (base CSS) |
| Country `flex-shrink: 0` + dial `nowrap` | PASS |
| Tel input `flex: 1 1 auto` | PASS |
| Preview scoped `.approvefy-preview-phone` full width | PASS |
| Theme CSS no longer forces field `min-width: 0` spans | PASS (removed) |

---

## 6. Appearance consistency matrix

| Control | Density change affects it? | Status |
|---------|----------------------------|--------|
| Field spacing Comfortable/Compact | Yes (intended) | PASS |
| Max width / card radius / padding / shadow / layout | No | PASS |
| Colours | No | PASS |
| Typography / text align | No | PASS |
| Input height / radius / border | No | PASS |
| Button style / height / width / radius | No | PASS |
| Custom CSS / Reset defaults | Intact | PASS |
| Preview ↔ storefront same `resolveStorefrontAppearanceCss` | Same resolver | PASS* |
| Same form ID / revision comparison in browser | NOT_TESTED (GUI) | — |

---

## 7. Changed files

- `app/lib/theme-settings.ts` — remove layout duplication; keep gap var application
- `app/components/FormBuilderLivePreviewCanvas.tsx` — `form-final-step` on submit
- `extensions-src/registration-form/styles/registration-form.css` — submit margin for direct child
- `extensions/registration-form/assets/registration-form.css` — generated
- `tests/security/phase13e9-appearance-functionality-audit.test.mjs` — assert theme does not re-declare grid
- `tests/security/phase13e10-registration-layout-regression.test.mjs` — new
- `docs/approvefy-v2-registration-layout-regression-fix-report.md` — this file

---

## 8. Asset size comparison

| Asset | This rebuild | Notes |
|-------|--------------|-------|
| `registration-form.css` | 45310 → **46235** bytes | +submit selector; gap vars retained |
| `registration-form.js` | 181112 minified | unchanged logic |
| `guest-checkout-guard.js` | 39117 | unchanged |
| `registration-form-upload.js` | 5377 | unchanged |

No new dependencies.

---

## 9. Full regression results

| Gate | Result |
|------|--------|
| `npm test` | **942 pass / 0 fail** (was 933; +9 layout regression tests) |
| Rust `cargo test` | **7 / 0** |
| `npm run typecheck` | PASS |
| `npm run lint` | PASS |
| `npm run check:i18n` | PASS |
| `npm run check:storefront` | PASS |
| `npm run build` | PASS |
| Isolated preview | Active (`test-kqnmlfaz`) |
| Commit / push / deploy | **Not performed** |

---

## 10. Remaining manual browser checks

1. Open the **same** form ID in Form Builder Live Preview and its storefront page; confirm widths match field config (`field-w-50` only when set).
2. Toggle Compact ↔ Comfortable; confirm only vertical field-group gap changes; label→input and card padding stay put.
3. Confirm phone flag + dial + input fill the field width without clipped placeholder.
4. Confirm Submit sits ~20px below the last field in both preview and storefront.
5. Hard refresh Admin Form Builder; confirm no crushed-grid flash.

Legend: `PASS` = automated · `PASS*` = shared pipeline · `NOT_TESTED` = browser-only.
