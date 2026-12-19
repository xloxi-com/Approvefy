# Approvefy V2 — Create Form Template Modal Polaris Redesign

> **Date:** 2026-12-07  
> **Branch:** `feature/approvefy-v2`  
> **Status:** **LOCAL COMPLETE**  
> **Preview store:** `test-kqnmlfaz.myshopify.com` (isolated preview reused)  
> **Polaris:** CDN `polaris-2.js` + `@shopify/polaris-types` `^2.0.0` (no upgrade)

---

## Summary

Redesigned the Create Form template gallery modal to a compact native Shopify Admin dialog:

- Native `s-modal` with `size="large"` (was `large-100`)
- Search + Category in one horizontal filter row
- Seven category chips replaced by a single `s-select`
- Responsive two-column template grid with equal-height cards
- Consistent Preview (secondary) + Create form (primary) action alignment
- Modal Cancel remains in the native footer slot

All nine templates, search/filter/preview, localization, and plan gates are preserved. Admin UI only.

---

## Components used

`s-modal`, `s-stack`, `s-grid`, `s-query-container`, `s-search-field`, `s-select`, `s-option`, `s-box`, `s-text`, `s-paragraph`, `s-button`, `s-badge`, `s-icon`, `s-banner`, `s-heading`

Validated against Polaris App Home **v2** (component list confirmed; environment-only preact JSX noise ignored).

---

## Changed files

| File | Change |
|---|---|
| `app/components/RegistrationFormTemplateGallery.tsx` | Filter row + card grid redesign |
| `app/routes/app.form-config.tsx` | Modal `size="large"`, compact composition, footer Cancel |
| `app/lib/registration-form-template-ui-i18n.ts` | `categoryLabel` in 8 languages |
| `tests/security/phase08b-create-form-modal-polaris.test.mjs` | Redesign regression tests |
| `docs/approvefy-v2-create-form-modal-polaris-redesign-report.md` | This report |

---

## Behaviour preserved

- 9 catalog templates  
- Search by title / description / id  
- Category filtering  
- Template preview detail view  
- Plan entitlement + Basic blank exception  
- Create idempotency / disabled draft creation  
- Eight-language gallery + template copy localization  
- Modal Cancel / create-in-flight lock  

---

## Regression

| Check | Result |
|---|---|
| Application tests | **857/857** (+6 redesign tests) |
| `npm run typecheck` | PASS |
| `npm run lint` | PASS |
| `npm run check:i18n` | PASS |
| `npm run check:storefront` | PASS |
| `npx react-router build` | PASS |
| Storefront JS/CSS/Liquid | Unchanged by this work |
| Migrations / dependencies | None added |

---

## Manual visual checks

On Form Configuration → **Create form**:

1. Modal centered with Shopify backdrop; Cancel footer always visible.  
2. Search and Category sit on one row on desktop.  
3. Templates show in two columns with aligned Preview / Create actions.  
4. Category select filters correctly; search still works.  
5. Preview → back → create still works; locked templates show upgrade badge.  
