# Approvefy V2 — Phase 06: Shopify Customer Metafield Mapping

> **Date:** 2026-12-06  
> **Branch:** `feature/approvefy-v2`  
> **Status:** **LOCAL COMPLETE** (suite **448/448**; live Shopify read-back **not claimed**)  
> **Preview store:** `test-kqnmlfaz.myshopify.com` (authorized; browser verification left to owner)

---

## 1. Baseline verification

| Check | Result |
|---|---|
| Branch | `feature/approvefy-v2` |
| Pre-change suite | 436/436 (Phase 05 baseline) |
| Storefront JS | **164,108** bytes (Δ0) |
| Storefront CSS | **43,930** bytes (Δ0) |
| Migrations | **28/28** (no new migration) |
| Admin API | **2026-10** |
| Uncommitted work | Preserved (no commit/push) |

---

## 2. Existing architecture audit

| Area | Finding |
|---|---|
| Form field JSON | Mapping stored on `FormConfig.fields[].customerMetafieldMapping` (same pattern as conditional logic) |
| Company metafields | CTI `company_metafield` path unchanged — **not** confused with customer metafields |
| Customer tags | Unchanged |
| Checkout guard / `$app:approvefy` | Explicitly excluded from destinations |
| Approval | Hooked after customer GID exists (manual / auto / bulk / B2B engine) |
| FlowOutbox | Unchanged schema; approved may fire after or near metafield sync (see §10) |
| GDPR | Sync status lives in `Registration.customData` → deleted with registration redaction |
| Durable pattern | Reused `_approvefyV2Workflow` meta (grant-outbox style) — **no new DB table** |

