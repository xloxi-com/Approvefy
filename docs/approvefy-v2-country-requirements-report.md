# Approvefy V2 — Phase 13D: Country-Based Registration Requirements

> **Status:** LOCAL COMPLETE (2026-12-06)  
> **Branch:** `feature/approvefy-v2`  
> **Baseline:** 598/598 → **618/618** (+20 Phase 13D)  
> **Migrations:** **0 new**  
> **Storefront:** JS/CSS **Δ0** (171,473 / 49,239 gzip · 44,157 / 8,199 gzip)

---

## 1. Baseline verification

| Check | Result |
|---|---|
| Branch | `feature/approvefy-v2` |
| Dirty tree | Preserved (no commit/push) |
| Typecheck | PASS |
| Lint | 0/0 |
| Storefront `--check` | PASS · Δ0 |
| Isolated build | PASS |
| `npm test` | **618/618** |
| Migrations on disk | **30** (unchanged) |

---

## 2. Existing architecture audit

**Already present**

- Native `country` field + ISO catalog (`country-code.ts` / `COUNTRY_ENTRIES`)
- Separate phone dial-code selector (not used as business country)
- Company Tax Information per-country nested fields (CTI) — preserved
- Phase 05 conditional AND/OR visibility
- Phase 07 advanced validation (`safeCharset` / `safePattern` / formats)
- Shared `validateRegistrationSubmissionPure` + `api.register` enforcement
- Form templates, import/export, version history, Test Mode, Health Check
- Phase 13C automatic approval rules (shop-scoped)

**Gap closed**

- Merchant-friendly “show/require field for countries X,Y” without a second visibility engine

**Approach**

- Field-scoped `countryRequirements` JSON compiles to existing `conditionalLogic` (`match: any`, `equals` per ISO) + `required` on save
- Storefront continues to evaluate Phase 05 conditionals only → **Δ0 storefront assets**

---

## 3. Official documentation reviewed

| Source | Use |
|---|---|
| ISO 3166-1 alpha-2 | Stable country identities |
| Shopify Admin address `countryCode` / `countryCodeV2` | Existing address mapping via `resolveCountryCode` |
| impots.gouv.fr — SIREN (9) / SIRET (14) / FR VAT | Format presets only |
| Service-Public FR VAT structure | Format presets only |
| Companies House / UK gov | Company number shape guidance (format-only) |
| ABR / ASIC | ABN 11 digits / ACN 9 digits (format-only) |
| BZSt DE VAT ID | DE + 9 digits (format-only) |

Approvefy Admin API version remains **`2026-10`**. No statutory obligations claimed; presets are optional format suggestions.

---

## 4. Configuration schema

Field property on `FormConfig.fields[]` (no migration):

```json
{
  "schemaVersion": 1,
  "enabled": true,
  "countries": ["FR", "GB"],
  "requiredWhenMatched": true,
  "hideWhenUnmatched": true,
  "countrySourceFieldKey": "<resolveFieldKey of country field>"
}
```

**Precedence**

1. Authoritative country = enabled form **Country** field ISO value  
2. When `countryRequirements.enabled`, compiled conditionalLogic owns show-when for that field  
3. Manual Conditional Logic editor is suppressed while country requirements are enabled  
4. Baseline required on protected email/name/password is unchanged  
5. When visible + `requiredWhenMatched`, field is required; when hidden, values are stripped and do not block registration  

**Explicitly independent:** phone dial country, admin language, storefront language, Shopify market, store billing country, browser locale, IP.

---

## 5. Merchant UI

Form Builder → field Advanced settings → **Country requirements**

- Enable show-for-selected-countries
- Country source selector
- Add/remove ISO countries from catalog
- Require when matched
- Optional format presets (apply suggestions to current field)
- Conflict banner when country requirements manage conditional logic

No new navigation pages; compact Form Elements layout preserved.

---

## 6. Supported presets (format-only)

| Id | Countries | Format basis | Official verification? |
|---|---|---|---|
| `fr_siret` | FR | 14 digits | No |
| `fr_siren` | FR | 9 digits | No |
| `fr_vat` | FR | `FR` + 11 digits | No (not VIES) |
| `gb_company_number` | GB | 6–8 alnum (leading zeros as text) | No |
| `gb_vat` | GB | `vat_like` format | No |
| `au_abn` | AU | 11 digits | No |
| `au_acn` | AU | 9 digits | No |
| `de_vat` | DE | `DE` + 9 digits | No |
| `lk_business_registration` | LK | Generic text (no invented pattern) | No |

Presets never auto-add fields or auto-enable approval.

---

## 7. Conditional visibility & required semantics

- Compiles to Phase 05 `conditionalLogic` (OR of country equals)
- Hidden ⇒ not browser-required; stripped from accepted submission; excluded from metafields / approval eval
- Multi-step ordering / circular guards reuse `validateConditionalGraph`
- Protected targets blocked

---

## 8. Country-specific validation

Reuses Phase 07 rules only (no unrestricted RegExp). Leading zeros preserved as strings. Format ≠ checksum ≠ official registration.

