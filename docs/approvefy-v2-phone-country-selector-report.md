# Approvefy V2 — Phone Country Selector: Unified Native Premium Input

> **Date:** 2026-12-06  
> **Branch:** `feature/approvefy-v2`  
> **Dev store:** `test-kqnmlfaz.myshopify.com`  
> **Production:** untouched (no push, deploy, merge, or production writes)

---

## 1. Goal

Keep the **native HTML `<select>`** architecture (OS/browser-managed picker) and fix presentation so country + phone read as **one premium international phone input**, not two full-width rows.

Closed face: `[ Flag | +94 | Chevron ] | [ Phone number ]`  
Opened: native picker with full dial + localized country names.

---

## 2. Architecture (unchanged native picker)

```
.custom-phone-field
  └── .custom-phone-wrapper          ← single outer border / radius / focus-within
        ├── .custom-phone-country    ← compact left column (intrinsic width)
        │     ├── .custom-phone-country-face (aria-hidden)  ← flag + dial + chevron
        │     ├── <select class="custom-phone-country-select" opacity:0 overlay>
        │     │     name="phoneCountryIso"  value=ISO  options=dial + localized name
        │     └── <input type="hidden" name="phoneCountryCode" data-approvefy-phone-dial>
        └── <input type="tel" name="phone">  ← flex:1, borderless inside wrapper
```

- Interactive control remains a real native `<select>` (keyboard-focusable, accessible).
- Compact face is visual only (`pointer-events: none`); select overlays it at `opacity: 0`.
- No custom country list, search, Popover, portal, floating coords, or forced scroll.
- Option **value** = ISO; option **label** = full dial + localized name; hidden dial sync preserved.
- Liquid-first shell includes face + select + dial; JS syncs face on change / hydrate.

---

## 3. Layout & styling

- Flex row, `align-items: stretch`, `flex-wrap: nowrap`, `width: 100%`, `min-width: 0`.
- Country trigger: `flex: 0 0 auto`; dial `white-space: nowrap` (no ellipsis / no hardcoded max that truncates `+1242` / `+1868`).
- Tel: `flex: 1 1 auto; min-width: 0`.
- Global `select`/`input` full-width rules **exclude** `.custom-phone-country-select`.
- Wrap/stack only at `@media (max-width: 280px)` (extreme zoom / insufficient space).
- Appearance tokens: `--approvefy-input-border`, `--approvefy-input-radius`, `--approvefy-input-bg`, `--approvefy-input-text`, `--approvefy-input-font-size`, `--approvefy-phone-trigger-divider`, `--approvefy-muted-bg`, focus-within ring.
- Admin Form Builder preview uses the same unified chrome contract (scoped `.approvefy-preview-phone`).

Closed-face flags: lightweight `flagcdn.com/24x18` PNGs (same source as address country select) with emoji/ISO fallback on image error.

---

## 4. Changed files (this presentation pass)

| Path | Change |
|---|---|
| `extensions-src/registration-form/registration-form.js` | Face chrome builders + `syncPhoneCountryFace`; native select overlay |
| `extensions-src/registration-form/styles/registration-form.css` | Unified wrapper, face, overlay select, nowrap; strip stack-at-320 rules |
| `extensions/registration-form/snippets/approvefy-storefront-form-fields.liquid` | Liquid-first face + overlay select |
| `extensions/registration-form/assets/registration-form.{js,css}` | Rebuilt |
| `app/components/FormBuilderLivePreviewField.tsx` | Unified preview phone chrome |
| `tests/security/phase12-phone-country-selector.test.mjs` | Unified / native / dial / a11y contracts |
| `tests/security/phase08-preview-phone-layout.test.mjs` | Preview unified contract |
| `tests/security/phase12-liquid-first-storefront.test.mjs` | Liquid face + select |
| `docs/approvefy-v2-phone-country-selector-report.md` | This report |
| `docs/approvefy-v2-checkpoint.md` | Checkpoint |

Preserved: `COUNTRY_PHONES`, generated Liquid options/dial snippets, ISO selection, detection precedence, national digit preservation, validation, submit payload, translations, shared portal for non-phone selects.

---

## 5. Asset sizes

Baseline = prior native-select two-row layout (report prior): JS **154,140** / gzip **44,312**; CSS **41,336** / gzip **7,629**.

| Asset | Prior raw | Current raw | Δ raw | Prior gzip | Current gzip | Δ gzip |
|---|---:|---:|---:|---:|---:|---:|
| `registration-form.js` | 154,140 | **156,383** | +2,243 | 44,312 | **44,780** | +468 |
| `registration-form.css` | 41,336 | **43,590** | +2,254 | 7,629 | **7,964** | +335 |

(Source minify input for JS remains ~291 KB → 156,383 output; CSS source → 43,590.)

---

## 6. Automated verification

| Check | Result |
|---|---|
| isolated `typecheck` | PASS |
| isolated `lint` | PASS (0 errors; 9 pre-existing warnings) |
| isolated `build:storefront` | PASS |
| isolated `build` | PASS |
| isolated `npm test` | **371/371 PASS** |

Regression coverage includes: unified horizontal structure, compact closed face, full native option labels, long dials (`+355`, `+1242`, `+1868`), nowrap / 280px fallback, keyboard Enter guard + `aria-label`, dial/ISO sync, Appearance tokens, Liquid-first shell, built-asset contract.

---

## 7. Hard-refresh snippet-comment leak (fixed)

### Root cause

Theme app extensions wrap every `{% render %}` in Shopify HTML markers:

