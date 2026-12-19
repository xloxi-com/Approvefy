# Approvefy V2 — Phase 12B: Form Version History Implementation Report

> **Date:** 2026-12-06  
> **Branch:** `feature/approvefy-v2`  
> **Status:** **COMPLETE (LOCAL)** — durable persistence, restore-as-draft, retention, GDPR, automated verification  
> **No commit / push / deploy / production migration / Cron**

---

## 1. Baseline verification

| Check | Before | After |
|---|---|---|
| Branch | `feature/approvefy-v2` | unchanged |
| Suite | 545/545 | **554/554** (+9 Phase 12) |
| Lint | 0 / 0 | **0 / 0** |
| Typecheck | PASS | **PASS** |
| `npm run build` | PASS | **PASS** |
| Migrations (staging) | 28/28 | **29/29** |
| Storefront JS | 171,076 / 48,996 gzip | **171,076 / 48,996** (Δ0) |
| Storefront CSS | 43,930 / 8,075 gzip | **43,930 / 8,075** (Δ0) |
| Uncommitted work | Preserved | Preserved |

---

## 2. Exact migration SQL and Prisma schema

**Migration:** `prisma/migrations/20261206190000_phase12_form_config_revision/migration.sql`

Additive changes:
- `FormConfig.saveGeneration INTEGER NOT NULL DEFAULT 0`
- `UNIQUE INDEX FormConfig_id_shop_key (id, shop)`
- Table `FormConfigRevision` with composite FK `(formId, shop) → FormConfig(id, shop) ON DELETE CASCADE`
- Indexes: unique `(shop, formId, version)`, `(shop, formId, createdAt DESC)`, `(shop, createdAt DESC)`, `(shop, formId, configHash)`
- RLS enabled + `REVOKE ALL` from PUBLIC / anon / authenticated (Phase 03C pattern)
- **No** FK on `restoredFromId` (prune-safe nullable metadata) + `restoredFromVersion Int?`

Prisma models mirror the migration (`prisma/schema.prisma`).

---

## 3. Local backup location and checksums

**Directory:**  
`D:\Code Project\shopify apps\Approvefy\Approvefy\_approvefy-v2-backups\form-revision-pre-20261206-183953`

| File | SHA-256 |
|---|---|
| `approvefy_v2_staging.dump` | `1133c92f9270937a28d82b581dfe1d36094e3d052730908d8f0495b44ef94627` |
| `approvefy_v2_shadow.dump` | `c23182177e00512346c601e37c5f31d4e1e950ff8dfabdd8a8a78b93f054d1ae` |

Pre-migration staging: **28** migrations, **3** `FormConfig` rows. Credentials never printed.

---

## 4. Applied migration count

| Target | Host | Result |
|---|---|---|
| `approvefy_v2_staging` | `127.0.0.1:55433` | `migrate deploy` → **29/29** |
| `approvefy_v2_shadow` | `127.0.0.1:55433` | Additive SQL applied directly (no `_prisma_migrations` history) → table + `saveGeneration` verified |

Production: **not** migrated.

---

## 5. Initial revision strategy

**Lazy baseline (mandatory for pre-Phase-12 forms):**

1. On first meaningful update while `FormConfigRevision` count = 0:
   - Lock `FormConfig` (`FOR UPDATE`)
   - If current config hash ≠ incoming hash → insert **version 1** snapshot of the *existing* row (`changeSource=save`, summary `Initial configuration`, `createdAt=now()` — not fabricated historical time)
   - Persist new config as **version 2** (or version 1 if hashes already match)
2. Concurrent baseline: row lock + unique `(shop, formId, version)` prevents duplicate v1
3. New creates (blank / template / import / clone / default seed) write **version 1** atomically with the create

No uncontrolled bulk backfill.

---

## 6. Atomic save and concurrency architecture

`updateFormConfigWithRevision` / `createFormConfigWithRevision` (`app/lib/form-config-revision.server.ts`):

```
BEGIN;
  SELECT … FOR UPDATE;
  CAS: expectedSaveGeneration match (else CONFLICT);
  optional baseline insert;
  hash compare → skip write+revision if unchanged;
  UPDATE FormConfig + saveGeneration++;
  INSERT FormConfigRevision (MAX(version)+1);
  prune to latest 30;
COMMIT;
-- THEN outside txn: Shopify snapshot publish
```

