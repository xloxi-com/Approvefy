# Approvefy V2 — Form Builder Admin UI Polaris Cleanup

> **Date:** 2026-12-07  
> **Branch:** `feature/approvefy-v2`  
> **Status:** **LOCAL COMPLETE**  
> **Preview store:** `test-kqnmlfaz.myshopify.com`  
> **Polaris:** CDN `polaris-2.js` + `@shopify/polaris-types` `^2.0.0`

---

## 1. Scope

Admin Form Builder chrome only (`app/routes/app.form-builder.tsx` + Form Builder admin panels/components).

**Out of scope (preserved):**

- Storefront extension CSS/JS/Liquid  
- Merchant appearance tokens / live-preview storefront simulation  
- Import/Create modals (already Polaris-redesigned)  
- Backend, migrations, dependencies  

---

## 2. Removed / replaced custom Admin chrome

| Removed | Replacement |
|---|---|
| Field-row `<span>` with `fontWeight`, `textOverflow: ellipsis`, `whiteSpace: nowrap`, `minWidth` | `<s-text type="strong">` inside `<s-box minInlineSize="0" overflow="hidden">` |
| Field grid `auto minmax(0, 1fr) auto` | `auto 1fr auto` + Polaris overflow box on the label cell |
| Form health bordered `s-box` card chrome | Native `<s-section heading={…}>` |
| Live preview nested `<s-heading>` + large `s-paragraph` spacing | `<s-section heading={…}>` + compact `s-text color="subdued"` |
| Sticky rule width/max-width/min-width duplication | Sticky-only rule; column `s-box` owns width containment |
| Column `maxInlineSize="100%"` redundancy | `minInlineSize="0" overflow="hidden"` only |
| Preview shell `overflow: hidden` (clipped vertically) | `overflowX` contain + `overflowY: visible` |

No decorative shadows, hardcoded Admin colors, or custom class-based cards were present beyond the above.

---

## 3. Retained functional CSS exceptions

| Exception | Why Polaris cannot replace it | Location |
|---|---|---|
| **Sticky Live preview** (`.fb-preview-sticky`, `position: sticky; top: 1rem`) | App Home web components have no sticky layout prop | `app.form-builder.tsx` |
| **dnd-kit row transform / opacity** | Drag-and-drop requires transform/transition on the sortable node | `SortableFieldRow` in `app.form-builder.tsx`; `CompanyTaxInformationEditor` |
| **`touchAction: "none"`** on drag handle | Required for PointerSensor / touch drag | Field drag handle |
| **Live preview fit-to-panel shell / clip / frame styles** | Device viewport scaling (1280/768/390) + ResizeObserver fit; clip uses `ceil` height + `overflowY: visible` to avoid bottom clipping | `FormBuilderLivePreviewCanvas.tsx` |
| **Injected storefront base + appearance CSS** | Merchant-customizable form appearance simulation | `FormBuilderLivePreviewCanvas.tsx` |
| **`FORM_BUILDER_PREVIEW_RESPONSIVE_CSS`** | Mirrors storefront `@media` rules inside the scaled frame | `form-builder-preview-viewport.ts` via canvas |
| **`PREVIEW_PHONE_CSS` + theme input styles** | Storefront phone/field chrome in the preview only | `FormBuilderLivePreviewField.tsx` |
| **Progress bar width `%`** | Visual fill for multi-step preview | Live preview canvas |
| **`role="status" aria-live` wrapper** | Live region for health results (a11y) | `FormHealthCheckPanel.tsx` |

These exceptions are **not** Admin chrome restyling; they enable DnD, sticky preview, or storefront appearance fidelity.

### Live Preview chrome (follow-up)

- Single `s-section` for Live Preview; toolbar uses compact `gap="small-200"` + responsive `s-stack` / `s-query-container`.
- Desktop / Tablet / Mobile / Expand are **icon-only** (`desktop` / `tablet` / `mobile` / `maximize|minimize`) with `accessibilityLabel`.
- Test remains icon + text (`play` + label).
- No decorative Admin borders/shadows/background wrappers around the preview canvas.

---

## 4. Layout

- Desktop: `@container (inline-size > 640px) 3fr 2fr` on `s-page inlineSize="large"` (**60% builder / 40% health+preview**)  
- Mobile: single column (`1fr`)  
- Left: Form status / details / elements / Version history  
- Right: Form health → Live preview (same 40% column width; sticky where supported)  
- No `minmax(…)` commas inside `@container` branches (Polaris delimiter bug)  
- No visible `1280 × 800` viewport label; dimensions remain in icon `accessibilityLabel` only  

---

## 5. Changed files

| File | Change |
|---|---|
| `app/routes/app.form-builder.tsx` | Polaris field labels; sectioned preview; sticky CSS trimmed; column boxes |
| `app/components/FormHealthCheckPanel.tsx` | Native `s-section` |
| `app/components/FormBuilderLivePreviewCanvas.tsx` | Overflow X/Y split to stop vertical clipping |
| `tests/security/phase13e2-form-builder-column-layout.test.mjs` | Overflow assertion update |
| `tests/security/phase13e3-form-builder-admin-polaris-cleanup.test.mjs` | **New** cleanup regressions |
| `docs/approvefy-v2-form-builder-admin-polaris-cleanup-report.md` | This report |

---

## 6. Verification

| Check | Result |
|---|---|
| Application tests | **867 pass / 0 fail** (863 baseline + cleanup/layout regressions) |
| `npm run typecheck` | Pass |
| `npm run lint` | Pass |
| `npm run check:i18n` | Pass (`I18N VERIFY PASS`) |
| `npm run check:storefront` | Pass (assets unchanged) |
| Shopify validate (Polaris App Home v2) | Components validated: `s-page`, `s-query-container`, `s-grid`, `s-box`, `s-section`, `s-text`, `s-badge`, `s-button` (preact jsx-runtime noise only) |
| Migrations / dependencies | None |
| Commit / push / deploy | Not performed |

---

## 7. Manual visual checks

1. Desktop two-column layout intact; health above preview.  
2. Field labels render as native Polaris strong text; badges unchanged.  
3. Preview scales without vertical clipping or large empty gaps.  
4. Sticky preview still works while scrolling the left column.  
5. Appearance / storefront look in Live preview unchanged.  
