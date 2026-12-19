# Approvefy V2 — Phase 12: Form Version History — Architecture Proposal

> **Date:** 2026-12-06  
> **Branch:** `feature/approvefy-v2`  
> **Status:** **PROPOSAL — BLOCKED ON MIGRATION APPROVAL**  
> **Implementation:** Not started (durable persistence requires a new additive Prisma model)  
> **No commit / push / deploy / production changes**  
> **No migration created or applied**

---

## 1. Baseline verification

| Check | Result |
|---|---|
| Branch | `feature/approvefy-v2` |
| Suite | **545/545** PASS |
| Full-project lint | **0** errors / warnings (prior Phase 11 verification) |
| `npm run build` | PASS (prior Phase 11) |
| Migrations | **28/28** |
| Storefront JS | 171,076 raw / 48,996 gzip |
| Storefront CSS | 43,930 raw / 8,075 gzip |
| Feature matrix (pre-proposal) | 19 COMPLETE / 10 PARTIAL / 1 MISSING / 0 BROKEN |
| Uncommitted work | Preserved |

---

## 2. Existing architecture audit — can we reuse durable schema?

### Verdict: **No — a new additive model is required**

| Candidate | What it is | Suitable for form version history? |
|---|---|---|
| `FormConfig` | Current form only (`fields` JSON + metadata) | **No** — overwrites on save; no historical rows |
| Storefront snapshot `revision` | Publish token derived from `updatedAt` timestamps in Shopify metafield JSON | **No** — not a full config archive; only latest published payload |
| Client `loaderRevision` refs in Form Builder | UI sync guards | **No** — ephemeral |
| `ApprovalAuditLog` | Registration approval lifecycle events | **No** — wrong domain; must not store form configs |
| `FlowOutbox` | Durable Flow delivery | **No** — wrong domain; PII/delivery constrained |
| `Registration.customData` metafield plan | Per-registration submit-time snapshot | **No** — customer-scoped, not form history |
| Import/export JSON | Portable merchant backup | **No** — not durable server history; no pagination/CAS |
| `AppSettings` theme/translations/CSS | **Shop-scoped** appearance & copy | **No** — not per-form revision store |

**Conclusion:** Reliable version history cannot reuse the existing durable schema without unsafe workarounds (JSON accumulation on `FormConfig`, misusing audit/Flow tables, or in-memory history). Per Phase 12 mandatory rules, those workarounds are rejected.

---

## 3. Official Shopify documentation reviewed

- App Home Save Bar / `data-save-bar` vs programmatic Save Bar API  
- App Home Polaris web components (modals, tables/lists, banners)  
- Forms & saving UX expectations  
- Protected customer data minimization  
- Built for Shopify clarity (restore must not silently publish/activate)

---

## 4. Proposed revision storage architecture

### New model: `FormConfigRevision`

Additive, tenant-scoped, append-oriented history of **authoritative saved** form configurations.

**Change sources (enum-like strings):**

| Source | When |
|---|---|
| `create` | Blank / first create |
| `template` | Template-based create |
| `import` | Portable import create |
| `clone` | Clone create |
| `save` | Form builder successful save |
| `restore` | Save after restore-as-draft |

**Not created for:** editor open, preview, Test Registration, Health Check, failed/unchanged saves, registrations, approvals, Flow delivery.

### Form-scoped vs shop-scoped

| Form-scoped (in revision snapshot) | Shop-scoped (NOT copied into every revision) |
|---|---|
| `fields` (+ conditional, validation, metafield mapping, steps, widths, options) | `AppSettings.themeSettings` |
| `name`, `formType`, `showProgressBar` | `AppSettings.customCss` |
| `storefrontHeading` / `Description` / `SubmitButtonText` | `AppSettings.formTranslations` |
| `customerTags` (after `_afy_idem:*` strip) | SMTP / email templates / approval settings |
| `enabled`, `isDefault` (recorded for fidelity; restore-as-draft must not auto-activate/default) | Billing / plan |

