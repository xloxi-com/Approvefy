# Approvefy — Data Retention Policy (implementation-backed)

**Publisher:** XLOXI PVT LTD  
**Product:** Approvefy  
**Last updated:** 2026-12-08  
**Version:** 2026-12-08.v1  
**Contact:** approvefy@xloxi.com  

**OWNER_CONFIRM (pending legal/owner):** unresolved items below remain open — do not treat as approved.`r`n`r`n**OPEN (owner):** legal-hold process for disputes; backup purge SLAs with providers.

## Principles

1. Retain registration data only as long as needed for the merchant’s approval relationship or legal obligation.  
2. Honour Shopify `customers/redact` and `shop/redact`.  
3. Prefer merchant-configurable TTLs with safe defaults.  
4. Preserve approved/active approval evidence by default.  
5. Never run destructive retention against production without explicit operational approval.

## Implemented TTLs (defaults)

Stored in `AppSettings.privacySettings` (Admin → Privacy):

| Data | Default TTL | Enforcement |
|---|---|---|
| Rejected/denied registrations (+ files) | 365 days after update | `privacy-retention.server.ts` (**dry-run default**) |
| Abandoned pending registrations | 730 days after create | Same |
| PersonalDataAccessLog | 90 days / `expiresAt` | Same |
| GdprDataRequestDelivery packages | 30 days | Same + download expiry |
| Registration upload intents (terminal states) | 30 days past cleanupEligibleAt | Same |
| Approved registrations | Install lifetime | `preserveApprovedRegistrations: true` |
| Form config revisions | ~30 days (existing) | Prior phase jobs |
| Analytics sessions | ~90 days (existing) | Prior phase jobs |

## Production vs staging

| Environment | Status |
|---|---|
| Staging (`approvefy_v2_staging`) | Retention code + Privacy UI tested; execute gated for staging/local |
| Production | Phase 17/18 migrate/deploy **owner-gated**; retention **execute must remain off** until separate approval |

## GDPR / uninstall

- `customers/redact`: deletes matched registrations, RegistrationFile rows, related ApprovalAuditLog, upload intents; removes storage objects.  
- `shop/redact`: shop-wide wipe including sessions, settings, DSAR packages, access logs, agreement acceptances, outbox, etc.

## Legal holds

**OWNER_CONFIRM (pending legal/owner):** unresolved items below remain open — do not treat as approved.`r`n`r`n**OPEN:** how merchant/publisher pauses cleanup for disputes — not invented.