Shopify metafield/snapshot publish remains outside the DB transaction. Toast distinguishes local save vs storefront sync failure.

---

## 7. Stale save protection

- Client sends `saveGeneration` with Save Bar submit
- Server rejects mismatch with `conflict: true` + clear error
- Response sets `preserveDraft: true` — editor state is not overwritten
- Successful save returns new `saveGeneration`

---

## 8. Snapshot allowlist

`buildFormConfigRevisionSnapshot` includes only form-scoped config: fields (stable identities, conditional, validation, metafield mapping, options, steps, widths), name, formType, enabled/isDefault, showProgressBar, storefront copy, customer tags ( `_afy_idem:*` stripped).

**Excluded:** registrations, passwords/default secrets, uploads/URLs, Shopify credentials/sessions, billing, FlowOutbox, ApprovalAuditLog, shop-wide theme/CSS/translations.

Shop-wide appearance / CSS / translations are **not** versioned in v1.

---

## 9. Merchant UI

- `FormVersionHistoryPanel` on Form Builder (lazy load on open)
- Paginated list: version, datetime, source, summary
- Preview / Compare / Restore as draft
- Restore loads editor draft only (`enabled=false`, `isDefault=false`); Save Bar required
- Banner: restored draft is not published/activated
- EN i18n keys + locale fallback merge (same pattern as health/test)

---

## 10. Comparison engine

`diffFormConfigSnapshots` — deterministic, stable field identity (`sortKey` / `translationKey`), categories for add/remove/order/label/required/options/conditional/validation/metafield/step/metadata/tags; bounded to 200 items; key-order-normalized hashing.

---

## 11. Restore-as-draft behavior

1. `restorePreview` API loads server revision (shop+form ownership)
2. Validates fields via plan sanitize + Form Health Check (no persist)
3. Confirm dirty editor replacement
4. Apply draft locally; track `pendingRestore`
5. Explicit Save → new revision with `changeSource=restore`, `restoredFromId` + `restoredFromVersion`
6. Never rewrites historical rows; never auto-publishes; never mutates registrations
7. Restoring v2 while current is v5 → next save creates v6

---

## 12. Retention and deletion

| Rule | Implementation |
|---|---|
| Keep latest **30** / form | Prune after successful insert |
| Monotonic versions | Never reuse numbers |
| Restore refs | Nullable `restoredFromId` **without FK** + `restoredFromVersion` metadata |
| Permanent form delete | `ON DELETE CASCADE` |
| Disable/archive | No history delete |

---

## 13. GDPR compatibility

- `shop/redact`: explicit `FormConfigRevision.deleteMany({ shop })` before FormConfig delete; CASCADE as backup
- Permanent form `deleteMany` cascades revisions
- Temporary disable does **not** delete history
- Revisions contain no customer submission PII by allowlist

---

## 14. Changed files (primary)

| Path | Role |
|---|---|
| `prisma/schema.prisma` | `FormConfigRevision` + `saveGeneration` + `@@unique([id,shop])` |
| `prisma/migrations/20261206190000_phase12_form_config_revision/` | Additive SQL |
| `app/lib/form-config-revision-snapshot.ts` | Allowlist, hash, diff |
| `app/lib/form-config-revision.server.ts` | Atomic save / list / get / compare / prune |
| `app/routes/app.api.form-version-history.tsx` | Admin read-only + restorePreview API |
| `app/components/FormVersionHistoryPanel.tsx` | Merchant UI |
| `app/routes/app.form-builder.tsx` | Wired saves + UI + CAS |
| `app/routes/app.form-config.tsx` | Clone via revision helper |
| `app/lib/create-form-from-template.server.ts` | Template create |
| `app/lib/form-config-portable.server.ts` | Import create |
| `app/lib/default-form-config.server.ts` | Default seed create |
| `app/routes/app.settings.tsx` | Identity repair via revision helper |
| `app/lib/gdpr-compliance.server.ts` | Redaction accounting |
| `app/lib/cached-settings.server.ts` | `saveGeneration` select |
| `app/lib/form-builder-admin-ui-i18n.ts` | Strings |
| `tests/security/phase12-form-version-history.test.mjs` | New tests |
| `tests/security/phase03c-….test.mjs` | Expected migration count 29 |
| Docs | This report + gap + checkpoint |