Optional later: “appearance pin” references only — do not dump shop CSS into every row in v1.

---

## 5. Exact Prisma schema (proposed — not applied)

```prisma
/// Phase 12 durable form configuration history (additive).
/// Append-only merchant-facing revisions of FormConfig saves.
model FormConfigRevision {
  id                 String   @id @default(cuid())
  shop               String
  formId             String
  /// Monotonic per (shop, formId); starts at 1
  version            Int
  /// Snapshot schema contract version (portable allowlist)
  schemaVersion      Int      @default(1)
  /// Canonical SHA-256 hex of normalized snapshot JSON
  configHash         String
  /// Allowlisted form configuration JSON (no PII submissions, no secrets)
  snapshot           Json
  /// Short merchant-facing summary (localized key + params preferred at render time)
  changeSummary      String?
  /// create | template | import | clone | save | restore
  changeSource       String
  /// Session user id / collaborator id when available; null if unknown
  actorId            String?
  /// Prior revision id when this version was created via restore+save
  restoredFromId     String?
  createdAt          DateTime @default(now())

  form FormConfig @relation(fields: [formId, shop], references: [id, shop], onDelete: Cascade)

  @@unique([shop, formId, version], map: "FormConfigRevision_shop_formId_version_key")
  @@unique([shop, formId, configHash, changeSource, createdAt], map: "FormConfigRevision_dedupe_soft_key") // optional; prefer app-level unchanged suppression
  @@index([shop, formId, createdAt(sort: Desc)], map: "FormConfigRevision_shop_formId_createdAt_desc_idx")
  @@index([shop, createdAt(sort: Desc)], map: "FormConfigRevision_shop_createdAt_desc_idx")
  @@index([shop, formId, configHash], map: "FormConfigRevision_shop_formId_configHash_idx")
}
```

**Required companion change on `FormConfig`:**

```prisma
model FormConfig {
  // ... existing fields ...
  /// Optimistic concurrency token for stale editor protection (additive)
  saveGeneration Int @default(0)

  revisions FormConfigRevision[]

  @@unique([id, shop], map: "FormConfig_id_shop_key") // needed for composite FK if not already present
}
```

> **Note:** Today `FormConfig.id` is globally unique (`@id`). Composite FK `(formId, shop)` requires either:
> - `@@unique([id, shop])` on `FormConfig` (safe additive), or  
> - FK on `formId` only + app-enforced shop match (weaker).  
> **Recommendation:** add `@@unique([id, shop])` + composite FK for tenant-enforced integrity (matches `Registration` / `FlowOutbox` pattern).

### Proposed SQL (illustrative)

```sql
-- Additive only. Do not apply without explicit approval.
ALTER TABLE "FormConfig" ADD COLUMN IF NOT EXISTS "saveGeneration" INTEGER NOT NULL DEFAULT 0;

CREATE UNIQUE INDEX IF NOT EXISTS "FormConfig_id_shop_key" ON "FormConfig"("id", "shop");

CREATE TABLE "FormConfigRevision" (
  "id" TEXT NOT NULL,
  "shop" TEXT NOT NULL,
  "formId" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "schemaVersion" INTEGER NOT NULL DEFAULT 1,
  "configHash" TEXT NOT NULL,
  "snapshot" JSONB NOT NULL,
  "changeSummary" TEXT,
  "changeSource" TEXT NOT NULL,
  "actorId" TEXT,
  "restoredFromId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FormConfigRevision_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "FormConfigRevision_shop_formId_version_key"
  ON "FormConfigRevision"("shop", "formId", "version");

CREATE INDEX "FormConfigRevision_shop_formId_createdAt_desc_idx"
  ON "FormConfigRevision"("shop", "formId", "createdAt" DESC);

CREATE INDEX "FormConfigRevision_shop_createdAt_desc_idx"
  ON "FormConfigRevision"("shop", "createdAt" DESC);

CREATE INDEX "FormConfigRevision_shop_formId_configHash_idx"
  ON "FormConfigRevision"("shop", "formId", "configHash");

ALTER TABLE "FormConfigRevision"
  ADD CONSTRAINT "FormConfigRevision_formId_shop_fkey"
  FOREIGN KEY ("formId", "shop") REFERENCES "FormConfig"("id", "shop")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "FormConfigRevision" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "FormConfigRevision" FROM PUBLIC;
-- Mirror Phase 03C revoke pattern for anon/authenticated if present
```

