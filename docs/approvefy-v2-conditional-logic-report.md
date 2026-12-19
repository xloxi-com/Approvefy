# Approvefy V2 — Phase 05: Advanced Conditional Field Logic (AND/OR)

> **Date:** 2026-12-06  
> **Branch:** `feature/approvefy-v2` (dirty tree preserved; **no commit / push / merge / deploy**)  
> **Status:** **LOCAL COMPLETE** — shared evaluator, admin Advanced editor, Liquid snapshot, storefront runtime, authoritative server validation. Manual browser verification on the preview store is **not claimed**.

---

## 1. Baseline verification

| Metric | Before (Phase 04C) | After Phase 05 |
|---|---:|---:|
| Isolated tests | 426/426 | **436/436** |
| Lint | 0/0 | **0/0** |
| Typecheck | PASS | **PASS** |
| Migrations | 28/28 | **28/28** (no new migration) |
| Storefront JS | 158,243 B | **164,108 B** (+5,865) |
| Storefront JS gzip | — | **46,853 B** |
| Storefront CSS | 43,720 B | **43,930 B** (+210) |
| Storefront CSS gzip | — | **8,120 B** |
| Extra storefront network | 0 | **0** |
| App build | PASS | **PASS** (`react-router build`) |

---

## 2. Existing architecture audit

- Form fields live as JSON on `FormConfig.fields` (hand-typed `FormField`, `validateField` — no Zod).
- Stable identities: `sortKey` (row), `translationKey` (custom submit), builtin `type`.
- **No prior AND/OR / showWhen engine.** Closest patterns: `enabled`, multi-step `step`, CTI country remount.
- Advanced settings already live in `SortableFieldRow` (`app/routes/app.form-builder.tsx`).
- Liquid-first snapshot allowlists public field props (`storefront-form-snapshot.ts`, 60 KB budget).
- Server required enforcement was core-type oriented (`api.register.tsx`); custom required was largely client-side.

**Integration choice:** optional `conditionalLogic` on each field JSON — **no database migration**.

---

## 3. Final rule schema

```json
{
  "version": 1,
  "enabled": true,
  "action": "show",
  "match": "all",
  "rules": [
    {
      "sourceFieldKey": "<sortKey|translationKey|type>",
      "operator": "equals",
      "value": "FR"
    }
  ]
}
```

- `match`: `"all"` (AND) or `"any"` (OR).
- `action`: `"show"` only in v1 (show when match succeeds).
- Limits: ≤10 rules/field, ≤200 chars/value, ≤50 fields with enabled rules.
- Omitted / disabled configs leave existing forms unchanged.

---

## 4. Supported field types and operators

| Source type | Operators |
|---|---|
| Text / email / phone / company / textarea / address parts | equals, not_equals, contains, not_contains, starts_with, ends_with, is_empty, is_not_empty |
| Dropdown / radio | equals, not_equals, is_empty, is_not_empty |
| Checkbox | is_checked, is_not_checked, includes, not_includes |
| Number | equals, not_equals, gt, lt, gte, lte, is_empty, is_not_empty |
| Country | equals, not_equals, is_empty, is_not_empty (ISO uppercase) |
| Date | equals, not_equals, is_empty, is_not_empty |

**Excluded sources:** heading, file_upload, company_tax_information, newsletter, password.  
**Excluded targets:** email, first_name, last_name, password (registration contract).

No arbitrary JS / unrestricted regex.

---

## 5. Dependency validation design

`validateConditionalGraph()` enforces:

- No self-reference.
- Sources must exist and be supported types.
- Operators valid for source type.
- **Preceding fields only** (array order).
- No later-step sources (`CROSS_STEP_FORWARD`).
- Cycle detection among conditional targets.
- Protected targets cannot enable rules.

Broken soft rules are stripped on save; blocking issues reject save.

---

## 6. Admin UI implementation

- Advanced → **Conditional logic** via `ConditionalLogicEditor`.
- Enable toggle, AND/OR match, add/remove conditions, source/operator/value inputs adapted by type.
- Collapsed row **Conditional** badge when enabled.
- Save/Discard via existing form dirty state; expand/collapse does not dirty.
- Live preview uses the same evaluator; preview value changes do **not** dirty config.

---

## 7. Storefront evaluation architecture

- Snapshot publishes sanitized `conditionalLogic`.
- Liquid wrappers expose `data-field-key` (+ `data-approvefy-conditional` when enabled).
- JS `initConditionalLogic` evaluates on `input`/`change` (no MutationObserver, no extra network).
- Hidden fields: `approvefy-cond-hidden` (display:none), `disabled`, `required` removed, `aria-hidden`.
- Values stashed client-side when re-shown; file zones marked `data-approvefy-cond-skip` and skipped on submit.
- No-JS fallback: fields remain visible; **server** still enforces applicable required rules.

---

## 8. Server validation architecture

