# Approvefy V2 — Phase 10: Safe Test Registration Mode

> **Date:** 2026-12-06  
> **Branch:** `feature/approvefy-v2`  
> **Status:** **LOCAL COMPLETE** (suite **521/521**; storefront JS/CSS Δ0; **0** new migrations)  
> **Preview store:** `test-kqnmlfaz.myshopify.com` (manual browser verification left to owner)  
> **No commit / push / deploy / production changes**

---

## 1. Baseline verification

| Check | Result |
|---|---|
| Branch | `feature/approvefy-v2` |
| Prior suite (Phase 09) | 496/496 |
| Storefront JS (pre) | 171,076 B |
| Storefront CSS (pre) | 43,930 B |
| Migrations | 28/28 |
| Lint / build | Clean baseline preserved |
| Uncommitted work | Preserved (no commit/push) |

---

## 2. Existing registration architecture audit

| Stage | Pure validation? | Side effects |
|---|---|---|
| Required / format / advanced validation | Yes | None |
| Conditional applicability + hidden strip | Yes | None |
| Canonical normalization | Yes | None |
| Duplicate email checks | No | DB read |
| Customer create / update | No | Shopify Admin API |
| Registration row insert | No | Prisma write |
| Tags / metafields / CTI | No | Shopify writes |
| Approval / rejection | No | DB + Shopify |
| Email notifications | No | SMTP / provider |
| FlowOutbox / `flowTriggerReceive` | No | DB + Shopify Flow |
| File uploads | No | Signed URL + storage |
| Snapshot publish / checkout grants | No | Metafield writes |

**Design decision:** Extract shared pure helpers into `app/lib/registration-validation.ts` and run Test Mode through `runTestRegistration` — never call the live `api.register` workflow and “undo” side effects.

---

## 3. Official Shopify documentation reviewed

- Polaris App Home / web-component modal patterns (`s-modal`, `command` / `commandFor`, `showOverlay` / `hideOverlay`)
- App Home migration from Polaris React (save bar / native forms)
- Protected customer data requirements (data minimization; do not persist test PII; no production customer fetches for samples)
- Collect-only-what-you-need guidance (no password capture in test mode)

---

## 4. Test mode UX

- Compact **Test form** action beside Live preview in the form builder (no new nav page)
- `s-modal` dialog: Test registration heading, Test mode banner, draft vs last-saved toggle
- Interactive fields with multi-step navigation and conditional visibility after a run
- Fill sample data / Reset / Run test registration / Close
- Structured results panel with statuses: passed / failed / warning / not_tested / simulated
- Local modal state only — does **not** dirty Save Bar or mutate editor fields
- Admin UI strings via `form-builder-admin-ui-i18n` (EN + localized fallbacks)

---

## 5. Shared validation design

| Module | Role |
|---|---|
| `app/lib/registration-validation.ts` | Pure required/format/conditional/advanced validation shared with `api.register` |
| `app/lib/test-registration-mode.ts` | Side-effect-free runner + synthetic samples + category reports |
| `app/lib/conditional-logic.ts` | Phase 05 evaluator (reused) |
| `app/lib/field-validation.ts` | Phase 07 engine (reused) |
| `app/lib/customer-metafield-mapping.ts` | Phase 06 local compatibility (reused; no writes) |

Custom field values accept **submit-name or stable field-key** aliases (`lookupRegistrationFieldValue`) so admin test inputs keyed by `sortKey` match live registration semantics.

---

## 6. Authenticated test endpoint

**Route:** `POST /app/api/test-registration` (`app/routes/app.api.test-registration.tsx`)

| Guard | Behavior |
|---|---|
| Auth | `authenticate.admin` only |
| Tenant | Shop from session; form ownership `FormConfig.id + shop` |
| Source | `draft` (validate unsaved fields with same config validators as save) or `saved` (load DB config) |
| Plan | Multi-form lock + plan field sanitization |
| Size | `TEST_REGISTRATION_MAX_JSON_BYTES` (400 KB); max 80 fields |
| Reject | Forged `persist` / `createCustomer` / `emitFlow` flags |
| Persist | Never writes registrations, customers, FlowOutbox, uploads, or snapshots |
| Logging | Does not log raw request bodies / field values |

**Explicitly not** a client flag on public `api.register`.

---

## 7. Side-effect isolation architecture

Test path is a dedicated pure runner. Result always reports:

```ts
sideEffects: {
  customersCreated: false,
  registrationsWritten: false,
  metafieldsWritten: false,
  emailsSent: false,
  flowEventsEmitted: false,
  filesUploaded: false,
  snapshotsPublished: false,
}
```

No transaction-rollback “safety net” around live Shopify calls.

---

## 8–12. Simulation coverage

| Area | Behavior |
|---|---|
| Conditional logic | Reuses Phase 05; validates applicable fields only; reports visibility map |
| Advanced validation | Reuses Phase 07; field-level issues; safePattern DSL only |
| Metafield mapping | Local compatibility / unresolved warnings; **no** live overwrite conflict claim; no metafield reads/writes |
| Approval | Predicted pending vs auto from shop settings; **not executed** |
| Flow | Predicted eligibility (`registration_submitted` / approved path); **no** FlowOutbox / `flowTriggerReceive` |
| Files | Metadata-only simulation; clarifies signatures/malware not verified; no signed URLs |

---

## 13. Privacy and security analysis

