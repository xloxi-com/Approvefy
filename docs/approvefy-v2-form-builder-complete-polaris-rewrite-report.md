# Approvefy V2 — Complete Form Builder Admin UI Rewrite (Shopify Polaris)

> **Date:** 2026-12-07  
> **Branch:** `feature/approvefy-v2`  
> **Status:** **LOCAL COMPLETE**  
> **Preview store:** `test-kqnmlfaz.myshopify.com` (isolated preview reused; no production access)  
> **Polaris:** CDN `polaris-2.js` + `@shopify/polaris-types` `^2.0.0`  
> **Baseline before rewrite:** **872** passing application tests  

---

## 1. Old presentation architecture removed

Removed Admin presentation debt that had accumulated from repeated CSS/layout patches:

| Removed | Why |
|---|---|
| `s-page inlineSize="large"` (full-width-with-whitespace) | Replaced with standard centered `inlineSize="base"` |
| Enable / Disable button pair for form activation | Replaced with native `s-switch` (same draft `enabled` semantics + Save Bar) |
| Ad-hoc General / Appearance button stack | Replaced with compact native `s-button-group` |
| Nested Form status / details headings inside plain `s-section` bodies | Native `heading` / `subheading` on `s-section` |
| Form elements custom header box + divider chrome (`padding="none"` + nested `s-box`) | Native section header + `slot="secondary-actions"` Add field |
| Appearance `SettingsCollapsibleSection` / decorative card shell | Native Polaris sections only |
| Version history bordered nested `s-box` cards | Native `s-section` + `s-divider` list |
| Inline preview CSS `scale()` of a fixed 1280px frame | Panel `layoutWidth` fit (device mode preserved; expanded modal keeps full device width) |
| Oversized preview clip/height machinery for scaled frames | Removed with the scale approach |
| Hardcoded English “Back” / “Last saved:” chrome | Localized `adminUi.back` / `fbUi.lastSavedLabel` |

Business logic, loaders, actions, Save Bar, DnD field editing, health check, version restore, appearance tokens, and storefront assets were **not** redesigned.

---

## 2. New native Polaris component architecture

```
s-page (inlineSize="base")
├── breadcrumb-actions → Back
├── header meta: status badge + last saved
└── form
    └── s-query-container
        └── s-grid @container >640px → 3fr 2fr (60/40), else 1fr
            ├── Left s-stack
            │   ├── s-button-group (General | Appearance)
            │   ├── [Basic plan banner]
            │   ├── General:
            │   │   ├── s-section Form status (s-switch + name)
            │   │   ├── s-section Form details (inputs)
            │   │   └── s-section Form elements (sortable rows + add menu)
            │   ├── Appearance: FormAppearancePanel (native sections)
            │   └── FormVersionHistoryPanel (native section)
            └── Right s-stack
                ├── FormHealthCheckPanel (s-section)
                └── sticky Live preview s-section
                    ├── device icon button-group + Expand + Test
                    ├── short preview notice
                    └── FormBuilderLivePreviewCanvas (fit-to-panel)
```

Components validated against Polaris App Home v2 docs/types: `s-page`, `s-section`, `s-grid`, `s-stack`, `s-box`, `s-query-container`, `s-button`, `s-button-group`, `s-badge`, `s-switch`, `s-text-field`, `s-text-area`, `s-checkbox`, `s-select`, `s-banner`, `s-modal`, `s-menu`, `s-icon`, `s-divider`, `s-heading`, `s-text`, `s-paragraph`, `s-color-field`, `s-number-field`.

Validator note: Shopify validate reported only known `preact/jsx-runtime` host noise (same as prior Form Builder Polaris work), not invalid props.

---

## 3. Changed files

| File | Change |
|---|---|
| `app/routes/app.form-builder.tsx` | Complete Admin page shell rewrite (header, nav, 60/40, status switch, sections) |
| `app/components/FormAppearancePanel.tsx` | Native Polaris section rebuild (dimensions, colours, typography, fields, buttons, advanced) |
| `app/components/FormVersionHistoryPanel.tsx` | Native section presentation; kept list/get/compare/`restorePreview` contracts |
| `app/components/FormBuilderLivePreviewCanvas.tsx` | Readable panel layout width; removed inline CSS scale transform |
| `app/lib/form-builder-admin-ui-i18n.ts` | Status/nav/last-saved keys; short preview notice across locales |
| `tests/security/phase13e2-form-builder-column-layout.test.mjs` | Assert `inlineSize="base"` + layoutWidth |
| `tests/security/phase13e3-form-builder-admin-polaris-cleanup.test.mjs` | Switch + button-group + base page |
| `tests/security/phase13e4-live-preview-polaris-cleanup.test.mjs` | Canvas no longer uses scale clip |
| `tests/security/phase13e-responsive-device-preview.test.mjs` | Canvas attribute expectations updated |
| `tests/security/phase13e5-form-builder-complete-polaris-rewrite.test.mjs` | **New** rewrite regressions |
| `docs/approvefy-v2-form-builder-complete-polaris-rewrite-report.md` | This report |

---

## 4. Removed CSS and wrappers

- No Admin `form-builder.css` / decorative page stylesheet (already absent; not reintroduced).
- Removed nested Form elements header padding wrapper / divider chrome.
- Removed Appearance collapsible card wrapper dependency on this page.
- Removed Version history `border="small base solid"` decorative boxes.
- Removed inline preview clip box + `transform: scale(...)` fit layer.

---

## 5. Retained functional CSS exceptions

