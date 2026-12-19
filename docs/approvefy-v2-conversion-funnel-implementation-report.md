# Approvefy V2 — Phase 13F.2 Conversion Funnel Implementation Report

> **Status:** COMPLETE (LOCAL)  
> **Branch:** `feature/approvefy-v2`  
> **Date:** 2026-12-06  
> **Production migrate / deploy / Cron / secrets:** **NOT** performed

---

## 1. Baseline verification

| Check | Result |
|---|---|
| Branch | `feature/approvefy-v2` |
| Pre-suite | 647/647 (Phase 13F lifecycle) |
| Migrations before | 30/30 staging |
| Storefront before | JS 171,473 / 49,239 gzip · CSS 44,157 / 8,199 gzip |
| Feature matrix before | 24 COMPLETE / 6 PARTIAL |

Uncommitted work preserved. No commit/push/deploy.

---

## 2. Reviewed migration proposal → revised architecture

Proposal draft (`RegistrationAnalyticsEvent` raw event rows) was **audited and redesigned** before apply:

**Chosen model:** compact `RegistrationAnalyticsSession` (one row per shop+form+sessionKeyHash) with `viewedAt` / `startedAt` / `submittedAt`.

**Why not raw events + aggregates:** reporting needs are session funnel counts; uniqueness + upserts cover dedupe; fewer writes; simpler retention; no unjustified dual tables.

---

## 3. Official documentation reviewed

| Topic | Source | Application |
|---|---|---|
| Customer Privacy API | shopify.dev/docs/api/customer-privacy | Gate on `analyticsProcessingAllowed()`; fail-closed if API missing/unknown |
| Consent changes | `visitorConsentCollected` | Re-check before view/start |
| App proxy | Shopify app proxy auth | `authenticate.public.appProxy` on ingest |
| GDPR | shop/redact | Delete analytics sessions with shop wipe |
| PostgreSQL upserts / indexes | PG docs | `ON CONFLICT` + composite indexes |
| Prisma pooling | existing `db.server` singleton | No extra client/pool |
| Vercel limits | existing architecture | Bounded body (2 KB); no long transactions |

**Consent policy:** optional behavioral analytics require analytics processing allowed. Merchant enabling collection does **not** override visitor consent. Registration works without analytics.

---

## 4. Exact Prisma schema and SQL

### Prisma

```prisma
model RegistrationAnalyticsSession {
  id             String    @id @default(cuid())
  shop           String
  formId         String
  sessionKeyHash String    @db.VarChar(64)
  viewedAt       DateTime?
  startedAt      DateTime?
  submittedAt    DateTime?
  registrationId String?
  expiresAt      DateTime
  createdAt      DateTime  @default(now())
  updatedAt      DateTime  @updatedAt

  @@unique([shop, formId, sessionKeyHash])
  @@index([shop, viewedAt])
  @@index([shop, startedAt])
  @@index([shop, submittedAt])
  @@index([shop, formId, viewedAt])
  @@index([expiresAt])
  @@index([shop, expiresAt])
}
```

### Migration

`prisma/migrations/20261206204500_phase13f2_registration_analytics_session/migration.sql`  
Additive `CREATE TABLE` + unique/indexes + RLS enable + revoke PUBLIC/anon/authenticated. No DROP/TRUNCATE.

---

## 5. Local backup and checksums

| Item | Value |
|---|---|
| Backup dir | `D:\Code Project\shopify apps\Approvefy\Approvefy\_approvefy-v2-backups\analytics-session-pre-20261206-203519` |
| Staging dump SHA-256 | `FF2733019BE3576D71D75A53688BE4AAA386EB284F012D166BAF4EFA94FDC4DD` |
| Shadow dump SHA-256 | `48585AC1C82EE476C3E5A920F089EC22A4FAC3BD31663BB6BFDF93E4097FD452` |
| Pre-migrate row counts | migrations=30, Registration=3, FormConfig=3 |
| Host/port | `127.0.0.1:55433` only |

---

## 6. Applied migration count

| Target | Result |
|---|---|
| Staging `approvefy_v2_staging` | **31/31** applied (`migrate deploy`) |
| Shadow validation | `migrate diff --from-migrations --to-schema-datamodel` → empty (schema matches) |
| Production | **not** migrated |

