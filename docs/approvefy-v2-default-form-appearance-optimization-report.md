# Approvefy V2 — Professional Default Form Appearance & Spacing Correction

**Branch:** `feature/approvefy-v2`  
**Store:** `test-kqnmlfaz.myshopify.com` (isolated preview only)  
**Date:** 2026-12-07  
**Method:** Authoritative `THEME_DEFAULTS` + storefront CSS fallbacks + behavioral tests. **No computer-use GUI automation. No silent rewrite of saved merchant themes.**

## Final default settings (mapped to existing schema)

| Setting | Value | Schema key / CSS |
|---------|-------|------------------|
| Form max width | **700px** | `containerMaxWidth` |
| Desktop card padding | **32px** | `cardPadding` |
| Mobile card padding | **20px** (cap) | CSS `min(var(--approvefy-card-padding), 20px)` @ ≤749px — **no new property** |
| Card radius | **12px** | `cardRadius` |
| Card border | **1px** | `cardLayout: card` → `--approvefy-card-border-width` |
| Card shadow | **Soft** | `cardShadow: soft` |
| Field spacing default | **Comfortable** | `spacingDensity` |
| Comfortable gap | **16px** | `--approvefy-field-stack-gap` (+ legacy `--approvefy-grid-gap`) |
| Compact gap | **8px** | `--approvefy-field-stack-gap` (+ legacy `--approvefy-grid-gap`) |
| Label → input | **8px** | base CSS (independent of density) |
| Input height | **44px** | `inputHeight` |
| Input horizontal padding | **12px** | base CSS |
| Input radius | **8px** | `inputRadius` |
| Input / label / button / description font | **14px** | size keys |
| Label weight | **500** | base CSS |
| Heading size | **28px** | `formTitleFontSize` |
| Description line-height | **1.6** | base CSS |
| Description → fields | **24px** | base CSS margin |
| Submit height | **44px** | `buttonHeight` |
| Submit top spacing | **24px** | base CSS |
| Submit radius | **8px** | `buttonRadius` |

Authoritative contract: `THEME_DEFAULTS` in `app/lib/theme-settings.ts` (new forms, empty normalize, Reset, template spreads, CSS var fallbacks).

## Confirmed spacing defects (before → after)

| Defect | Cause | Fix |
|--------|-------|-----|
| Form felt cramped | Defaults: `cardPadding: 20px`, `inputHeight: 36px`, label gap `6px`, submit `20px` | Raised professional defaults + CSS fallbacks |
| Label looked tight vs inputs | Hardcoded `margin-bottom: 6px` / `font-size: 13.5px` | **10px** gap; label size via `--approvefy-label-font-size` (14px) |
| Mobile padding same as desktop 32 | No mobile cap | ≤749px caps padding at **20px** without new schema key |
| Theme CSS layout fight (prior) | Theme redeclared `gap` / heights | Theme emits vars only; base owns margin stack |
| Storefront still cramped after defaults | Published `appearanceCss` baked old `--approvefy-grid-gap` / short input height | New aliases `--approvefy-field-stack-gap` / `--approvefy-control-height` with 24px / 44px fallbacks; margin stack + `!important` beats old gap/height rules |

Field-group spacing is **margin-based** via `--approvefy-field-stack-gap` (Comfortable **16** / Compact **8**); `row-gap: 0` so older published `gap:` rules cannot collapse or double-crush the stack.

## Merchant preservation

- Existing saved `themeSettings` JSON is **not** rewritten on deploy.
- Visual breathing room (stack gap / control height) applies via new CSS aliases even when older published CSS still sets legacy vars — no silent DB rewrite.
- Saved custom colors, fonts, radii, and intentional density after re-save still win through the theme var pipeline.
- Invalid/missing keys still normalize to the new `THEME_DEFAULTS`.

### Optional owner-approved reset (dev store only)

On `test-kqnmlfaz`, for a form that should adopt the new defaults:

1. Open Form Builder → Appearance.  
2. Click **Reset to theme defaults**.  
3. Review Live Preview.  
4. Save.

Do **not** run bulk DB updates without explicit owner approval.

## Changed files

- `app/lib/theme-settings.ts` — `THEME_DEFAULTS`
- `extensions-src/registration-form/styles/registration-form.css` — fallbacks, label/submit spacing, mobile padding cap, input/phone/button tokens
- `extensions/registration-form/assets/registration-form.css` — generated
- `app/components/FormBuilderLivePreviewField.tsx` — phone height fallback 44px
- `app/lib/form-builder-preview-viewport.ts` — mobile column-gap via stack-gap
- `tests/security/phase13e9/e10/e11/j7f` — 24/12 stack + budget
- `docs/approvefy-v2-default-form-appearance-optimization-report.md` — this file

## CSS size comparison

| Asset | Size | Notes |
|-------|------|-------|
| `registration-form.css` | **47557** bytes | Stack aliases + resilient spacing |
| Budget | ≤ **48500** | Raised for margin-stack / alias rules |
| JS assets | Unchanged budgets | — |

## Regression results

| Gate | Result |
|------|--------|
| Targeted e9/e10/e11/j7f + storefront build | See latest gate run |
| Commit / push / deploy | **Not performed** |

## Remaining manual browser checks

1. Hard-refresh storefront registration page; fields should show ~24px stack gaps and 44px controls without Reset.  
2. Toggle Compact in Appearance (then Save/publish); confirm ~12px stack.  
3. Resize to ~390px; confirm card padding caps near 20px, no overflow.  
4. Compare Admin Live Preview vs storefront after Save.
