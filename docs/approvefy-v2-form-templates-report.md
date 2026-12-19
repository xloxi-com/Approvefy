# Approvefy V2 — Phase 08: Ready-made Registration Form Templates

> **Date:** 2026-12-06  
> **Branch:** `feature/approvefy-v2`  
> **Status:** **LOCAL COMPLETE** (suite **483/483**; zero storefront asset growth; **0** new migrations)  
> **Preview store:** `test-kqnmlfaz.myshopify.com` (manual browser verification left to owner)

---

## 1. Baseline verification

| Check | Result |
|---|---|
| Prior suite | 465/465 |
| Storefront JS (pre) | 171,076 B |
| Storefront CSS (pre) | 43,930 B |
| Migrations | 28/28 (unchanged) |
| Lint | 0 errors / 0 warnings |
| Full `npm run build` | PASS (after verification) |
| Uncommitted work | Preserved (no commit/push) |

---

## 2. Existing architecture audit

| Area | Finding |
|---|---|
| Form create workflow | Create modal previously offered wholesale vs company type → navigated to `form-builder?new=1&formType=` |
| Form list / dashboard | `app.form-config.tsx` lists Form ID, name, type, status, actions |
| Form cloning | Separate `intent=clone` path — deep-copies an existing merchant form; **not** a template catalog |
| Plan limits | `planAllowsMultipleForms` (Basic = 1); `planAllowsRegistrationFormTemplates` (Standard+); `planAllowsFileUpload` (Premium) |
| Field schema | JSON on `FormConfig.fields` with sortKey, translationKey, width, step, validation, conditionalLogic |
| Conditional / validation / metafields | Phase 05/06/07 engines reused on instantiate |
| Multi-step / appearance / translations / approval | Existing form-builder paths unchanged |
| Save Bar / snapshots / tenant isolation | Unchanged; template create is shop-scoped via session |
| Prior “templates” | Appearance templates only (`appearance-templates.ts`) — unrelated |

---

## 3. Official Shopify documentation reviewed

Via Shopify AI Toolkit / `search_docs.mjs` (Polaris App Home topic):

- Polaris App Home modal patterns (`s-modal`, primary/secondary slots, sizes including `large-100`)
- Built for Shopify clarity / accessibility expectations
- `s-text-field` controlled input / `onInput` / search affordances
- `s-icon` type catalog (`forms`, `store`, `organization`, `product`, `order`, `file`, `profile`, `tax`, …)
- App Home migration guidance for compact gallery layouts

Shopify MCP live store tools were unavailable this session (`plugin-shopify-plugin-shopify` discovery error); documentation search via the local skill scripts succeeded.

---

## 4. Implemented template catalog

Code-defined, versioned catalog in `app/lib/registration-form-templates.ts`  
(`REGISTRATION_FORM_TEMPLATE_CATALOG_VERSION = 1`).

| ID | Title | Category | Form type | Min plan | Notes |
|---|---|---|---|---|---|
| `blank` | Blank registration form | starter | wholesale | basic | Contact essentials |
| `wholesale` | Wholesale registration | wholesale | wholesale | standard | Tax format + business type |
| `b2b_customer` | B2B customer application | b2b | multi_step | standard | 3 steps + progress bar |
| `retail` | Retail registration | retail | wholesale | standard | Lightweight retail |
| `distributor` | Distributor application | wholesale | multi_step | standard | Conditional warehouse field |
| `vat_business` | VAT and business registration | compliance | wholesale | standard | Format-only VAT/company ID |
| `trade_professional` | Trade professional registration | trade | wholesale | standard | License + future expiry |
| `document_verification` | Business document verification | compliance | wholesale | premium | `file_upload` (Premium) |
| `shopify_b2b_company` | Shopify B2B company intake | b2b | company | standard | Plus guidance; not auto-enabled |

---

## 5. Template configuration schema

```ts
RegistrationFormTemplate {
  id, version, category, formType,
  title, description, icon,
  minPlan, requiresPlusB2b?, requiresFileUpload?,
  showProgressBar?, fields[], guidance?
}

TemplateFieldDef {
  key, type, label, required?, enabled?, step?, width?,
  isDefault?, helpText?, options?, validation?, conditionalLogic?, …
}
```

Instantiate produces fresh `sortKey` / option `id` / `translationKey`, remaps conditional `sourceFieldKey`, runs Phase 05 graph + Phase 07 validation checks, forces `enabled: false` / `isDefault: false`.

`templateOrigin` is returned in-memory only — **not** persisted (no FormConfig column; no migration).

---

## 6. Merchant UI implementation

- Gallery embedded in existing **Create form** modal (`app.form-config.tsx`)
- Component: `app/components/RegistrationFormTemplateGallery.tsx`
- Search, category filters, cards, preview panel, create CTA, blank on Basic
- Localized via `app/lib/registration-form-template-ui-i18n.ts` (admin language)
- Preview is loader-fed JSON only — no DB writes, uploads, Flow, emails, or Shopify writes

---

## 7. Form creation architecture

