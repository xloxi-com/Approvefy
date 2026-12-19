# Approvefy V2 — Phase 11: Smart Form Health Check

> **Date:** 2026-12-06  
> **Branch:** `feature/approvefy-v2`  
> **Status:** **LOCAL COMPLETE** (suite **545/545**; storefront JS/CSS Δ0; **0** new migrations)  
> **Preview store:** `test-kqnmlfaz.myshopify.com` (manual browser verification left to owner)  
> **No commit / push / deploy / production changes**

---

## 1. Baseline verification

| Check | Result |
|---|---|
| Branch | `feature/approvefy-v2` |
| Prior suite (Phase 10) | **521/521** |
| Full-project lint | **PASS** (`eslint --max-warnings 0`) |
| Storefront JS | 171,076 raw / 48,996 gzip |
| Storefront CSS | 43,930 raw / 8,075 gzip |
| Migrations | 28/28 |
| Feature matrix | 18 COMPLETE / 10 PARTIAL / 2 MISSING / 0 BROKEN |
| Uncommitted work | Preserved |

---

## 2. Existing architecture audit

Reusable engines (not duplicated):

| Area | Module |
|---|---|
| Conditional graph | `validateConditionalGraph` (Phase 05) |
| Advanced validation config | `validateFieldValidationConfigs` (Phase 07) |
| Metafield compatibility | `sanitizeCustomerMetafieldMapping`, duplicates, reserved (Phase 06) |
| Plan entitlements | `sanitizeFormFieldsJsonForPlan`, `planAllows*` |
| Form type filtering | `filterFieldsForFormType` |
| Test Registration Mode | Separate synthetic submission path (Phase 10) |
| Snapshot publish | Save-time only — health check never publishes |

Distinctions enforced:

- **Static configuration checks** → Form Health Check  
- **Synthetic submission tests** → Test Registration Mode  
- **Live Shopify verification** → `NOT_CHECKED` / explicit admin definition discovery  

---

## 3. Official Shopify documentation reviewed

- App design / UX forms & alerts guidance (`shopify.dev/docs/apps/design*`)
- Accessibility (`shopify.dev/docs/apps/build/accessibility`)
- App Home Polaris web components (`s-banner`, `s-badge`, `s-button`, `s-box`, `s-stack`)
- Built for Shopify requirements (clarity, no misleading readiness claims)

---

## 4. Health-check engine architecture

**Module:** `app/lib/form-health-check.ts`  
**Endpoint:** `POST /app/api/form-health-check` (admin-only)

- Deterministic, bounded (`FORM_HEALTH_MAX_FIELDS` 80, JSON 400 KB, diagnostics ≤ 200)
- Side-effect-free flags always false (including `configurationSaved` / `snapshotsPublished`)
- Reuses existing validators; does not rewrite merchant configuration
- Draft vs saved sources; plan sanitization identical to save path

---

## 5. Diagnostic catalog (categories)

| Category | Examples |
|---|---|
| `fields` | Missing protected fields, duplicate identities/singletons, unsupported types, empty labels, invalid widths, missing/duplicate options |
| `conditional` | Protected targets, missing sources, self-refs, cycles, disabled sources, missing option comparisons |
| `validation` | Invalid advanced rules, unsupported type combinations |
| `multistep` | Plan entitlement, empty steps, invalid step numbers, protected fields on later steps |
| `metafields` | Unresolved mappings, duplicates, reserved destinations, incompatible types; live definition `NOT_CHECKED` |
| `approval` | Local mode PASS / unknown `NOT_CHECKED` |
| `flow` | Code presence noted; live execution `NOT_CHECKED` |
| `files` | Plan entitlement, invalid counts/sizes; malware `NOT_CHECKED` |
| `plan` | Multi-step / file upload entitlements |
| `accessibility` | Label PASS; keyboard/SR/WCAG `NOT_CHECKED` |
| `snapshot` | Draft warning; unknown live sync `NOT_CHECKED` |
| `isolation` | Side-effect-free PASS |
| `configuration` | Source labeling; `_afy_idem` warning |

---

## 6. Error / warning / not-checked semantics

| Severity | Meaning |
|---|---|
| PASS | Verified by the applicable local check |
| WARNING | Valid-ish config with a potential issue |
| ERROR | Confirmed invalid/unsafe configuration |
| NOT_CHECKED | Requires external/manual verification |
| NOT_APPLICABLE | Feature not configured |

Overall statuses: **Ready for configuration review** · **Needs attention** · **Configuration errors** · **Not checked**

Skipped/`NOT_CHECKED` items are **not** counted as passed. Forms are **not** labeled production-ready merely because static checks pass.

---

## 7. Merchant UI

- Compact **Form health** panel in Form Builder (no new nav page)
- Check / Recheck, draft vs last-saved, counts, expandable details
- Important `s-banner` only for errors/warnings after a fresh check
- Stale results when editor config revision changes
- **Open test registration** links to Phase 10 modal
- Does not dirty Save Bar

---

## 8. Stable issue navigation

**Review field** resolves diagnostics by stable `fieldKey` (`sortKey` / translationKey / type), expands the matching row (`data-field-sort-key`), focuses and scrolls — no array-index navigation; no auto-fix.

---

## 9–11. Compatibility