`<!-- BEGIN app snippet: …approvefy-phone-dial… -->+94<!-- END app snippet -->`

Liquid did:

```liquid
{% capture phone_dial %}{% render 'approvefy-phone-dial', iso: phone_cc %}{% endcapture %}
{{ phone_dial | escape }}
```

`| escape` turned those markers into visible text beside the flag/dial (and corrupted `phoneCountryCode` until JS hydrated). Direct `{% render %}` of options inside `<select>` was fine (comments stay as real HTML comments).

### Fix

```liquid
{% assign phone_dial = phone_dial | strip_html | strip %}
```

before any `| escape` into the face dial span or hidden dial attribute. No hide/loader/JS cleanup.

### Extra changed files

| Path | Change |
|---|---|
| `extensions/registration-form/snippets/approvefy-storefront-form-fields.liquid` | `strip_html` after dial capture |
| `extensions/registration-form/snippets/approvefy-phone-dial.liquid` | Generator note for consumers |
| `scripts/generate-phone-country-liquid.mjs` | Documents capture+strip_html requirement |
| `tests/security/phase12-phone-country-selector.test.mjs` | Snippet-comment + pre-JS regression tests |
| `tests/security/phase12-liquid-first-storefront.test.mjs` | Asserts `strip_html` chain |

Re-verified isolated: typecheck, lint (0 errors), `build:storefront`, `build`, **373/373** tests. JS/CSS raw+gzip **unchanged** (Liquid-only fix): JS `156,383` / `44,780`; CSS `43,590` / `7,964`.

---

## 8. Native keyboard type-ahead (option label + sort + first-letter cycle)

### Labels / sort

- Opened `<option>` labels are **`Localized Name (+dial)`** (e.g. `Sri Lanka (+94)`), with **no leading flag emoji**.
- Options are sorted **A–Z by localized display name** for the storefront locale; Liquid-first uses English A–Z; JS re-labels and reorders on enhance.
- Closed face chrome unchanged: flag + dial + chevron.

### Root cause of F→S failure

Browsers implement **multi-character prefix type-ahead** on `<select>`: printable keys append to a short-lived buffer, so **F then S searches for `"fs…"`**, not countries starting with S. Same-letter cycling is native; **different-letter restart is not**.

### Implementation (native select preserved)

Lightweight `keydown` on the phone country `<select>` when events reach the element:

- `preventDefault` on letter keys → disables the UA multi-char buffer for that control.
- `findNextPhoneCountryTypeaheadIndex`: match localized option **name** first letter (case-insensitive); different letter → first match; repeated letter → cycle with wrap.
- Dispatches `change` so ISO / flag / dial / hidden `phoneCountryCode` sync and national digits are preserved (`enforcePhoneNationalFormat`).
- Arrow Up/Down, Tab, Escape, Space, Home/End/PageUp/PageDown remain native; Enter still does not submit.

### Browser / OS limitations (do not claim otherwise)

- **While the OS/native picker is open**, many Chromium builds deliver **no `keydown` to page JS** — our handler cannot run until the list closes / focus returns. Firefox is more likely to forward keys.
- Fix applies when the `<select>` **receives** `keydown` (typically focused overlay select; closed or UA-forwarding).
- **iOS / Android** system pickers keep their own search/scroll UI; letter type-ahead there is OS-defined.
- Multi-character prefix search (e.g. typing “Sri”) is intentionally replaced by first-letter cycle for this control when our handler runs.

### Smallest alternative if open-picker letter jump is required later

Accessible custom listbox (`role="listbox"`) with the same face chrome — **not implemented**; would leave native mobile pickers only via progressive enhancement. Owner must authorize before any architecture change.

### Assets after first-letter cycle pass

| Asset | Prior raw | Current raw | Prior gzip | Current gzip |
|---|---:|---:|---:|---:|
| `registration-form.js` | 157,038 | **158,243** (+1,205) | 44,968 | **45,363** (+395) |
| `registration-form.css` | 43,590 | **43,590** (0) | 7,964 | **7,964** (0) |

Isolated verification: typecheck PASS, lint PASS (0 errors / 9 warnings), storefront build PASS, app build PASS, **376/376** tests PASS.

---

## 9. Remaining owner manual verification

**Visual / keyboard PASS is not claimed.** Owner should confirm on `test-kqnmlfaz.myshopify.com`:

1. Country + phone appear as one shared-border control (not two stacked fields).
2. Closed face shows flag + full dial + chevron only — **no** `BEGIN/END app snippet` text on hard refresh before JS.
3. Native OS/browser picker opens with name-first labels + dials, sorted alphabetically for the storefront language.
4. Desktop: first-letter jump / repeat cycle / multi-char (e.g. “Sri” → Sri Lanka) where the browser supports it; Arrow/Enter/Escape/Tab unchanged.
5. Long dials (`+355`, `+1242`, `+1868`) are not truncated at normal widths including ~320px.
6. Focus ring applies to the whole wrapper.
7. Theme Inherit + Custom Appearance tokens still look correct.
8. Country change preserves national digits; submit still concatenates dial + number.

---

## 10. Known limitations

- Overlay select text is intentionally invisible; face is the closed presentation.
- Flag PNG quality depends on CDN; emoji/ISO fallback only on error.
- Kosovo (`XK`) may lack a flag asset/emoji.
- Extreme viewports ≤280px intentionally stack country above tel.
- Unrelated Form Builder select/country fields still use the shared portal (intentional).
- Native type-ahead quality varies by browser/OS; mobile pickers may not offer letter search.