---

## 15. Database storage / performance (staging measurements)

| Metric | Observation |
|---|---|
| Typical snapshot | Small wholesale form ≪ 5 KB JSON |
| Retention worst case | 30 revs × ~20 KB ≈ ~600 KB / form (est.) |
| History list | Indexed `(shop, formId, createdAt DESC)` + version cursor |
| Save overhead | One locked read + optional 1–2 inserts + prune; publish still outside txn |
| Concurrent baseline | Verified: unique versions, ≥1 success + conflict sibling |

---

## 16. Storefront asset differences

| Asset | Δ raw | Δ gzip |
|---|---|---|
| `registration-form.js` | **0** | **0** |
| `registration-form.css` | **0** | **0** |
| Extra storefront requests | **0** |
| New npm dependencies | **0** |

---

## 17. Added regression tests

`tests/security/phase12-form-version-history.test.mjs` (9):
- Allowlist / idem tag strip / password exclusion
- Deterministic hash
- Diff categories
- Migration additive SQL contracts
- Write-path wiring audit
- Storefront size lock
- Staging: create, unchanged skip, conflict, retention 30, cascade delete, tenant isolation, restore metadata after prune
- Staging: concurrent baseline
- Retention constant = 30

Existing Phase 03C fresh/upgrade bootstrap updated for **29** migrations.

---

## 18. Full verification results

| Gate | Result |
|---|---|
| Staging migrate deploy | PASS (29) |
| Shadow additive SQL | PASS |
| Prisma generate | PASS (after preview unlock) |
| Isolated `tsc --noEmit` | PASS |
| Isolated `npm run lint` | PASS (0 errors / 0 warnings) |
| Isolated `npm run build` | PASS |
| Isolated `npm test` | **554/554** PASS |
| Phase 12 DB tests | PASS |

---

## 19. Manual browser checklist (owner)

On `test-kqnmlfaz.myshopify.com` Form Builder:

1. ☐ Open existing form → Version history → empty or after first save shows v1  
2. ☐ Change fields → Save → history shows new version + summary  
3. ☐ Unchanged Save → no extra version  
4. ☐ Preview historical version  
5. ☐ Compare two versions  
6. ☐ Restore as draft with dirty editor → confirm → draft loads; Discard restores prior saved  
7. ☐ Restore → Save → new monotonic version with restore source  
8. ☐ Confirm storefront not auto-published solely by restore  
9. ☐ Health check + Test registration still work; no side effects from history nav  
10. ☐ Permanent delete form → revisions gone  

---

## 20. Remaining limitations

- Shop-wide appearance / CSS / translations not versioned  
- Actor attribution often null  
- Production migration / Cron **not** approved  
- Manual browser QA not claimed by agent  
- Plan-limit enable/disable flag flips do not create history rows (system enforcement)  
- `isDefault` clearing of sibling forms during save does not create sibling revisions  

---

## 21. Updated 30-feature gap matrix impact

Feature **#9 Form version history and restore** → **COMPLETE (LOCAL)**.

Matrix becomes **20 COMPLETE / 10 PARTIAL / 0 MISSING / 0 BROKEN**.

---

## 22. Future production migration approval checklist

1. ☐ Explicit owner approval for production `migrate deploy` of `20261206190000_phase12_form_config_revision` only  
2. ☐ Fresh production backup + SHA-256 verification  
3. ☐ Confirm additive-only SQL (no DROP/TRUNCATE)  
4. ☐ Staging parity already green (this report)  
5. ☐ Deploy app build that understands `saveGeneration` / revisions **before or with** migrate  
6. ☐ Post-migrate smoke: create/save/list/restore draft on one non-prod shop first if available  
7. ☐ No Cron required for v1 retention (in-transaction prune)  
8. ☐ Rollback plan: keep revision tables; roll back application only (do not DROP history)  
9. ☐ GDPR `shop/redact` path verified on staging after migrate  
10. ☐ Monitor FormConfig save latency after rollout  

---

## Feature status

**#9 COMPLETE (LOCAL)** — durable `FormConfigRevision` persistence, safe restore-as-draft, retention 30, GDPR/cascade, automated verification succeeded. Production remains blocked pending separate approval.