**Migration name (when approved):**  
`20261206190000_phase12_form_config_revision`  
**Target:** isolated staging + shadow only (`approvefy_v2_staging` / `approvefy_v2_shadow`).  
**Production migrate:** forbidden until separately authorized.

---

## 6. Atomic save and concurrency design

```
BEGIN;
  SELECT ... FROM FormConfig WHERE id=$formId AND shop=$shop FOR UPDATE;
  -- or CAS: WHERE saveGeneration = $expectedGeneration
  UPDATE FormConfig SET fields=..., saveGeneration = saveGeneration + 1, updatedAt=now()
    WHERE id=$formId AND shop=$shop AND saveGeneration=$expected;
  -- if 0 rows → conflict (stale editor)
  INSERT FormConfigRevision (version = MAX(version)+1, snapshot, configHash, ...);
COMMIT;
-- THEN (outside txn): existing storefront snapshot publish (Shopify API)
```

| Requirement | Design |
|---|---|
| Failed form save | No revision row |
| Failed revision insert | Rollback form update (same txn) |
| Concurrent saves | Row lock / unique `(shop,formId,version)` |
| Unchanged save | Compare `configHash`; skip revision (and optionally skip write) |
| Retry dedupe | Same hash + same saveGeneration → no second version |
| Stale editor | Require client to send `saveGeneration`; reject mismatch |
| Shopify publish | Outside DB txn; local save success ≠ live snapshot proof |

---

## 7. Historical snapshot allowlist

**Include:** fields (identities, labels, placeholders, required/enabled, options, widths, conditionalLogic, validation, steps), formType, showProgressBar, storefront heading/description/button, customerTags (stripped), enabled/isDefault flags, schemaVersion.

**Exclude:** registrations, passwords, uploads/URLs, tokens, sessions, credentials, FlowOutbox, ApprovalAuditLog, customer PII, `_afy_idem:*`, billing, shop-wide theme/CSS/translations blobs.

**Privacy note:** Field labels/options are merchant free text — retain only as needed for restore; prune via retention; never log full snapshots.

---

## 8. Merchant UI design (post-approval)

- Compact **Version history** action in Form Builder  
- Paginated list: version #, createdAt, summary, source  
- Preview / Compare / Restore as draft  
- Actor shown only when `actorId` legitimately available  
- Preserve Form Elements compactness; use `s-modal` / supported tables  
- Existing Save Bar for restore-as-draft → Save/Discard  

---

## 9. Comparison architecture

Deterministic `diffFormConfigSnapshots(a, b)`:

- Stable field identity (`sortKey` / translationKey) primary key  
- Categories: fields added/removed/changed, order, required, options, conditional, validation, multistep, metafields, form metadata  
- Normalize equivalent JSON (sorted keys, stripped empties)  
- Bound output size; no unnecessary sensitive dumps  

Reuse portable normalization patterns from Phase 09 where helpful.

---

## 10. Safe restoration workflow

1. Select revision (server-loaded by id + shop + formId)  
2. Preview / compare  
3. Run Phase 11 health check + current validators on historical snapshot  
4. Confirm **Restore as draft** (warn if editor dirty)  
5. Load into editor only — **no DB overwrite yet**  
6. Merchant reviews; Save Bar Save/Discard  
7. On successful Save → new revision `N+1` with `changeSource=restore`, `restoredFromId` set  
8. Never rewrite/delete historical rows 2…N  

