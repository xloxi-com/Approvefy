# Approvefy V2 — Form Elements UX, Architecture & Reliability Upgrade

> **Date:** 2026-12-06  
> **Branch:** `feature/approvefy-v2`  
> **Dev store:** `test-kqnmlfaz.myshopify.com` (unchanged; no deploy)  
> **Production:** untouched (no push, commit, merge, deploy, or production DB writes)

---

## 1. Baseline

| Item | Value |
|---|---|
| Branch | `feature/approvefy-v2` |
| Pre-change isolated tests | **376/376 PASS** |
| Pre-change storefront JS | raw **158,243** / gzip **45,363** |
| Pre-change storefront CSS | raw **43,590** / gzip **7,964** |
| Uncommitted work | Preserved (large existing dirty tree; no stash/reset) |

---

## 2. Official Shopify documentation reviewed

- [Forms and saving](https://shopify.dev/docs/apps/design/user-experience/forms) — progressive disclosure; Save Bar; avoid huge modals
- [Accessibility](https://shopify.dev/docs/apps/build/accessibility) — keyboard, labels, focus, 44px targets
- [Migrate from Polaris React](https://shopify.dev/docs/apps/build/app-home/migrate-from-polaris-react) — incremental; no unrelated app-wide migration
- App Home / Polaris web components (search via Shopify skill) — `s-section`, `s-stack`, `s-menu`, `s-button`, form controls
- App design / layout / Built for Shopify principles (referenced via skill search)

Polaris MCP live discovery was unavailable this session; docs were loaded via Shopify skill `search_docs` + WebFetch. No invented component APIs.

---

## 3. Confirmed audit findings (with evidence)

| Finding | Evidence | Severity |
|---|---|---|
| Expanded settings tracked by **array index** (`expandedIndex`) | `app/routes/app.form-builder.tsx` (pre-fix `useState<number \| null>` + drag arithmetic) | **Bug / reliability** — reorder/delete could retarget wrong panel |
| DnD already used stable `sortKey` | `sortKey?: string` (~L450), `assignSortKeys`, `useSortable({ id: fieldId })`, React `key={field.sortKey}` | Architecture OK for drag; expand state lagged behind |
| Destructive actions inline on every row | Duplicate/delete tertiary buttons in collapsed row | UX density |
| Settings dumped all controls at once | Expanded panel showed help/width/options/file/step without progressive disclosure | UX (Shopify forms guidance) |
| Add field = flat `s-menu` list | No categories / search | UX |
| Phone dial clipping risk in narrow preview | Storefront `.custom-phone-country { min-width: 0 }` + wrapper `overflow: hidden`; preview injects full `registration-form.css` via `getStorefrontRegistrationBaseCss()` | **Bug** — long dials can visually clip (`+9…`) |
| `app/styles/form-builder.css` | **Deleted** in working tree (no remaining consumers found for this upgrade) | N/A |
| Save Bar | Single programmatic `useProgrammaticSaveBar` + `AppSaveBar` (`FORM_BUILDER_SAVE_BAR_ID`); expand-only not in dirty JSON | OK |
| Route size | ~3345+ lines in `app.form-builder.tsx` | Maintainability — partial extraction deferred for risk |

---

## 4. Architecture improvements

- **Expand identity:** `expandedSortKey` (field `sortKey`) replaces `expandedIndex`; drag/delete no longer remaps expand by index math.
- **Field categories module:** `app/lib/form-builder-field-categories.ts` for Add-field grouping.
- **Admin i18n:** new chrome strings + EN fallbacks; `formatFormBuilderCount`; safer deep merge of `fieldLabels` / `dateFormatLabels`.
- **Overflow actions:** Move up / Move down / Duplicate / Remove in `s-menu` (destructive off the primary row).
- **Progressive disclosure:** Label, placeholder (when applicable), Required, Show field first; type-specific controls under Advanced settings.
- **Add field:** category sections + search filter; singleton gate preserved; expand new field + focus label.
- Phone dial: `min-width: fit-content` / `max-content` so dials are not clipped.

No database migrations. `sortKey` remains builder-only (still omitted from storefront persistence validation).

---

## 5. UI / merchant UX improvements

- Form elements heading with live **field count** and **required count**
- Compact rows: drag | icon | truncating label (full `title`/a11y label) | required * | visibility toggle | overflow | chevron
- One expanded settings panel at a time (unchanged single-expand model, now identity-safe)
- Protected badge for default fields
- Categorized Add field picker with search

---

## 6. Bugs fixed

1. **Wrong expanded field after reorder/delete** — root cause: index-based expand state; fixed via `expandedSortKey`.
2. **Phone dial truncation in live preview** — root cause: flex `min-width: 0` on country column under `overflow: hidden` when preview loads storefront CSS; fixed with `min-width: fit-content` / dial `min-width: max-content` (storefront + preview scoped CSS).

---

## 7. Changed files (primary)

| Path | Role |
|---|---|
| `app/routes/app.form-builder.tsx` | Compact rows, expand identity, progressive settings, picker, counts |
| `app/components/FormBuilderLivePreviewField.tsx` | Dial non-truncation CSS |
| `app/lib/form-builder-admin-ui-i18n.ts` | New strings + count formatter + merge |
| `app/lib/form-builder-field-categories.ts` | **New** category helper |
| `extensions-src/registration-form/styles/registration-form.css` | Country `min-width: fit-content` |
| `extensions/registration-form/assets/registration-form.css` | Rebuilt |
| `tests/security/phase13-form-elements-ux.test.mjs` | **New** regression tests |
| `docs/approvefy-v2-form-elements-report.md` | This report |
| `docs/approvefy-v2-checkpoint.md` | Checkpoint update |

---

## 8. Regression tests added

`tests/security/phase13-form-elements-ux.test.mjs`:

- Expand by `sortKey` (not index); drag end does not touch expand index math
- Overflow move up/down actions
- Progressive disclosure markers
- Category picker + search wiring
- Phone dial non-ellipsis / fit-content contracts
- `sortKey` DnD identity + singleton add gate

---

## 9. Final verification

| Check | Result |
|---|---|
| isolated typecheck | PASS |
| isolated lint | PASS (0 errors; 9 pre-existing warnings) |
| isolated `build:storefront` | PASS |
| isolated `build` | PASS |
| isolated `npm test` | **385/385 PASS** (post phone-preview follow-up re-verify: **386/386** — see `docs/approvefy-v2-feature-gap-audit.md`) |

---

## 10. Admin bundle sizes

| Chunk | Size (bytes) |
|---|---:|
| `build/client/assets/app.form-builder-G0WySV0q.js` (this build) | **138,833** |

Prior same-day Vite client log listed `app.form-builder-DIfZYXlq.js` ≈ **134.96 kB**. Admin-only growth from row UX / picker / i18n. **No new npm dependencies.** No Polaris framework migration.

---

## 11. Storefront asset sizes (before → after)

| Asset | Before raw | After raw | Δ | Before gzip | After gzip | Δ |
|---|---:|---:|---:|---:|---:|---:|
| `registration-form.js` | 158,243 | **158,243** | 0 | 45,363 | **45,363** | 0 |
| `registration-form.css` | 43,590 | **43,720** | +130 | 7,964 | **8,036** | +72 |

Storefront JS unchanged (admin-only UX). CSS +130 B for dial `min-width: fit-content` (justified storefront fix for dial clipping).

---

## 12. Database changes

**None.**

---

## 13. Remaining limitations

- `app.form-builder.tsx` remains a large route; further extraction (`FormElementsPanel`, etc.) deferred to avoid risking unrelated dirty work.
- `s-text-field` focus-after-add uses a best-effort ref; web component focus APIs vary.
- Overflow `s-menu` per row: confirm keyboard/screen-reader behavior in Admin iframe (owner manual).
- Localized chrome strings for new keys fall back to English until translated packs are filled.
- Not all requested behavioral tests are full integration (no React Testing Library suite); new tests are strong source/contract + helper tests alongside existing suite.
- Visual / keyboard / 200% zoom verification is **owner-only**.

### Cross-check vs [Form builder audit](aa504bb3-c62c-448f-887a-8253f2eeea42)

| Audit item | Status |
|---|---|
| Index-based `expandedIndex` | **Fixed** → `expandedSortKey` |
| Orphan HEAD ellipsis in deleted `form-builder.css` | Historical only; working tree deleted / unused; dial uses `clip` + fit-content |
| Preview select missing `color: transparent` / `max-width: none` | **Fixed** in `PREVIEW_PHONE_CSS` (follow-up) |
| Defaults can be storefront-hidden | **Intentional per data contract** — `api.register` requires a field only when `enabled && required` (`resolveRequired`); hiding first/last/email opts out of that requirement (generated email path exists). Not locked without product change. |
| Only email required-locked in builder | Matches `LOCKED_REQUIRED_FIELD_TYPES` + `validateField`; first/last remain merchant-configurable |
| God-route extraction / orphan CSS git cleanup | Deferred (no commit requested) |

---

## 14. Manual verification checklist (owner)

1. Form elements header shows correct field / required counts.
2. Collapse/expand only via label or chevron — not via drag, visibility, or overflow.
3. Reorder a field while expanded → same field stays expanded; edit updates that field.
4. Delete / duplicate / move up / down from overflow; Discard restores saved config.
5. Add field → categorized list + search; singleton types cannot duplicate; new field expands with label focused.
6. Advanced settings hides help/width/options until opened.
7. Live preview phone shows full dial (e.g. `+94`, `+1242`) without `+9…` clipping on desktop and mobile preview widths.
8. Save / Discard / unsaved leave modal still work with Save Bar.
9. Narrow viewport / 200% zoom: no overlapping controls; labels truncate without hiding actions.

---

## 15. Safety confirmation

- No `git push`, commit, merge, deploy, or production changes.
- Work confined to `feature/approvefy-v2` local tree.
- Existing uncommitted work preserved.
