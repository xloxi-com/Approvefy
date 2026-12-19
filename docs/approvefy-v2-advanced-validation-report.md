# Approvefy V2 — Phase 07: Advanced Field Validation & Safe Custom Patterns

> **Date:** 2026-12-06  
> **Branch:** `feature/approvefy-v2`  
> **Status:** **LOCAL COMPLETE** (suite **465/465**; unrestricted merchant regex **not** shipped)  
> **Preview store:** `test-kqnmlfaz.myshopify.com`

---

## 1. Baseline and full build verification

| Check | Result |
|---|---|
| Prior suite | 448/448 |
| Storefront JS (pre) | 164,108 B |
| Storefront CSS (pre) | 43,930 B |
| Migrations | 28/28 (unchanged) |
| Prisma EPERM blocker | **Resolved** — stopped `run-shopify-dev-isolated.cjs` (PID tree) + Shopify CLI `app dev` holding `query_engine-windows.dll.node`; ran complete `npm run build` (**PASS**); restored isolated preview |

### Full build

```
npm run build  → PASS (prisma-generate-safe --force && react-router build)
```

Not substituted with `react-router build` alone for the final gate.

---

## 2. Existing validation architecture audit

| Layer | Existing behavior |
|---|---|
| Form builder | `required`, `textFormat` presets, `minRequired` (checkbox), date format, file size/count |
| Storefront JS | Inline errors, textFormat patterns, email/phone/date/checkbox min, multi-step UI |
| Liquid | Native `required`, placeholders; Liquid-first snapshot |
| Registration API | Required core fields, textFormat server check, phone validator, conditional strip |
| Gaps | No min/max length UI, no domain policies, no numeric/date range builder, no shared advanced engine, no safe custom patterns |

Lifecycle now: Merchant Advanced rules → Save (validated) → Snapshot `validation` → Storefront evaluate → Server `evaluateFieldValidation` → Persist → (later) metafield sync only for accepted values.

---

## 3. Confirmed bugs and fixes

| Issue | Fix |
|---|---|
| Full `npm run build` EPERM under `shopify app dev` | Gracefully stop isolated preview before generate/build; restore after |
| Multi-step Next advanced without field validation | Next now validates current-step required + textFormat + advanced rules |
| Inline errors lacked `aria-invalid` | Set `aria-invalid` + `aria-describedby`; cleared on reset |

---

## 4. Supported validation rule matrix

| Field types | Rules |
|---|---|
| text / textarea / identifiers / address parts | min/max length, format presets (Unicode letters), starts/ends/contains, safeCharset, safePattern |
| email | length, allow/block domains, subdomain matching (label-boundary) |
| phone | length (existing international validator preserved) |
| number | min/max, integerOnly, decimalPlaces, nonNegative, positive |
| date | min/max ISO date, pastOnly / futureOnly (UTC date-only) |
| url | HTTPS-only, allowed http/https; reject javascript/data/file |
| dropdown / radio | allowedOptions |
| checkbox | min/max selections, allowedOptions |
| file / password / heading / newsletter / CTI | **No** merchant advanced rules (security preserved) |

Business presets (`postal_code`, `vat_like`, `company_id_like`) are **format-only** — not government verification.

---

## 5. Configuration schema

```json
{
  "validation": {
    "version": 1,
    "rules": [
      { "type": "minLength", "value": 9 },
      { "type": "maxLength", "value": 14 },
      { "type": "format", "value": "digits" },
      { "type": "safePattern", "pattern": "##-####" }
    ],
    "errorMessage": "Enter a valid registration number."
  }
}
```

Stored on `FormConfig.fields[].validation`. Legacy `textFormat` still works. Max 12 rules/field. Invalid configs rejected on Save (not silently discarded).

---

## 6. Merchant UI

Advanced → **Validation rules** (type-gated controls) + local **Test validation** (does not dirty form / no API / no persistence) + **Validation** badge on configured rows. Save / Discard unchanged.

---

## 7. Shared evaluation architecture

`app/lib/field-validation.ts` — pure functions shared by Admin tester, save validation, registration API. Storefront mirrors the same safePattern/format/domain semantics in `registration-form.js` (no `new RegExp(merchantPattern)`).

Semantics: Unicode code-point length; optional empty skips advanced rules; `false`/`0` not empty; identifiers stay strings (leading zeros); dates compared as `YYYY-MM-DD` UTC date-only; domain policies use exact or `endsWith('.'+policy)` only.

