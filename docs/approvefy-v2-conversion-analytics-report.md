# Approvefy V2 — Phase 13F / 13F.2: Conversion Analytics & Registration Funnel

> **Status:** **COMPLETE (LOCAL)** — lifecycle analytics (13F) + privacy-preserving session funnel (13F.2)  
> **Branch:** `feature/approvefy-v2`  
> **Suite:** **664/664** (647 → +17 Phase 13F.2)  
> **Migrations:** staging **31/31** (+1 `RegistrationAnalyticsSession`; production **not** migrated)  
> **Storefront:** JS 174,016 / 50,017 gzip (+2,543 raw); CSS **Δ0** (44,157 / 8,199 gzip)  
> **Implementation:** `docs/approvefy-v2-conversion-funnel-implementation-report.md`

---

## 1. Baseline verification

| Check | Result |
|---|---|
| Branch | `feature/approvefy-v2` |
| Dirty tree | Preserved |
| Migrations | **30/30** up to date |
| Storefront JS/CSS | Δ0 |

---

## 2. Existing analytics architecture audit

| Area | Evidence | Finding |
|---|---|---|
| Admin metrics | `app/models/registration-analytics.server.ts` L18–49 | All-time `groupBy(status)` only (total/pending/approved/denied) |
| API | `app/routes/app.api.analytics.tsx` | Authenticated wrapper around `getAnalytics` |
| Home / Customers | `app._index.tsx`, `app.customers._index.tsx` | Displays those counts |
| Prisma | No `AnalyticsEvent` model | **No form view/start storage** |
| Storefront | `registration-form.js` ~L1043 | `ShopifyAnalytics.meta.page.customerId` is **logged-in customer id**, not form analytics |
| Form identity on Registration | Not a column; formId used at submit then discarded | Form comparison incomplete for historical rows |
| Audit | `ApprovalAuditLog` | Usable for completed approval actor types |

**Confirmed gaps**

1. No form views / starts → cannot compute submission conversion or abandonment honestly.  
2. No dedicated analytics page / date ranges / trends.  
3. `formId` not persisted → form performance incomplete until stash (now added for new submits).  
4. Zero-denominator rates not previously defined for conversion metrics.

---

## 3. Official documentation reviewed

| Source | Use |
|---|---|
| Shopify Customer Privacy API | Analytics consent for optional behavioral tracking |
| Protected customer data | Minimize PII; no raw field values in analytics |
| Polaris App Home Table / Page | Merchant dashboard UI |
| Admin API 2026-10 | No new Admin analytics APIs invented |
| PostgreSQL `date_trunc` / indexes | Day buckets + `[shop, createdAt]` |

---

## 4. Confirmed analytics gaps (honest)

| Desired metric | Status |
|---|---|
| Form views | **Available (LOCAL)** — consented `RegistrationAnalyticsSession.viewedAt` |
| Form starts | **Available (LOCAL)** — first meaningful interaction `startedAt` |
| Session funnel | **Available (LOCAL)** — view/start/submit rates; separate from lifecycle |
| Successful submissions | **Available** (Registration.createdAt) |
| Status cohort / approval rates | **Available** |
| Approval time | **Available** (reviewedAt − createdAt) |
| Auto vs manual approvals | **Available** (ApprovalAuditLog) |
| Country breakdown | **Available** when `customData.country` present |
| Form comparison | **Available going forward** via `_approvefyFormId`; legacy → Unknown |

---

## 5. Exact metric definitions

See `METRIC_DEFINITIONS` in `app/lib/conversion-analytics.ts`.

**Date semantics:** `[start, end)` UTC; UI shows inclusive UTC calendar days. Max range **366** days. Presets 7 / 30 / 90 / custom.

**Approval rate (of submissions):** approved ÷ submissions (pending included in denominator).  
**Approval rate (of reviewed):** approved ÷ (approved + rejected).  
Zero denominator → `—` / unavailable (never NaN/Infinity).

**Successful submissions:** durable Registration rows with `createdAt` in range. Failed client submits and Test Mode excluded (they never create rows). Re-applications that update an existing row without a new `createdAt` are **not** counted as new submissions.

---

## 6. Merchant dashboard

New route: **`/app/analytics`** (nav: Analytics).

Provides: date presets + custom UTC dates, form filter, lifecycle metrics, honest Not tracked cards for views/starts, cohort lifecycle banner, daily trend table, form performance table, country table, all-time snapshot, metric definitions, CSV export.

No fabricated sample data. No new chart library.

---

## 7. Funnel calculation architecture

**Shipped:** Application **cohort** report: Submitted → current Pending / Approved / Rejected.

**Not shipped:** Session-based View → Start → Submit → Approved (would be misleading without events).

Labeled explicitly in UI (`funnelNote`).

---

## 8. Registration and approval data sources

| Metric | Source |
|---|---|
| Submissions / status cohort | `Registration` (`shop`, `createdAt`, `status`) |
| Reviews in range | `Registration.reviewedAt` + status |
| Approval duration | `reviewedAt - createdAt` (sample ≤5000) |
| Auto / manual | `ApprovalAuditLog` `approval.completed` + `actorType`, joined to Registration for form filter |
| Country | `customData->>'country'` |
| Form | `customData->>'_approvefyFormId'` + `FormConfig.name` |

---

## 9. Consent and privacy design

- **No new storefront behavioral tracking** this phase → no new consent surface required for views/starts.  
- Operational Registration rows remain necessary for app function (not optional analytics beacons).  
- CSV/export contains aggregates only; formula-injection sanitized.  
- Future view/start events **must** respect Customer Privacy analytics consent (see migration proposal).