---

## 7. Session identity architecture

- Ephemeral 128-bit hex key in **browser memory** only (no cookie / localStorage).
- Scoped HMAC: `v1:` + HMAC(pepper, `shop|formId|sessionKey`).
- **Page reload = new tracked session** (documented; no cross-page identity promise).
- Lifetime: row `expiresAt = createdAt + 90d`; replay attribution window 24h from `createdAt`.
- Never email/IP/UA/fingerprint derived.

---

## 8. Consent and privacy architecture

- Storefront calls `Shopify.customerPrivacy.analyticsProcessingAllowed()`.
- Unknown / missing API → **no events** (fail-closed).
- Withdrawal: no further events; historical rows retained until 90-day expiry / GDPR wipe.
- Flag `APPROVEFY_ANALYTICS_COLLECTION` defaults off; isolated preview sets `1` locally only.

---

## 9. Event ingestion design

| Item | Detail |
|---|---|
| Endpoint | `POST /apps/customer-approval/analytics-session` → `/api/analytics-session` |
| Auth | App proxy session shop (server authoritative) |
| Body | `{ formId, event, sessionKey, clientTs? }` only · max 2048 bytes |
| Events | `form_view`, `form_start` |
| Requests | ≤1 view + ≤1 start per in-memory session (optional beacon/fetch; non-blocking) |
| Rate limit | Durable scope `analytics_shop` (180/min) — separate from registration |

---

## 10. Authoritative submission attribution

- After durable Registration persist in `api.register`.
- Client may send `analyticsSessionKey`; **never** trusts a client “success” event.
- `UPDATE … SET submittedAt = COALESCE(submittedAt, now)` — retry-safe.
- Failure / disabled collection: soft-skip; registration still succeeds.
- No Shopify mutations inside analytics DB transactions.

---

## 11. Funnel metric definitions

| Metric | Definition |
|---|---|
| Tracked form session | Ephemeral consented session row |
| Form viewed | `viewedAt ∈ [start,end)` |
| Form started | `startedAt ∈ range` |
| Tracked submission | Server `submittedAt ∈ range` |
| View→start | started_among_viewed ÷ viewed |
| View→submit | submitted_among_viewed ÷ viewed |
| Start→submit | submitted_among_started ÷ started |
| Non-completion | (started − submitted_among_started) ÷ started — **not** permanent abandonment |

Operational Registration totals remain **separate**. Zero denominators → unavailable (`—`). Start-only rows do **not** invent views.

---

## 12. Dashboard implementation

`/app/analytics` adds tracked session section: views, starts, tracked submissions, three rates, collection start date, coverage note, tabular a11y alternative. Lifecycle cohort unchanged.

---

## 13. Historical attribution

- `_approvefyFormId` stashed server-side only; internal key; not metafield/Flow payload by default.
- Legacy rows without stash → “Unknown form (legacy)”.
- No historical backfill of sessions.

---

## 14. Security and abuse protection

- App proxy auth; form ownership check; allowlisted events; body bound; clientTs skew ±15m; shop rate limit; high-cardinality session keys are **not** rate-limit bucket dimensions.
- Remaining limitation: client can still forge view/start beacons with valid proxy; mitigated by consent gate, rate limits, and server-only submit attribution.

---

## 15. Retention and deletion

| Policy | Value |
|---|---|
| Retention | **90 days** (`expiresAt`) |
| Cleanup | Batched `DELETE … LIMIT` via opportunistic ingest (~3%) + reusable with RL cleanup |
| Flow Cron | **Not** required / not activated |
| Form delete | Sessions for form deleted |
| shop/redact | All shop sessions deleted |
| App uninstall | Via shop redact / session wipe path |

---

## 16. Database query plans and measurements (local only)

Synthetic **2000** rows on staging:

- Funnel aggregate: **Index Only Scan** on `RegistrationAnalyticsSession_shop_formId_viewedAt_idx` · Execution **~0.93 ms**
- 20 upserts: **~9 ms** total (~0.45 ms avg)
- Concurrent duplicate views: single row preserved (integration test)

