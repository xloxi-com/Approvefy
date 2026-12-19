# Approvefy V2 — Phase 09: Secure Form Configuration Import & Export

> **Date:** 2026-12-06  
> **Branch:** `feature/approvefy-v2`  
> **Status:** **LOCAL COMPLETE** (suite **496/496**; storefront JS/CSS Δ0; **0** new migrations)  
> **Preview store:** `test-kqnmlfaz.myshopify.com` (manual browser verification left to owner)

---

## 1. Baseline verification

| Check | Result |
|---|---|
| Prior suite | 483/483 |
| Storefront JS (pre) | 171,076 B |
| Storefront CSS (pre) | 43,930 B |
| Migrations | 28/28 |
| Templates | 9 built-in |
| Uncommitted work | Preserved |

---

## 2. Existing architecture audit

| Area | Finding |
|---|---|
| Create / clone / templates | `app.form-config.tsx` + `createFormFromTemplate` |
| FormConfig | Per-shop JSON fields; no appearance/translations columns |
| Appearance / CSS / translations | Shop-level `AppSettings` |
| Conditional / validation / metafields | Phase 05–07 engines reused |
| Plan limits | Form count, file upload, multi-step |
| Activation / publish | Explicit merchant workflow — import/export never auto-enable |

---

## 3. Official Shopify documentation reviewed

- Protected customer data requirements (`shopify.dev` protected customer data)
- Polaris App Home modal / icon patterns (export/import actions)

---

## 4. Final portable JSON schema

```json
{
  "format": "approvefy-form",
  "schemaVersion": 1,
  "exportedAt": "ISO-8601",
  "notices": ["…"],
  "form": {
    "name": "…",
    "formType": "wholesale|multi_step|company",
    "showProgressBar": true,
    "storefrontHeading": null,
    "storefrontDescription": null,
    "storefrontSubmitButtonText": null,
    "customerTags": [],
    "fields": [
      {
        "portableKey": "…",
        "type": "text",
        "label": "…",
        "required": false,
        "enabled": true,
        "step": 1,
        "width": "100",
        "options": [{ "portableOptionKey": "…", "label": "…" }],
        "validation": { "version": 1, "rules": [] },
        "conditionalLogic": { "version": 1, "enabled": true, "rules": [] },
        "metafield": {
          "namespace": "custom",
          "key": "…",
          "type": "single_line_text_field",
          "overwritePolicy": "only_if_empty"
        }
      }
    ]
  },
  "appearance": {
    "themeSettings": { },
    "appearanceTemplateId": "classic-minimal",
    "customCssExcluded": true
  },
  "translations": { "fr": { "<portableKey>": "…" } }
}
```

**Compatibility:** Only `schemaVersion <= 1` accepted. Higher versions rejected with a clear error (no silent reinterpretation).

---

## 5. Export allowlist and exclusions

**Included:** form name/type, fields (order, required/enabled, labels, placeholders, options, widths, steps, validation, conditionals), storefront copy, customer tags (minus internal idem tags), portable metafield descriptors, themeSettings + appearanceTemplateId, field translation packs.

**Excluded:** Form/DB IDs, shop, tokens, sessions, registrations, documents, FlowOutbox, audit logs, billing, checkout grant IDs, company/customer GIDs, metafield **definitionId**, **customCss**, passwords/secrets.

**Merchant notice:** Exported labels may contain merchant-entered text.

---

## 6. Merchant UI

- **Export** action on each form row (saved server config only; toast clarifies unsaved editor state is not exported).
- **Import form** page action → modal: file select (≤512 KB), preview summary, warnings, Import as draft / Cancel.
- Localized via `form-config-io-ui-i18n.ts`.

---

## 7. Import validation architecture

`normalizeImportedFormConfig` (pure): size, JSON, format, schema version, nesting, prototype pollution, field/option/string bounds, allowlisted types, validation sanitize, conditional sanitize + graph, unsafe scriptish strings, protected fields.

`previewImportedFormConfig` adds plan notes. Preview creates **no** DB/Shopify/Flow side effects.