- Transient in-memory test values; cleared on modal close/reset
- No DB / audit / analytics / localStorage persistence of test payloads
- Synthetic samples only (`test@example.com`, Example Trading Ltd., etc.)
- No password field in test UI; no real customer record retrieval
- Admin-only endpoint; tenant isolation on form ownership
- Protected customer data: minimize processing; do not encourage real customer PII entry

---

## 14. Import/export idempotency follow-up

| Check | Result |
|---|---|
| `_afy_idem:` stripped on export | Confirmed (`buildFormExportDocument`) |
| Stripped on `mergeUniqueCustomerTags` / `normalizeFormCustomerTagsFromDb` | Confirmed |
| Test runner warns if markers present on tags | Warning category `idem` |
| Storefront / clone / templates | Markers never intended for customer-facing tags |
| Advisory locks | `pg_advisory_xact_lock` is **transaction-scoped** — compatible with pooled Prisma connections when work runs inside a single interactive transaction (existing Phase 09 design). No schema change. |

---

## 15. Changed files

| Path | Change |
|---|---|
| `app/lib/registration-validation.ts` | **New** shared pure validation stage |
| `app/lib/test-registration-mode.ts` | **New** test runner + samples |
| `app/routes/app.api.test-registration.tsx` | **New** admin test endpoint |
| `app/components/TestRegistrationModal.tsx` | **New** merchant UI |
| `app/routes/api.register.tsx` | Reuse pure helpers (no behavior change intended) |
| `app/routes/app.form-builder.tsx` | Test form action + modal wiring |
| `app/lib/form-builder-admin-ui-i18n.ts` | Test mode strings |
| `app/lib/form-customer-tags.ts` | Idempotency strip on merge (Phase 09 follow-up) |
| `tests/security/phase10-test-registration-mode.test.mjs` | **New** behavioral + isolation tests |
| `docs/approvefy-v2-test-registration-mode-report.md` | This report |
| `docs/approvefy-v2-feature-gap-audit.md` | Feature #11 update |
| `docs/approvefy-v2-checkpoint.md` | Phase 10 checkpoint |

---

## 16. Database requirements

- **New migrations:** 0  
- **Schema changes:** none  
- Test mode performs **no** durable writes

---

## 17. Performance measurements

| Metric | Before | After | Δ |
|---|---|---|---|
| Storefront JS | 171,076 B | 171,076 B | **0** |
| Storefront CSS | 43,930 B | 43,930 B | **0** |
| Storefront network (test mode) | — | 0 | — |
| New dependencies | — | 0 | — |
| New migrations | — | 0 | — |

Test functionality is admin-only (route + modal). Pure runner overhead is in-process validation only.

---

## 18. Added regression tests

`tests/security/phase10-test-registration-mode.test.mjs` — **25** tests covering:

- Valid / missing required / advanced validation failures  
- Conditional hide / conditionally required / AND-OR  
- Multi-step simulation  
- Draft vs saved labeling  
- Invalid draft (protected conditional target)  
- Synthetic samples / reset isolation  
- Metafield simulated + unresolved warnings  
- Approval + Flow simulation (no delivery claims)  
- File metadata simulation  
- Oversized input / plan restrictions  
- Shared pure validation parity  
- `_afy_idem` strip + warning  
- Endpoint separation from `api.register`  
- Modal does not dirty Save Bar  
- Zero storefront coupling  
- Side-effect isolation category  

---

## 19. Full verification results

| Check | Result |
|---|---|
| Isolated typecheck | PASS (post-fixes) |
| Lint (touched files, max-warnings 0) | PASS |
| Storefront build / asset sizes | Δ0 (171,076 / 43,930) |
| Full `npm run build` | PASS (recorded in final verification) |
| Full `npm test` | **521/521** (496 prior + 25 Phase 10) |
| Phase 10 isolation tests | 25/25 PASS |
| Production DB / Cron / secrets | Untouched |

---

## 20. Manual verification checklist

Store: `test-kqnmlfaz.myshopify.com`

1. Open an existing registration form in Form Builder.  
2. Click **Test form**.  
3. Fill sample / valid synthetic data → Run → expect Passed validation categories.  
4. Clear required fields → Run → expect field-level required failures.  
5. Change conditional source values → Run → confirm visibility / required behavior.  
6. If multi-step: navigate steps inside the modal.  
7. Review metafield / approval / Flow result rows (simulated / warning — not live verified).  
8. Edit a field without saving → select **Unsaved draft** → Run (must not auto-save).  
9. Confirm no new customer / registration / email / FlowOutbox row.  
10. Reset + Close → confirm Save/Discard still reflects only real editor edits.

Browser automation intentionally left to the owner.

---

## 21. Remaining limitations

- Live Shopify customer/metafield/Flow delivery is **not** verified by Test Mode (by design).  
- File testing is metadata-only (no content signature / malware scan).  
- Approval prediction uses local shop approval mode only — no external business verification.  
- Metafield overwrite conflicts are **not** checked against live customer values.  
- Non-EN admin packs fall back to English for new Test Mode chrome strings until translated.  
- Tablet preview (#10) and form health checks (#12) remain out of scope.

---

## 22. Updated feature-gap matrix

Feature **#11 Safe test registration mode** → **COMPLETE (LOCAL)**.

Live Shopify integration paths remain separately tracked; simulated categories must not be treated as live verification.