Must **not** auto-publish, activate, set default, change approval/checkout/billing, or mutate registrations.

---

## 11. Historical compatibility rules

Validate with current engines before draft load / before save:

- Protected fields, supported types, conditional graph, validation/safePattern, multistep, plan entitlements, file upload, metafield local compatibility  
- Unresolved Shopify definitions → WARNING / NOT_CHECKED (no auto-create)  
- Invalid → block save with actionable errors; do not silently drop settings  
- Preserve stable field identities on same-form restore  

---

## 12. Retention and growth estimates

| Parameter | Recommendation (v1) |
|---|---|
| Max revisions / form | **30** (prune oldest after new insert succeeds) |
| Never delete | Current `FormConfig` row |
| Max snapshot JSON | Align with portable limits (~400 KB request bound; typical form ≪ 50 KB) |
| Growth (est.) | 50 forms × 30 revs × 20 KB ≈ **~30 MB**/shop worst case; typical much smaller |
| Cleanup | In-transaction prune after insert; optional deferred worker **propose before prod Cron** |
| Form delete | `ON DELETE CASCADE` revisions |
| `shop/redact` | Delete revisions with FormConfig (extend GDPR deleteMany) |
| Uninstall | Same as shop redact path |

---

## 13. Security and privacy analysis

- Admin auth + shop ownership + form ownership + revision ownership  
- Server-authoritative revision fetch (never trust browser-supplied snapshot as stored truth)  
- Bound list/page sizes; XSS-safe rendering of labels  
- Cross-shop ID forgery rejected  
- No full snapshot logging  
- GDPR: no customer submissions in revisions; redaction deletes history with shop  

---

## 14. Changed files (this phase)

| Path | Status |
|---|---|
| `docs/approvefy-v2-form-version-history-proposal.md` | **Created** (this document) |
| `docs/approvefy-v2-feature-gap-audit.md` | Updated #9 proposal note |
| `docs/approvefy-v2-checkpoint.md` | Phase 12 proposal checkpoint |
| Prisma migration / feature code | **Not created** (awaiting approval) |

---

## 15–18. Performance / tests / verification / manual checklist

**Deferred until after migration approval.** Targets remain: storefront Δ0, paginated history, bounded diffs, save overhead measured on staging.

Manual checklist for `test-kqnmlfaz.myshopify.com` remains as specified in the Phase 12 brief (save → history → preview → compare → restore draft → discard/save → health → test mode) — executable only after implementation.

---

## 19. Remaining limitations (proposal stage)

- Feature **not implemented**; durable history **missing** until migration approved and built.  
- Shop-scoped appearance/translations not versioned per form in v1.  
- Actor attribution may be null depending on session claims.  
- Live Shopify snapshot publish remains separate from revision create.  

---

## 20. Feature-gap matrix impact

Feature **#9 Form version history and restore** remains **MISSING** (proposal complete; durable persistence not shipped).

Do **not** mark COMPLETE without durable revision rows + verified save/restore tests.

---

## 21. Required approvals (blockers)

Before implementation continues, explicit owner approval is required for:

1. **Additive Prisma migration** creating `FormConfigRevision` (+ `FormConfig.saveGeneration` and `@@unique([id, shop])`).  
2. **Isolated staging/shadow apply only** (loopback ports; no production).  
3. Retention policy of **30 revisions/form** and CASCADE-on-form-delete.  
4. Optional later: background prune worker / production Cron (separate approval).  

### Approval response template

> Approve Phase 12 migration `FormConfigRevision` (+ `saveGeneration`, `FormConfig @@unique([id, shop])`) for isolated local staging/shadow only, retention 30/form, then implement history UI/compare/restore.

Until that approval is received, Phase 12 stays at **proposal only** — no migration files, no schema application, no incomplete in-memory workaround.
