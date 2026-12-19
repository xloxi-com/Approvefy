# Approvefy V2 — Import Form Native Shopify Polaris UI Redesign

> **Date:** 2026-12-07  
> **Branch:** `feature/approvefy-v2`  
> **Status:** **LOCAL COMPLETE** (app tests **851/851**; Rust **7/7**; migrations **33/33**; storefront JS/CSS/Liquid Δ0)  
> **Preview store:** `test-kqnmlfaz.myshopify.com` (isolated preview reused; no commit/push/deploy)  
> **Polaris:** CDN `polaris-2.js` + `@shopify/polaris-types` `^2.0.0` (no global upgrade)

---

## 1. Previous modal positioning root cause

The Import Form dialog was already mounted as `<s-modal>`, but the implementation undermined native App Home modal behaviour:

| Cause | Effect |
|---|---|
| `size="large-100"` on a compact import task | Oversized modal surface / empty space; looked like a mis-sized overlay rather than a focused dialog |
| Native `<input type="file">` inside the modal | Browser chrome “Choose File” control that does not match Shopify Admin |
| Redundant “No file selected” copy + large info banner packing PII + format help | Visually heavy cyan information block; cluttered layout |
| React open-state + `showOverlay` / `hideOverlay` kept, but content was not composed as a native compact dialog | Correct Shopify centering existed, but the oversized size + non-Polaris file control made the dialog feel “custom” and poorly fitted |

There was **no** custom fixed-position / transform / z-index overlay for Import. The visual defect came from **oversized native modal sizing** plus a **non-Polaris file control**, not from a hand-rolled backdrop.

---

## 2. Official Shopify components used

Verified against App Home Polaris **v2** docs and `@shopify/polaris-types`:

| Component | Role |
|---|---|
| `s-modal` | Native centered dialog (`size="base"`), Shopify backdrop/focus/close |
| `s-stack` | Compact vertical / inline spacing |
| `s-drop-zone` | Drag-and-drop + click-to-select JSON upload |
| `s-button` | Footer `primary-action` / `secondary-actions` slots; remove file |
| `s-banner` | Compact draft-info banner; critical validation errors |
| `s-text` / `s-paragraph` | Description, format meta, subdued PII warning |
| `s-box` | Import preview container |
| `s-icon` | Selected-file affordance (`attachment`) |
| `s-spinner` | Preview/validation pending state |
| `s-badge` / `s-heading` | Unchanged preview summary chips |

**Drop Zone API (Polaris 2):** `accept`, `label`, `disabled`, `error`, `files` (read-only), `value` (reset only), events `change` / `droprejected`. File **size** validation remains app-owned (512 KB).

**Modal API:** `showOverlay` / `hideOverlay`, `onHide`, slots `primary-action` / `secondary-actions`, `commandFor` + `command="--hide"` for Cancel.

Shopify skill validator confirmed components: `s-modal`, `s-drop-zone`, `s-banner`, `s-stack`, `s-button`, `s-spinner`, `s-box`, `s-text`, `s-paragraph`, `s-icon`, `s-heading`, `s-badge`.

---

## 3. Changed files

| File | Change |
|---|---|
| `app/components/ImportFormModal.tsx` | **New** native Polaris Import Form modal |
| `app/lib/form-import-file.ts` | **New** client JSON type/size helpers + human-readable size |
| `app/lib/form-config-io-ui-i18n.ts` | Redesign copy in EN + 7 locales |
| `app/routes/app.form-config.tsx` | Wire `ImportFormModal`; remove native file input + `large-100` modal |
| `tests/security/phase09b-import-modal-polaris.test.mjs` | **New** redesign regression suite |
| `scripts/verify-i18n-coverage.mjs` | Allow structural `{name} · {size}` template identity |
| `docs/approvefy-v2-import-modal-polaris-redesign-report.md` | This report |

**Unchanged by design:** portable schema/backend, migrations, storefront assets, auth, dependencies, Polaris CDN pin.

---

## 4. Modal architecture before and after

### Before