1. Client posts `intent=createFromTemplate` + `templateId` + `idempotencyKey` only  
2. Server rejects forged `fields` / `config` / `templateConfig` payloads  
3. `createFormFromTemplate` (`app/lib/create-form-from-template.server.ts`):
   - Validates plan + form-count
   - Resolves template from server catalog
   - Allocates unique name
   - Instantiates + plan-sanitizes fields
   - Creates FormConfig with `enabled: false`, `isDefault: false`
4. Redirects to `/app/form-builder?formId=…`
5. Idempotency: in-process map + UI submit guard (best-effort on serverless)

Existing blank/type navigation path is replaced by the gallery; **clone** remains unchanged.

---

## 8. Conditional and validation compatibility

- Distributor template remaps `has_warehouse` → new sortKey
- VAT / company ID use safe format presets (`vat_like`, `company_id_like`) — **not** government verification
- No unrestricted RegExp in templates
- Protected `first_name` / `last_name` / `email` (and `company` on company forms) forced required + `isDefault`

---

## 9. Plan compatibility

| Capability | Gate |
|---|---|
| Blank template | Basic+ |
| Other catalog templates | Standard+ (`planAllowsRegistrationFormTemplates`) |
| Document verification | Premium (`planAllowsFileUpload`) |
| Multiple forms | Standard+ (`planAllowsMultipleForms`) |
| Shopify Plus B2B company APIs | Guidance only — form create does not assume Plus |

Automatic approval is **not** enabled. Forms stay disabled until merchant activation.

---

## 10. Security analysis

| Control | Status |
|---|---|
| Tenant isolation (`shop` from session) | Yes |
| Authenticated admin action | Yes |
| Server-side template ID resolution | Yes |
| Reject client field payloads | Yes |
| Plan + form-count enforcement | Yes |
| Protected fields | Yes |
| Conditional / validation validation | Yes |
| XSS | Labels are merchant-edited later; catalog copy is static trusted English |
| No metafield definition IDs in templates | Yes |
| No Flow events on preview/create | Yes |

---

## 11. Changed files

| File | Change |
|---|---|
| `app/lib/registration-form-templates.ts` | **New** catalog + instantiate |
| `app/lib/registration-form-template-ui-i18n.ts` | **New** gallery + template copy i18n |
| `app/lib/create-form-from-template.server.ts` | **New** create service |
| `app/components/RegistrationFormTemplateGallery.tsx` | **New** gallery UX |
| `app/routes/app.form-config.tsx` | Loader/action/UI integration |
| `tests/security/phase08-registration-form-templates.test.mjs` | **New** regression tests |
| `docs/approvefy-v2-form-templates-report.md` | **New** this report |
| `docs/approvefy-v2-feature-gap-audit.md` | Feature #7 update |
| `docs/approvefy-v2-checkpoint.md` | Phase 08 templates checkpoint |

---

## 12. Database requirements

**None.** No migration. No new tables. Template origin not persisted.

---

## 13. Before / after performance

| Asset | Before | After | Δ |
|---|---|---|---|
| Storefront JS | 171,076 | 171,076 | **0** |
| Storefront CSS | 43,930 | 43,930 | **0** |
| Storefront network | — | — | **0** new |
| External deps | — | — | **0** new |
| Admin | Gallery loaded on form-config route only | Minimal increase | Admin-only |

---

## 14. Added regression tests

`tests/security/phase08-registration-form-templates.test.mjs` — **18** tests covering catalog integrity, unique IDs, instantiate paths, blank/Basic gates, remapping, protected fields, validation/multi-step, metafield absence, preview isolation, idempotency map, localization IDs, forged-payload rejection markers, clone compatibility, no template migrations, no Flow hooks.

---

## 15. Full verification results

| Check | Result |
|---|---|
| `npx tsc --noEmit` | PASS |
| `npx eslint . --max-warnings 0` | PASS |
| `npm run build:storefront` | PASS (JS 171076 / CSS 43930) |
| `npm test` | **483/483** (465 + 18) |
| `npm run build` | PASS |

---

## 16. Manual preview checklist (owner)

1. Open Form configuration → Create form  
2. Search / filter templates; open Preview (confirm no new form appears in list)  
3. Create **Blank** on Basic (if eligible) → lands in builder disabled  
4. On Standard+: create Wholesale / Distributor; confirm conditionals & fields  
5. Confirm new form is **Disabled**, not default, not live on storefront  
6. Confirm clone still works independently  
7. Premium-only: Document verification locked on Standard  
8. Admin language switch localizes titles without changing form IDs  

---

## 17. Remaining limitations

- Template origin/version not stored on FormConfig (no column without migration)  
- Idempotency is in-process (best-effort under multi-instance serverless)  
- Shopify Plus capability not auto-detected at create time (guidance only)  
- Live browser QA not claimed in this report  
- Full form version history still out of scope (gap #9)

---

## 18. Updated feature-gap matrix

Feature **#7 Reusable form templates** → **COMPLETE (LOCAL)** — see `docs/approvefy-v2-feature-gap-audit.md`.