`api.register.tsx`:

1. Build value map with `buildConditionalValueMap`.
2. `stripHiddenCustomFieldValues` — never trust client visibility.
3. `getCoreFieldRequirementsFromConfig(fields, values)` — required only when applicable/visible.
4. Tenant form config from shop-scoped cache; FlowOutbox path unchanged (no conditional payload injection).

---

## 9. Multi-step compatibility

- Sources limited to preceding fields / earlier-or-same steps.
- Visibility re-evaluates when earlier answers change.
- Inactive steps still use existing display toggling; conditionals apply within rendered DOM.
- Final server submission re-evaluates all applicable fields.

---

## 10. Liquid-first compatibility

- Snapshot allowlist extended; no secrets.
- First paint: progressive enhancement applies rules ASAP after enhance.
- Snapshot revision/publish path unchanged; comment sanitization preserved.
- No additional storefront requests.

---

## 11. Security findings

| Check | Result |
|---|---|
| Invalid refs / operators | Sanitized / stripped |
| Cycles / protected targets | Blocked on save |
| Oversized rules/values | Clipped / capped |
| Client visibility forge | Ignored; server re-evaluates |
| Hidden custom values | Stripped from customData |
| Hidden file uploads | Skipped client-side; server strip for custom keys |
| Prototype pollution / eval | Not used |
| FlowOutbox | Unchanged; payloads remain minimal |
| Cross-shop | Existing form config scoping |

---

## 12. Changed files (core)

- `app/lib/conditional-logic.ts` (new)
- `app/components/ConditionalLogicEditor.tsx` (new)
- `app/routes/app.form-builder.tsx`
- `app/components/FormBuilderLivePreviewField.tsx`
- `app/lib/storefront-form-snapshot.ts`
- `app/routes/api.register.tsx`
- `extensions-src/registration-form/registration-form.js`
- `extensions-src/registration-form/styles/registration-form.css`
- `extensions/registration-form/assets/*` (built)
- `extensions/registration-form/snippets/approvefy-storefront-form-fields.liquid`
- `tests/security/phase05-conditional-logic.test.mjs`
- `docs/approvefy-v2-conditional-logic-report.md`
- `docs/approvefy-v2-feature-gap-audit.md`
- `docs/approvefy-v2-checkpoint.md`

---

## 13. Database requirements

**None.** Optional JSON on existing `FormConfig.fields`. No Prisma migration.

---

## 14. Performance measurements

| Asset | Before | After | Δ |
|---|---:|---:|---:|
| Storefront JS raw | 158,243 | 164,108 | +5,865 |
| Storefront JS gzip | — | 46,853 | — |
| Storefront CSS raw | 43,720 | 43,930 | +210 |
| Storefront CSS gzip | — | 8,120 | — |
| Extra network | 0 | 0 | 0 |
| Third-party deps | 0 new | 0 new | — |

Increase is the compact evaluator + hide/disable wiring. Evaluation is O(fields × rules) with visibility memoization; no polling.

---

## 15. Added tests

`tests/security/phase05-conditional-logic.test.mjs` (10 tests): schema, operators, AND/OR + chains, graph restrictions, source/target gates, value map, contracts (no migration), backward compatibility.

---

## 16. Final build and test results

```
npm test (isolated)     436/436 PASS
typecheck               PASS
lint                    0 errors / 0 warnings
build:storefront        PASS
react-router build      PASS
```

---

## 17. Manual verification checklist (`test-kqnmlfaz`)

1. Form Builder → expand a custom text field → Advanced → enable Conditional logic.
2. Add rule: Country equals `FR` (AND); Save; confirm Conditional badge.
3. Live preview: change country → dependent field shows/hides without dirtying Save bar from preview alone.
4. Storefront: hard refresh; confirm no long flash of hidden required fields after JS enhance.
5. Submit with country ≠ FR and hidden required empty → success (server).
6. Forge visibility / submit hidden custom value → value must not persist in registration customData.
7. Multi-step: source on step 1, target on step 2; change step 1 answer; re-check visibility.
8. Delete/reorder source field → Save shows warning or strips broken rules safely.
9. Confirm email cannot enable conditional hide.
10. Confirm FlowOutbox still queues lifecycle events without conditional field dumps.

---

## 18. Remaining limitations

- Manual browser verification not run in this phase.
- Only `action: "show"` (no hide-when / multi-action groups).
- Preceding-field-only sources (by design).
- Liquid SSR still paints all enabled fields before JS enhance.
- Checkbox multi-value preview wiring is lighter than storefront.
- Custom required fields beyond core types still rely primarily on client + strip path (pre-existing gap partially improved for conditionals).

---

## 19. Updated feature-gap matrix

Feature **#1 Conditional field logic AND/OR** → **COMPLETE** (local).  
Totals: **COMPLETE 13 · PARTIAL 11 · MISSING 6 · BROKEN 0**.
