# Approvefy V2 — Conversion Analytics Event Migration Proposal (Phase 13F → 13F.2)

> **Status:** **APPROVED & IMPLEMENTED (LOCAL staging/shadow only)**  
> **Implementation report:** `docs/approvefy-v2-conversion-funnel-implementation-report.md`  
> **Branch:** `feature/approvefy-v2`  
> **Production migrate:** still **prohibited** without separate authorization

---

## Outcome

The Phase 13F draft proposed a raw `RegistrationAnalyticsEvent` table. After architecture review, Phase **13F.2** shipped a **compact session-level** model instead:

`RegistrationAnalyticsSession` — one row per `(shop, formId, sessionKeyHash)` with `viewedAt`, `startedAt`, `submittedAt`, `expiresAt`.

This provides view/start dedupe, authoritative submit attribution, indexed funnel reporting, 90-day retention, and GDPR wipe **without** a separate aggregate table.

---

## Approval checklist

- [x] Owner approved additive migration for isolated staging (+ shadow validation)
- [x] Consent semantics: Customer Privacy `analyticsProcessingAllowed()` fail-closed
- [x] Rate-limit: durable `analytics_shop` (separate from registration)
- [x] Retention / GDPR: 90 days + shop/form delete paths
- [ ] Production migrate / Cron — **still out of scope**

---

## Exact schema

See implementation report §4 and:

- `prisma/schema.prisma` → `RegistrationAnalyticsSession`
- `prisma/migrations/20261206204500_phase13f2_registration_analytics_session/migration.sql`