- Conditional: Phase 05 graph + soft dependency/option warnings  
- Advanced validation: Phase 07 config validators  
- Metafields: Phase 06 local rules; live definition existence explicitly `NOT_CHECKED`  
- Approval/Flow: local mode only; live Flow execution `NOT_CHECKED`  
- Files: limits + plan; no uploads/signed URLs  

---

## 12. Activation safety

- Health check does **not** add a new mandatory activation gate  
- Existing save/activation validators remain authoritative  
- Warnings do not auto-block; confirmed contract errors continue to fail existing save validators  
- No auto-disable of active forms; no auto-save/publish  

---

## 13. Test Registration Mode follow-up

Behavioral assertions confirm Phase 10 runner/endpoint:

- No import of nodemailer / flow-outbox modules  
- No `flowTriggerReceive(` / `metafieldsSet(` / `customerCreate(` calls  
- No `prisma.registration.create`  
- `assertTestModeSideEffectFree` remains true  

Responsibilities stay separated: Health Check = config audit; Test Mode = synthetic submission validation.

---

## 14. Idempotency marker isolation

| Surface | Status |
|---|---|
| Tag merge / normalize | Stripped |
| Form export | Stripped |
| Clone (`normalizeFormCustomerTagsFromDb`) | Stripped |
| Health check | Warns if markers present on tags |
| Snapshots / Flow payloads | Markers not applied to customer-facing tags |

---

## 15. Security and side-effect evidence

Endpoint: `authenticate.admin`, shop/form ownership, plan gates, forged `persist`/`publish` rejected, no body logging.  
Runner `sideEffects.*` always `false`. Tests assert zero storefront coupling and no Save Bar mutation.

---

## 16. Localization coverage

New Form Builder chrome keys added to EN pack with merge fallbacks for fr/de/es/it/nl/pl/pt (same Phase 10 pattern).  
**Remaining limitation:** non-EN locales fall back to English for new health-check strings until translated packs are filled.

---

## 17. Changed files

| Path | Change |
|---|---|
| `app/lib/form-health-check.ts` | **New** engine |
| `app/routes/app.api.form-health-check.tsx` | **New** admin endpoint |
| `app/components/FormHealthCheckPanel.tsx` | **New** UI |
| `app/routes/app.form-builder.tsx` | Panel wiring + Review field |
| `app/lib/form-builder-admin-ui-i18n.ts` | Health strings |
| `tests/security/phase11-form-health-check.test.mjs` | **New** 24 tests |
| `docs/approvefy-v2-form-health-check-report.md` | This report |
| `docs/approvefy-v2-feature-gap-audit.md` | #12 update |
| `docs/approvefy-v2-checkpoint.md` | Phase 11 checkpoint |

---

## 18. Database requirements

- **New migrations:** 0  
- **Schema changes:** none  
- Health checks perform **no** durable writes  

---

## 19. Performance measurements

| Metric | Before | After | Δ |
|---|---|---|---|
| Storefront JS raw | 171,076 | 171,076 | **0** |
| Storefront JS gzip9 | 48,996 | 48,996 | **0** |
| Storefront CSS raw | 43,930 | 43,930 | **0** |
| Storefront CSS gzip9 | 8,075 | 8,075 | **0** |
| New deps | — | 0 | — |
| Typical check | — | &lt; 500 ms | — |
| Max 80-field check | — | &lt; 2000 ms | — |

---

## 20. Added regression tests

`phase11-form-health-check.test.mjs` — **24** tests (healthy form, protected/duplicate/unsupported fields, select/conditional/validation/multistep/metafield/plan/file diagnostics, NOT_CHECKED accounting, draft/saved, bounds, side effects, endpoint separation, Save Bar, storefront isolation, Phase 10 import/call isolation, `_afy_idem`, performance).

---

## 21. Full verification results

| Check | Result |
|---|---|
| Typecheck | PASS |
| Full-project lint | PASS |
| Storefront check | PASS (Δ0) |
| `npm test` | **545/545** (521 + 24) |
| `npm run build` | PASS |
| Production untouched | Yes |

---

## 22. Manual verification checklist

Store: `test-kqnmlfaz.myshopify.com`

1. Open a valid form → Check form health → review counts.  
2. Create an invalid draft (e.g. empty dropdown options) → verify ERROR.  
3. Click Review field → confirm correct row expands/focuses.  
4. Fix issue → Recheck.  
5. Add unresolved metafield mapping → WARNING.  
6. Edit after check → stale banner.  
7. Confirm Save/Discard unchanged by health actions.  
8. Confirm no auto activation/publication.  
9. Open Test registration from health panel.  
10. Keyboard / responsive spot-check.

---

## 23. Remaining limitations

- Live Shopify metafield definition / Flow execution / snapshot sync / WCAG are `NOT_CHECKED` by design.  
- Non-EN health chrome falls back to English.  
- No automatic satisfiability solver for arbitrary conditional logic.  
- Health check does not replace Test Registration Mode or live Plus verification.  
- Features #9 (version history) and other PARTIAL items remain unchanged.

---

## 24. Updated feature-gap matrix

Feature **#12 Smart form configuration health checks** → **COMPLETE (LOCAL)**.

Matrix: **19 COMPLETE / 10 PARTIAL / 1 MISSING / 0 BROKEN**.