---

## 10. Event deduplication and abuse protection

- No public analytics write endpoint added.  
- Existing `getAnalytics` / new report loaders require `authenticate.admin`.  
- Future ingestion endpoint requirements documented in migration proposal (proxy auth, allowlist, body limits, RL).

---

## 11. Date range and timezone

Aggregation + day buckets: **UTC**. Display note clarifies UTC. Merchant IANA timezone display not implemented (remaining limitation).

---

## 12. Form-level reporting

- New registrations stash `_approvefyFormId` in `customData` (no migration).  
- Report groups by that key; missing → “Unknown form (legacy)”; missing FormConfig → “Deleted or unknown form”.  
- Stable id, not display name.

---

## 13. Country reporting

Uses accepted registration `customData.country` (business country). Does **not** infer from phone dial, IP, browser language, admin locale, or merchant country. Empty → `UNKNOWN`.

---

## 14. Preview and Test Mode exclusion

No analytics writers in Live Preview, device preview, Test Registration Mode, or Health Check. Verified by regression tests. Test Mode never persists Registration rows.

---

## 15. Database architecture and query plans

- Fixed parallel query set (≤9) per report.  
- Indexed filters on `Registration(shop, createdAt)` / status.  
- Duration sample `LIMIT 5000`.  
- Country `LIMIT 50`.  
- Forms `LIMIT 200` catalog.  
- Local smoke: cohort + `date_trunc` queries execute successfully against staging (`approvefy_v2_staging`).  
- **0** new tables/indexes this phase.

---

## 16. Retention and GDPR

- No new event retention (no event table).  
- Existing Registration / ApprovalAuditLog GDPR paths unchanged.  
- Future event retention specified in migration proposal only.

---

## 17. Changed files

| Path | Change |
|---|---|
| `app/lib/conversion-analytics.ts` | Pure metrics / dates / CSV / definitions |
| `app/lib/conversion-analytics.server.ts` | Aggregations + CSV builder |
| `app/lib/conversion-analytics-ui-i18n.ts` | EN UI strings (fallback for other langs) |
| `app/routes/app.analytics.tsx` | Merchant dashboard + CSV export |
| `app/routes/app.tsx` | Nav + web-components route |
| `app/lib/settings-app-nav-ui-i18n.ts` | Analytics nav label |
| `app/lib/form-customer-tags.ts` | `_approvefyFormId` stash/extract |
| `app/routes/api.register.tsx` | Persist form id on submit |
| `tests/security/phase13f-conversion-analytics.test.mjs` | 15 tests |
| `docs/approvefy-v2-conversion-analytics-report.md` | This report |
| `docs/approvefy-v2-conversion-analytics-migration-proposal.md` | Event table proposal |
| `docs/approvefy-v2-feature-gap-audit.md` | #28 update |
| `docs/approvefy-v2-checkpoint.md` | Phase 13F |

---

## 18. Database requirements

**None applied.** Proposal only for `RegistrationAnalyticsEvent`.

---

## 19. Before/after performance

| Asset | Before | After | Δ |
|---|---|---|---|
| Storefront JS raw | 171,473 | 171,473 | **0** |
| Storefront CSS raw | 44,157 | 44,157 | **0** |
| Storefront requests | — | — | **0** |
| New deps / paid services | — | — | **0** |
| Migrations | 30 | 30 | **0** |

Admin: one authenticated report loader; fixed SQL parallelism; no polling.

---

## 20. Added regression tests

`phase13f-conversion-analytics.test.mjs` — **15** tests (dates, rates, CSV injection, form id stash, admin auth/export, query bounds, preview exclusion, storefront Δ0, migration proposal presence).

---

## 21. Full verification results

| Check | Result |
|---|---|
| `tsc --noEmit` | PASS |
| `npm run lint` | 0/0 |
| `npm run check:storefront` | PASS |
| `npm run build` | PASS (session) |
| `npm test` | **647/647** (session) |
| Prisma | 30/30 |

---

## 22. Manual verification checklist

Store: `test-kqnmlfaz.myshopify.com`

1. Open **Analytics** in app nav.  
2. Exercise 7d / 30d / 90d / custom UTC ranges.  
3. Filter by form (new submits after this build should attribute).  
4. Read metric definitions + Not tracked cards.  
5. Empty range behavior.  
6. Compare submission counts to Customers list for same period.  
7. Approve/reject a synthetic registration; confirm rates / reviews-in-range.  
8. Confirm Test Mode / Form Builder preview do not change analytics.  
9. Export CSV; verify no PII columns / leading `=` sanitized.  
10. Confirm registration still works if Analytics page errors.  
11. Mobile layout of tables/metrics.  
12. Consent: no new storefront beacon to verify this phase.

---

## 23. Remaining limitations

- Form views / starts / session conversion not tracked.  
- Legacy registrations lack `_approvefyFormId`.  
- Merchant local timezone display not implemented (UTC only).  
- Auto/manual counts depend on `approval.completed` audit coverage.  
- UI strings EN-primary (nav translated; page body EN fallback).  
- Visual browser QA not claimed.

---

## 24. Production release blockers (preserved)

Unchanged: 08B stopped; production migrates for FlowOutbox / FormConfigRevision / RateLimitBucket not done; Flow live evidence (#15); Plus B2B (#18); a11y/i18n (#29); storefront first-paint (#30). No commit/push/deploy this phase.

---

## 25. Feature #28 status

**PARTIAL** (improved). Lifecycle analytics LOCAL; impression funnel **blocked** on migration approval. Not marked COMPLETE.