---

## 8. Server-side enforcement

`api.register.tsx` evaluates authoritative saved field `validation` after conditional applicability. Client rules/visibility ignored. Failures return 400 before persistence / Flow / metafield side effects.

---

## 9. Conditional and multi-step compatibility

Hidden/inapplicable fields skip advanced validation and do not block steps. Step Next validates current step. Final submit re-validates all applicable fields. Phase 05 AND/OR preserved.

---

## 10. Customer metafield compatibility

Phase 06 unchanged: only accepted registration values sync; submission plans, only_if_empty, compareDigest, Flow payload timing untouched.

---

## 11. Safe custom pattern decision

**Unrestricted merchant RegExp: NOT implemented** (ReDoS).

Shipped instead:

- Named format presets (linear charset checks, Unicode letters via `\p{L}` in engine code — not merchant-supplied).
- **safePattern** DSL: `#` digit, `@` letter, `*` alnum, `.` any, `?` optional previous, `\` escape — full-value linear match, max 64 tokens, no `()[]{}+|^$`.

Feature-gap **#5 remains PARTIAL** (safe structured patterns only). A linear-time regex runtime / WASM would need separate approval.

---

## 12. ReDoS protection evidence

- No `new RegExp(merchantInput)` on storefront or server.
- Adversarial long input vs 64-token pattern completes &lt; 200ms in unit test.
- Pattern syntax rejects classic nested quantifier / alternation characters.
- Input capped at 10,000 chars; rule count capped at 12.

---

## 13. Changed files (primary)

| Path | Role |
|---|---|
| `app/lib/field-validation.ts` | Schema + engine + safe patterns |
| `app/components/FieldValidationEditor.tsx` | Advanced UI + tester |
| `app/routes/app.form-builder.tsx` | Persist + badge + Save validation |
| `app/routes/api.register.tsx` | Authoritative enforcement |
| `app/lib/storefront-form-snapshot.ts` | Public validation allowlist |
| `extensions-src/registration-form/registration-form.js` | Storefront UX + step gate |
| `tests/security/phase07-advanced-field-validation.test.mjs` | Regression |
| Docs: advanced-validation report, gap audit, checkpoint | Deliverables |

---

## 14. Database requirements

**None.** No migration.

---

## 15. Performance measurements

| Asset | Before | After | Δ | gzip after |
|---|---|---|---|---|
| Storefront JS | 164,108 | **171,076** | **+6,968** | ~49,456 |
| Storefront CSS | 43,930 | **43,930** | **0** | ~8,143 |
| Extra storefront network | — | **0** | — | — |
| New npm dependencies | — | **0** | — | — |

Admin form-builder chunk ~**180,155** B after rebuild (admin-only; includes validation editor).

---

## 16. Regression test results

| Suite | Result |
|---|---|
| `npm test` | **465/465** (448 + 17 Phase 07) |
| Typecheck | PASS |
| Lint | **0** errors / warnings |
| Phase 07 file | 17/17 PASS |

---

## 17. Full build results

| Command | Result |
|---|---|
| `npm run build:storefront` | PASS |
| `npm run build` (complete) | **PASS** |

---

## 18. Manual verification checklist (`test-kqnmlfaz`)

1. Text: min/max length + digits-only company ID / safePattern `##-####`.
2. Email: allow `acme.com` + subdomains; try `evil-acme.com` (must fail).
3. Number: min/max + integer only; try `NaN`.
4. URL: HTTPS only; try `javascript:`.
5. Custom error message appears storefront + tester.
6. Conditional hide → no error; show → validates.
7. Multi-step: invalid current step cannot Next.
8. Validation tester does not dirty Save bar.
9. Mobile layout + keyboard focus on first error.
10. Hard refresh: no raw comments / duplicate fields.

Browser left to owner.

---

## 19. Remaining limitations

- Unrestricted custom regex not available (#5 PARTIAL).
- Legacy `textFormat` letter presets remain ASCII (new format presets are Unicode).
- Phone ownership / email mailbox / VAT government verification not claimed.
- Live storefront browser pass not claimed in this report.

---

## 20. Updated feature-gap matrix

| # | Feature | Status |
|---|---|---|
| 4 | Field-specific validation rules | **COMPLETE (LOCAL)** |
| 5 | Custom regex validation | **PARTIAL** (safe structured patterns only; unrestricted RegExp not shipped) |

See `docs/approvefy-v2-feature-gap-audit.md`.