```
Form Config page
  └─ inline <s-modal id="import-form-modal" size="large-100">
       ├─ large <s-banner> (PII + format help)
       ├─ <input type="file"> + “No file selected”
       ├─ preview / errors
       └─ slotted Cancel / Import as draft
```

### After

```
Form Config page
  └─ <ImportFormModal> → <s-modal size="base">
       ├─ description + subdued format meta
       ├─ compact info banner (draft-only notice)
       ├─ subdued PII warning (not in the banner)
       ├─ <s-drop-zone accept=".json,application/json">
       ├─ selected filename · human size + Remove
       ├─ spinner while previewing
       ├─ critical errors / preview summary
       └─ slotted Cancel (--hide) / Import as draft (loading + disabled until valid)
```

Lifecycle preserved: open resets selection → file accepted → `previewImport` → confirm → `importForm` with idempotency → success navigates to builder; validation failures keep the modal open.

---

## 5. File upload and validation verification

| Check | Result |
|---|---|
| Drag-and-drop / click-to-select | `s-drop-zone` (single file; no `multiple`) |
| JSON only | `accept=".json,application/json"` + `onDropRejected` |
| Max 512 KB | Client `validateImportFileClient` + existing server `PORTABLE_FORM_MAX_BYTES` (512_000) |
| Selected filename + human size | `formatImportFileSize` + `importSelectedFile` |
| Remove / replace | Clears drop-zone `value`, preview, raw JSON |
| Inline errors | Drop-zone `error` + critical banner for server errors |
| Invalid JSON | Existing `previewImport` / `normalizeImportedFormConfig` |
| Primary disabled until valid preview | `canImport` requires `importPreview.ok` + raw JSON + no errors |
| Duplicate submit protection | `importInFlightRef` + button `loading` / disabled |
| Draft-only import | Unchanged `enabled: false` / `isDefault: false` in portable server |

---

## 6. Regression test results

| Suite | Result |
|---|---|
| Application tests | **851/851** (baseline 840 + 11 redesign tests) |
| Rust (`checkout-validation`) | **7/7** |
| Migrations | **33/33** |
| Storefront JS | **181,112** bytes (Δ0) |
| Storefront CSS | **45,452** bytes (Δ0) |
| Liquid TAE | **99,655** bytes (Δ0) |
| `npm run typecheck` | PASS |
| `npm run lint` | PASS |
| `npm run check:i18n` | PASS |
| `npm run check:storefront` | PASS |
| `npx react-router build` | PASS |
| `npm run build` (incl. `prisma-generate-safe`) | PASS this session |

New coverage in `phase09b-import-modal-polaris.test.mjs`: native modal integration, drop-zone accept/events, invalid type/size helpers, invalid JSON, cancel/reopen reset, loading/duplicate guards, draft semantics, eight-language i18n, compact banner structure, no storefront/migration churn.

---

## 7. Existing preview status

Isolated Shopify preview for **`test-kqnmlfaz.myshopify.com`** remains running and reported **Ready** after app updates. No new preview tunnel was started. No production access. No live form import was performed.

Preview URL pattern (from active terminal): Admin app preview console on `test-kqnmlfaz`.

---

## 8. Remaining manual visual checks

Please verify in Admin on `test-kqnmlfaz.myshopify.com` → Form Configuration → **Import form**:

1. Modal is centered with Shopify backdrop and native close control.  
2. Size feels compact (`base`), not near-full-screen.  
3. Drop zone accepts drag/click for `.json` only; rejects other types inline.  
4. Oversized file (>512 KB) shows inline error; modal stays open.  
5. Valid file shows filename · size; Remove clears selection.  
6. Preview summary appears; **Import as draft** enables only when preview is OK.  
7. Import shows button loading; Cancel disabled while importing; failed import keeps modal open.  
8. Cancel / Escape / reopen resets temporary selection.  
9. Locale spot-check (e.g. FR/DE) for new redesign strings.

---

## Restrictions observed

- Branch only: `feature/approvefy-v2`  
- No commit / push / merge / deploy  
- No new dependencies or migrations  
- No storefront changes  
- No import backend rewrite  
- No authentication refactor  
- No computer-use GUI automation  
- Existing uncommitted work preserved  