**Confirmed prior gap:** no general FormField → Customer `metafieldsSet` path (gap #13).

---

## 3. Official Shopify documentation reviewed

Reviewed (Admin API **2026-10**):

- Metafields overview / definitions / data types  
- `metafieldsSet` + **compareDigest** CAS  
- `metafieldDefinitions` with `ownerType: CUSTOMER`  
- Protected customer data guidance  

**Notes:** Shopify Dev MCP `graphql_schema` / store tools were unavailable this session (`Protected resource` / namespace error). Implementation follows documented Admin GraphQL contracts and existing CTI `metafieldsSet` usage in-repo.

---

## 4. Mapping configuration schema

Stored on form field JSON (no DB migration):

```json
{
  "customerMetafieldMapping": {
    "version": 1,
    "enabled": true,
    "definitionId": "gid://shopify/MetafieldDefinition/123",
    "namespace": "custom",
    "key": "vat_number",
    "type": "single_line_text_field",
    "definitionName": "VAT number",
    "syncTiming": "on_approval",
    "overwritePolicy": "only_if_empty"
  }
}
```

At registration submit, a revision-safe plan is stamped into:

`customData._approvefyCustomerMetafieldPlan`

Server never trusts storefront-supplied namespace/key/type/definitionId for writes — only the stamped plan (or sanitized form fields as fallback).

---

## 5. Supported field type matrix

| Approvefy field | Shopify types |
|---|---|
| text, email, phone, dropdown, radio, company_*, address parts, names, country | `single_line_text_field` |
| textarea, address | `multi_line_text_field` |
| number | `number_integer`, `number_decimal` |
| date | `date` |
| url / text | `url` |
| checkbox (multi) | `list.single_line_text_field` |
| checkbox / radio / dropdown | `boolean` (explicit coercion) |

**Excluded:** password, file_upload, heading, newsletter, company_tax_information, `file_reference`, resource references, app-owned / reserved namespaces.

Canonical option **ids** preferred over display labels. Invalid values are skipped (not truncated/coerced silently). `false` and `0` are not treated as empty.

---

## 6. Merchant UI

- Advanced settings → **Customer metafield mapping** (eligible fields only)
- Enable, search definitions, show name / namespace.key / type / compatibility
- Sync timing + overwrite policy copy
- Remove mapping
- Collapsed row badge: **Metafield**
- Duplicate destination blocked on Save
- Create-definition hint → Shopify Settings → Custom data → Customers (no auto-create)

API: `GET /app/api/customer-metafield-definitions` (authenticated Admin).

---

## 7. Synchronization architecture

1. Registration stamps `_approvefyCustomerMetafieldPlan`
2. After approval creates/links Shopify customer GID:
   - Commit `customerMetafieldSyncStatus: pending` in `_approvefyV2Workflow`
   - Read existing metafields + compareDigest
   - Apply overwrite policy
   - `metafieldsSet` in batches of ≤25
   - Persist `synced` / `skipped` / `conflict` / `failed`
3. Conditional gate: only applicable fields (server evaluator; Phase 05)
4. Best-effort wrappers — approval lifecycle never fails solely due to metafield sync

**No** metafield writes on storefront registration response path.

---

## 8. Overwrite and conflict handling

| Policy | Behavior |
|---|---|
| `only_if_empty` (default) | Skip write when existing value is non-empty (`false`/`0` count as present) |
| `overwrite` | Write with compareDigest CAS |

On compareDigest / stale conflict: status **`conflict`**, preserve merchant value, no uncontrolled retry overwrite.

Empty registration answers → skip (never erase Shopify metafields). Removing a form mapping does not delete Shopify metafields.

---

## 9. Conditional logic compatibility

Uses Phase 05 `evaluateAllVisibility` / `isFieldApplicable` when form fields are available. Hidden/inactive values are not written. Client visibility is ignored. Historical answers use the **submission plan snapshot**, not a newer form mapping alone.

---

## 10. Shopify Flow ordering

| Event | Ordering vs metafield sync |
|---|---|
| Registration submitted | Before any customer metafield sync (no customer yet / pending) |
| Registration approved | Enqueued **after** best-effort metafield sync on primary create/link paths; **not a hard guarantee** under crash between DB approve and sync, or alternate paths |
| Registration rejected | No metafield sync |

**Do not imply** mapped customer metafields are already present when a Flow workflow starts unless sync status is `synced`. Mapped values are **not** added to Flow payloads.

FlowOutbox schema/lifecycle unchanged.

---

## 11. Required Shopify scopes

Already present (no elevation requested):

- `read_customers`
- `write_customers`

Metafield definition discovery uses Admin GraphQL under these scopes. No new scopes in this phase.

---

## 12. Protected customer data

Writes use Admin API with offline/admin session for the owning shop only. Customer GID tenant-checked via registration `shop`. Logs sanitize emails / customer GIDs / tokens. No storefront exposure of mapping destinations. No automatic Customer Account / storefront metafield access enablement.

---

## 13. Changed files (primary)

| Path | Role |
|---|---|
| `app/lib/customer-metafield-mapping.ts` | Schema, matrix, serialize, plan snapshot |
| `app/lib/customer-metafield-definitions.server.ts` | Definition discovery |
| `app/lib/customer-metafield-sync.server.ts` | Sync + CAS + durable status |
| `app/lib/b2b-approval-state.ts` | Workflow meta fields |
| `app/components/CustomerMetafieldMappingEditor.tsx` | Advanced UI |
| `app/routes/app.api.customer-metafield-definitions.tsx` | Admin discovery API |
| `app/routes/app.form-builder.tsx` | Persist + UI + duplicate guard |
| `app/routes/api.register.tsx` | Plan stamp |
| `app/models/approval.server.ts` | Approval hooks |
| `app/lib/b2b-approval-engine.server.ts` | B2B company approval hook |
| `app/routes/app.customers.$id.tsx` | Sync status badge |
| `tests/security/phase06-customer-metafield-mapping.test.mjs` | Regression tests |
| `docs/approvefy-v2-customer-metafield-mapping-report.md` | This report |
| `docs/approvefy-v2-feature-gap-audit.md` | Gap #13 update |
| `docs/approvefy-v2-checkpoint.md` | Checkpoint update |

---

## 14. Database requirements

**None for this phase.** Mapping JSON + workflow sync status in existing `FormConfig.fields` / `Registration.customData`.

**Future (optional, requires approval):** dedicated outbox table + SKIP LOCKED worker if async retry beyond approval-path best-effort is required. Current design mirrors grant-outbox-in-customData without a new migration.

---

## 15. Performance

| Metric | Result |
|---|---|
| Storefront JS | 164,108 → **164,108** (Δ0) |
| Storefront CSS | 43,930 → **43,930** (Δ0) |
| Storefront network | No new requests |
| Registration path | Plan stamp only (no Shopify metafield write) |
| Definition discovery | Admin-only, paginated, 60s cache |
| New dependencies | **None** |

---

## 16. Regression test results

| Suite | Result |
|---|---|
| Full `npm test` | **448/448** pass (436 prior + 12 Phase 06) |
| Typecheck | PASS |
| Lint | **0** errors / warnings |
| Storefront build `--check` | PASS (sizes unchanged) |
| App build | PASS (`react-router build`; full `npm run build` blocked by Prisma EPERM while `shopify app dev` holds the query engine lock) |

---

## 17. Live Shopify read-back evidence

**Not claimed PASS.**

Blockers:

1. Shopify Dev MCP store GraphQL tools unavailable (`Protected resource` / namespace discovery error).
2. Owner browser verification deferred by request.
3. No permanent live metafield definitions created without explicit permission.

Code paths are ready for synthetic verify on `test-kqnmlfaz.myshopify.com` once definitions exist and MCP/CLI Admin access works.

---

## 18. Manual verification checklist

1. Form Builder → eligible field → Advanced → enable Customer metafield mapping.
2. Search definitions; select compatible destination; Save / Discard.
3. Confirm Metafield badge on collapsed row; duplicate destination Save error.
4. Submit synthetic registration; confirm `_approvefyCustomerMetafieldPlan` in DB customData.
5. Approve (manual / auto / bulk); read customer metafield via Admin GraphQL.
6. Pre-seed non-empty metafield; confirm `only_if_empty` skip vs `overwrite`.
7. Conditional hide source field; confirm value not written.
8. Customer detail shows Metafield sync status separate from Approval status.
9. Confirm Flow approved still fires; do not assume metafields present in Flow unless status synced.

---

## 19. Feature-gap matrix update

Gap **#13 Customer metafield mapping** → **COMPLETE (LOCAL)** — live read-back pending owner/MCP.

See `docs/approvefy-v2-feature-gap-audit.md`.
