# Approvefy V2 — Production Release Plan (Phase 18 — prepare only)

> **Do not execute** this plan from the engineering session. No production DB, deploy, or review submit until the owner explicitly authorizes each step.

## 1. Scope of code to release

Includes Phase 17 PCD controls + Phase 18 merchant DPA acceptance:

- GDPR DSAR encrypted delivery + Privacy admin
- PersonalDataAccessLog wiring
- Privacy retention settings / dry-run cleanup (execute gated)
- Auto-approval opt-out
- Policy drafts under `docs/policies/`
- `MerchantAgreementAcceptance` + Privacy Accept UI + Home banner
- Migrations through `20261208060000_phase18_merchant_agreement_acceptance` (**35** total)

## 2. Database migration plan

1. Take verified production backup; record SHA-256 checksum.  
2. Run `npm run db:migrate` with production confirmation flags required by `scripts/safe-db-migrate.cjs` (`--confirm-production-migration --backup-file=<verified .dump.afyenc> --backup-checksum=<64-hex SHA-256 of that file>`).  
3. Migrations are **additive** (new tables/columns, RLS enable, no destructive DDL in Phase 17/18 SQL).  
4. Verify `_prisma_migrations` count = 35 and new tables exist.  
5. Do **not** run retention execute against production in the same window.

**Rollback (schema):** Prefer forward-fix. Tables are additive; app code can ignore unused tables. Do not drop tables in emergency without counsel — may destroy acceptance evidence.

## 3. Backup and restoration verification

- Confirm provider automated backups encrypted (owner S1/S2).  
- Confirm AFYENC1 off-repo backup procedure still documented.  
- Optional: restore latest backup to isolated clone and smoke `SELECT count(*) FROM "Registration"` without exporting PII.

## 4. Backward compatibility

| Change | Compat |
|---|---|
| `AppSettings.privacySettings` null | Defaults in code |
| New privacy tables absent | DSAR/access-log soft-fail; webhook still ACKs |
| DPA not accepted | Soft Home banner only — **does not** block registration/approval |
| Storefront opt-out field absent | Server ignores; auto-approval unchanged |
| Registration PII columns | Unchanged (no field-level encryption migration) |

## 5. Existing merchant impact

- No silent DPA acceptance. Merchants see a Privacy banner until they accept `2026-12-08.v1`.  
- Auto-approval shops get optional opt-out checkbox; default unchecked preserves current auto behavior.  
- CSV / detail / file downloads begin writing access logs (no PII in log rows).  
- Email/Phone Admin API still blocked until Partner Dashboard grant (app-wide).

## 6. Deployment sequence

1. Merge/release **only when owner asks** (not this phase).  
2. Deploy Vercel (or current host) build that passed `npm run build`.  
3. Production migrate (section 2).  
4. Confirm `shopify.app.toml` compliance webhook URI → production `/api/webhooks`.  
5. Confirm `APPROVEFY_ENCRYPTION_KEY` present (≥16 chars) for DSAR + SMTP.  
6. Confirm outbound email path for DSAR notices (Resend or document notify-error fallback).  
7. Smoke: open Admin → Privacy; accept DPA on a test shop; trigger CLI `customers/data_request` on non-prod first.

## 7. Rollback strategy

1. Redeploy previous app build (code rollback).  
2. Leave additive tables in place.  
3. If DSAR encrypt fails due to missing key, webhooks still ACK with matched counts — fix key, do not disable compliance endpoints.  
4. Feature flags: none required; DPA banner is non-blocking.

## 8. Post-deployment security verification

- [ ] HMAC rejection on bad compliance webhook signature  
- [ ] DSAR package download requires admin session; no public URL  
- [ ] Access log row on customer detail view (metadata sanitized)  
- [ ] `shop/redact` deletes new privacy + agreement tables (staging synthetic first)  
- [ ] Retention dry-run only  
- [ ] No PII in application logs for DSAR path  

## 9. Shopify review submission checklist (after P1–P5 owner items)

- [ ] Email + Phone Level 2 SELECT **PASS** on probe  
- [ ] Privacy URL published  
- [ ] Questionnaire answers match `docs/approvefy-v2-pcd-questionnaire-final-verification.md`  
- [ ] Production running Phase 17/18  
- [ ] Evidence pack: policies, backup attestation, IR contacts  

## Verdict

**Plan readiness:** READY to execute under owner authorization  
**Execution this phase:** **NOT EXECUTED** (forbidden)