---

## 8. Identity remapping

Fresh `sortKey` / option ids / `translationKey` on import; conditional `sourceFieldKey` remapped; missing/circular graphs rejected; FormConfig primary keys never reused.

---

## 9. Customer metafield portability

Export: namespace/key/type/overwrite only (no definitionId).  
Import: mappings **not** auto-enabled; merchant must resolve on destination shop. Reserved destinations blocked.

---

## 10. Custom CSS safety decision

**Excluded from schema v1.** No CSS parser dependency. Theme settings + appearance template id remain portable; CSS must be re-applied manually. Documented in export notices and import warnings.

---

## 11. Template idempotency follow-up

| Risk | Fix |
|---|---|
| Multi-instance duplicate creates / plan-limit races | PostgreSQL `pg_advisory_xact_lock` per shop via `withShopFormCreateLock` |
| Durable idempotency | `_afy_idem:<key>` stored in FormConfig.customerTags (stripped from merchant/storefront tag lists) |
| Shared by | Template create + import draft |

**No migration required.** In-memory map retained only as soft assist.

---

## 12. Plan compatibility

Form-count, Premium `file_upload`, multi-step gates enforced under the same lock. Import does not bypass plan limits or auto-enable gated features.

---

## 13. Security findings

Authenticated export/import; shop ownership on export; untrusted JSON parsing with pollution/nesting/size bounds; forged field payloads rejected on import/create intents; no Flow events; errors sanitized; GDPR/PCD posture preserved (no customer data in portable files).

---

## 14. Changed files

| File | Change |
|---|---|
| `app/lib/form-config-portable.ts` | Schema, export, validate, remap |
| `app/lib/form-config-portable.server.ts` | Export/import draft services |
| `app/lib/form-create-concurrency.server.ts` | Advisory lock + durable idem tags |
| `app/lib/form-create-concurrency-tags.ts` | Client-safe tag helpers |
| `app/lib/create-form-from-template.server.ts` | Uses lock + durable idempotency |
| `app/lib/form-customer-tags.ts` | Strips idem tags |
| `app/lib/form-config-io-ui-i18n.ts` | Import/export UI copy |
| `app/routes/app.form-config.tsx` | Export/import UI + actions |
| `tests/security/phase09-form-import-export.test.mjs` | Regression tests |
| Docs | This report + gap #8 + checkpoint |

---

## 15. Database requirements

**None.** No migration. Advisory locks + existing FormConfig.customerTags JSON.

---

## 16. Performance

| Asset | Before | After | Δ |
|---|---|---|---|
| Storefront JS | 171,076 | 171,076 | **0** |
| Storefront CSS | 43,930 | 43,930 | **0** |
| External deps | — | — | **0** |
| Admin | form-config route only | modest | Admin-only |

---

## 17. Regression tests

13 Phase 09 tests + prior suite preserved → **496/496**.

---

## 18. Full build verification

| Check | Result |
|---|---|
| `npx tsc --noEmit` | PASS |
| `npx eslint . --max-warnings 0` | PASS |
| `npm run build:storefront` | PASS (171076 / 43930) |
| `npm test` | **496/496** |
| `npm run build` | PASS |

---

## 19. Manual verification checklist

1. Export a saved form → inspect JSON (no tokens/IDs/definitionId/customCss).  
2. Import the file → review preview warnings.  
3. Confirm draft is **Disabled** / not default.  
4. Verify conditionals, validation, multi-step.  
5. Confirm unresolved metafield guidance.  
6. Import invalid JSON + schema v99 → clear errors.  
7. Double-click import/create → single form (idempotency).  
8. Template create + clone still work.

---

## 20. Remaining limitations

- Custom CSS not portable in v1.  
- Appearance not auto-applied (shop-level).  
- Metafield mappings require manual destination resolution.  
- Cross-shop live verification not claimed (fixture round-trip only).  
- Browser QA left to owner.

---

## 21. Feature-gap matrix

**#8 Form configuration import / export → COMPLETE (LOCAL).**