| Exception | Why Polaris cannot replace it | Location |
|---|---|---|
| **Sticky Live preview** (`.fb-preview-sticky`) | App Home has no sticky layout prop | `app.form-builder.tsx` |
| **dnd-kit row transform / opacity** | Sortable requires transform/transition | `SortableFieldRow` in `app.form-builder.tsx` |
| **`touchAction: "none"`** on drag handle | Required for PointerSensor | Field drag handle |
| **Live preview shell overflow + layout width styles** | Device/panel sizing for storefront simulation | `FormBuilderLivePreviewCanvas.tsx` |
| **Injected storefront base + appearance CSS** | Merchant appearance fidelity | Live preview canvas |
| **`FORM_BUILDER_PREVIEW_RESPONSIVE_CSS`** | Mirrors storefront breakpoints via `data-fb-preview-mode` | `form-builder-preview-viewport.ts` via canvas |
| **`PREVIEW_PHONE_CSS` + theme input styles** | Storefront phone/field chrome in preview only | `FormBuilderLivePreviewField.tsx` |
| **Progress bar width `%`** | Multi-step preview fill | Live preview canvas |
| **`role="status" aria-live` wrapper** | Health results a11y live region | `FormHealthCheckPanel.tsx` |
| **`computePreviewFitScale` helper** | Kept in viewport lib for expanded/future use; inline canvas no longer applies CSS scale | `form-builder-preview-viewport.ts` |

---

## 6. Desktop and mobile layout behaviour

| Viewport / container | Behaviour |
|---|---|
| Centered page | `s-page inlineSize="base"` — standard Shopify page width, balanced margins |
| Container `> 640px` | `3fr 2fr` → **60% left / 40% right** |
| Container `≤ 640px` | Single column `1fr` stack |
| Right column | Form health above Live preview; left height cannot push preview down |
| Sticky preview | Desktop sticky rail (`top: 1rem`) via retained scoped CSS |
| Responsive syntax | No `minmax(..., ...)` commas inside `@container` branches |

Code/terminal verified. Manual visual browser verification left to the owner.

---

## 7. Preview sizing and overflow corrections

**Problem:** Fixed 1280px desktop frame + CSS scale made the form look tiny inside a large empty white panel.

**Rewrite approach:**

- Inline (`fitToPanel`): frame `layoutWidth = min(deviceViewport, availablePanelWidth)` — readable fit without CSS scale.
- `data-fb-preview-mode` still drives mobile breakpoint simulation CSS.
- Expanded modal: full device viewport widths (`fitToPanel={false}`).
- Merchant max-width, alignment, colours, fonts, and appearance CSS remain injected unchanged.
- Submit / step controls remain in the canvas DOM.
- No nested decorative Admin boxes around the canvas.

---

## 8. Preserved functionality

Preserved end-to-end:

- Form configuration, Save / Discard (App Bridge Save Bar only — no duplicate Save/Discard)
- Form activation draft semantics (switch → dirty → Save)
- Field editing, drag-and-drop, conditional logic, country requirements, advanced validation
- Customer metafield mapping, multi-step + progress bar, localization
- Test form, Form health, Version history (compare / restore-as-draft / concurrency via save generation)
- Templates, import/export entry points (unchanged elsewhere)
- Device previews (desktop / tablet / mobile / expand)
- Merchant appearance settings and live preview updates
- Plan restrictions, security / tenant isolation
- No backend redesign, migrations, storefront design changes, new dependencies, auth changes, commit/push/deploy

---

## 9. Regression test results

| Check | Result |
|---|---|
| Baseline before rewrite | **872** pass |
| Application tests after rewrite | **878** pass / **0** fail |
| `npm run typecheck` | Pass |
| `npm run lint` | Pass |
| `npm run check:i18n` | Pass (`I18N VERIFY PASS`) |
| `npm run check:storefront` | Pass |
| React Router / Vite build | Pass |
| Shopify Polaris validate (App Home v2) | Components accepted; preact jsx-runtime host noise only |
| Migrations / dependencies | None |
| Commit / push / merge / deploy | **Not performed** |

---

## 10. Remaining manual visual checks (owner)

1. Centered desktop page with balanced side margins (not full-bleed).  
2. 60/40 columns; health above preview; left scroll does not push preview down.  
3. Narrow container stacks to one column without horizontal overflow.  
4. Form status switch + badge match Enabled/Disabled draft state.  
5. General ↔ Appearance navigation keeps unsaved draft.  
6. All three device icons visible; selected device clear; expand + Test work.  
7. Inline preview readable (form + Submit visible); expanded preview for full device width.  
8. Appearance controls update Live preview immediately.  
9. Version history open/compare/restore-as-draft still correct.  
10. Save Bar still the only Save/Discard controls.  

---

## 11. Follow-up — card crop / column padding (2026-12-07)

Owner screenshot showed Form health / Live preview **cropped on the right** and **too-tight column gutter**.

| Cause | Fix |
|---|---|
| Column `s-box overflow="hidden"` clipped Polaris section cards | Removed; columns use `.fb-builder-col { min-width:0; max-width:100% }` so grid can shrink without clipping |
| `gap="base"` felt flush between 60/40 columns | Raised to native `gap="large"` |
| Health toolbar forced wide min-content (`space-between` inline row) | Compact `s-button-group` + stacked Check action |
| Sticky preview lacked width containment | `max-width:100%; min-width:0` on `.fb-preview-sticky` |

Related layout/regression tests: **59/59** pass.  