---

## 9. Authoritative server enforcement

`applyCountryRequirementsToFields` on Form Builder save; runtime uses compiled conditionals in `api.register` / pure validation. Client visibility / required flags are not trusted. Durable RL + body gates preserved.

---

## 10. Automatic approval compatibility

Hidden/inapplicable country fields fail closed in Phase 13C evaluator (`field_hidden`). Country config does not enable automatic approval. Format-valid tax IDs are not eligibility proof.

---

## 11. Customer metafield compatibility

Unchanged overwrite policy; inapplicable fields remain excluded via existing applicability stripping. No new Shopify mutations for country evaluation.

---

## 12. Templates & import/export

- `vat_business` template bumped to **v2** with country-gated company reg / VAT (FR, GB, DE, AU). Prior merchant forms unchanged.
- Portable JSON carries `countryRequirements` + remaps `countrySourceFieldKey`; recompiles on import.
- Clone uses same field JSON path.

---

## 13. Version history

`countryRequirements` added to revision snapshot field allowlist. Hashes / restore-as-draft include it. Historical snapshots remain immutable.

---

## 14–15. Test Mode & Health Check

Test Mode uses shared validation (country switch / missing required / hidden exclusion). Health Check: missing source, invalid ISO, drift, protected targets, legal disclaimer (WARNING).

---

## 16. Security & privacy

Server-authoritative config; tenant isolation; bounded countries (40) / fields (40); no geolocation / IP tracking; no rule leakage beyond compiled conditionals already in storefront snapshot; PCD/GDPR unchanged.

---

## 17. Localization

Admin EN labels for new controls; FR/DE approval strings unrelated. Country names from existing EN catalog; ISO codes stable. Storefront language independent. Incomplete admin locale coverage for new builder strings → English fallback (accurate).

---

## 18. Changed files (primary)

| Path | Role |
|---|---|
| `app/lib/country-requirements.ts` | Schema, compile, presets |
| `app/components/CountryRequirementsEditor.tsx` | Builder UI |
| `app/routes/app.form-builder.tsx` | Wire + persist |
| `app/lib/country-code.ts` | Export `COUNTRY_ENTRIES` |
| `app/lib/form-config-portable.ts` | Import/export |
| `app/lib/form-config-revision-snapshot.ts` | Allowlist |
| `app/lib/form-health-check.ts` | Diagnostics |
| `app/lib/registration-form-templates.ts` | VAT template v2 |
| `tests/security/phase13d-country-requirements.test.mjs` | +20 tests |
| Docs | Report + gap + checkpoint |

---

## 19. Database requirements

**None.** No migration authorized or added.

---

## 20. Performance

| Metric | Before | After |
|---|---:|---:|
| Storefront JS raw/gzip | 171,473 / 49,239 | **same** |
| Storefront CSS raw/gzip | 44,157 / 8,199 | **same** |
| Extra storefront requests | 0 | **0** |
| New dependencies | 0 | **0** |

No second storefront rules engine.

---

## 21. Added regression tests

20 behavioral tests in `tests/security/phase13d-country-requirements.test.mjs` (compile, ISO, visibility/required, optional, country change, protected, missing source, leading zeros, phone independence, approval fail-closed, health, test mode, template, revision, import/export, schema version, bounds, storefront isolation, UI wiring).

---

## 22. Full verification

| Gate | Result |
|---|---|
| `tsc --noEmit` | PASS |
| `npm run lint` | 0/0 |
| `check:storefront` | PASS · Δ0 |
| Isolated `npm run build` | PASS |
| `npm test` | **618/618** |

---

## 23. Manual verification checklist (`test-kqnmlfaz.myshopify.com`)

1. Create/configure a dedicated test form with a Country field.  
2. Add country requirements for France, UK, Australia on identifier fields (or use VAT template v2).  
3. Confirm default (other countries) hides those fields.  
4. Preview France → fields appear / required.  
5. Switch UK → FR-only values not required; UK fields as configured.  
6. Switch Australia → ABN/ACN presets if used.  
7. Verify required flags update.  
8. Verify format-only validation messages.  
9. Multi-step: country on earlier step gates later fields.  
10. Confirm phone dial country does not change business-country rules.  
11. Test Registration Mode for match / miss / invalid.  
12. Conditional automatic approval prediction with hidden field.  
13. Form Health Check diagnostics.  
14. Export/import.  
15. Version history compare.  
16. Restore-as-draft + Save/Discard.  
17. Mobile + keyboard on country selector.  

Leave browser interaction to the owner.

---

## 24. Remaining limitations

- No official tax/company verification APIs  
- No automatic checksum enforcement beyond format presets  
- `hideWhenUnmatched: false` + require-when-matched not supported in v1  
- Country catalog English names in builder (ISO codes authoritative)  
- CTI remains a separate nested system (compatible, not replaced)  
- Production blockers from Phase 13B/13C unchanged  

---

## 25. Feature gap matrix

- **#6 Country-based registration requirements → COMPLETE (LOCAL)**  
- Unrelated PARTIAL features unchanged