**Not** a production performance guarantee.

---

## 17. Connection pool impact

- Reuses singleton `db.server` PrismaClient.
- No new pool; short upserts; opportunistic cleanup batches ≤50; dashboard adds **2** bounded analytics queries in existing `Promise.all`.

---

## 18. Storefront request and asset differences

| Asset | Before | After | Δ |
|---|---|---|---|
| JS raw | 171,473 | 174,016 | +2,543 |
| JS gzip | 49,239 | ~50,030 | ~+791 |
| CSS raw/gzip | 44,157 / 8,199 | unchanged | **0** |

Extra requests: 0–2 per page session (`form_view`, optional `form_start`) via same-origin app proxy. Not per keystroke. No new origins/deps.

---

## 19. Changed files (primary)

- `prisma/schema.prisma` + migration SQL
- `app/lib/registration-analytics-session.ts` / `.server.ts`
- `app/routes/api.analytics-session.tsx`
- `app/routes/api.register.tsx` (attribution)
- `app/lib/conversion-analytics*.ts` + `app/routes/app.analytics.tsx`
- `app/lib/rate-limit-durable.server.ts` (`analytics_shop`)
- `app/lib/gdpr-compliance.server.ts`
- `app/routes/app.form-config.tsx` (form delete cleanup)
- `extensions-src/.../registration-form.js` + built assets
- `scripts/staging/run-shopify-dev-isolated.cjs` (local collection flag)
- Tests + docs

---

## 20. Added regression tests

`tests/security/phase13f2-analytics-session-funnel.test.mjs` (17) plus updates to 13F / 13A / 13B / 03C migration count tests.

Coverage includes: uniqueness, dedupe, concurrency, out-of-order start, consent flag, attribution, tenant isolation, retention cleanup, GDPR hooks, CSV sanitization, preview exclusion, collection disabled.

---

## 21. Full verification results

| Check | Result |
|---|---|
| Staging migrations | 31/31 |
| Typecheck | PASS |
| Lint | 0 errors / 0 warnings |
| `npm run build` | PASS |
| `npm test` (isolated) | **664/664** |
| Local EXPLAIN | Index-backed funnel query |

---

## 22. Local rollback verification

- Application rollback: leave additive table in place; set `APPROVEFY_ANALYTICS_COLLECTION=0` → ingest no-ops; registration unaffected.
- Do **not** drop analytics tables merely to roll back code.
- Production rollback N/A (never migrated).

---

## 23. Manual browser checklist (`test-kqnmlfaz.myshopify.com`)

1. Open `/app/analytics` — empty tracking / coverage messaging.
2. Authorized storefront form — confirm consent banner behavior.
3. With analytics consent: one view; one start on first field input; no extra starts on repeats.
4. Synthetic registration attributes to session; duplicate submit safe.
5. Deny consent → no analytics requests; registration still works.
6. Date/form filters; lifecycle metrics separate from session funnel.
7. Preview / Test Mode / Health Check → no analytics writes.
8. CSV export includes tracked metrics; no session ids.
9. Network: ≤2 analytics POSTs; no third-party analytics hosts.

---

## 24. Remaining limitations

- Tracked sessions ≠ unique people.
- Consent-denied / API-unavailable visitors are untracked (coverage gap).
- Reload creates new session.
- Client view/start authenticity is soft; submit attribution is authoritative.
- Admin analytics i18n: English pack only (EN fallback).
- Production collection remains off until separate authorization.

---

## 25. Production release prerequisites

1. Explicit production migration approval for `RegistrationAnalyticsSession`.
2. Set `APPROVEFY_ANALYTICS_COLLECTION=1` only after migrate + pepper strategy.
3. Confirm Customer Privacy / cookie banner configuration on merchant stores.
4. No new dedicated Cron required (opportunistic cleanup); document ops expectation.
5. Partner/App Store privacy disclosures if required for analytics processing.
6. Do **not** activate production Cron solely for analytics.

---

## 26. Feature-gap matrix

**#28 Registration conversion analytics → COMPLETE (LOCAL)**  
Unrelated partials (#5, #15, #18, #29, #30) unchanged. Production blockers preserved.
