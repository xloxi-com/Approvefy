# Approvefy — Data Loss Prevention (DLP) Policy

**Publisher:** XLOXI PVT LTD  
**Product:** Approvefy  
**Last updated:** 2026-12-08  
**Version:** 2026-12-08.v1  
**Contact:** approvefy@xloxi.com  

**OWNER_CONFIRM (pending legal/owner):** unresolved items below remain open — do not treat as approved.`r`n`r`n**OPEN (owner):** org DLP tooling beyond app controls (or “app controls only”); roles allowed to hold production DB credentials.

## Objective

Prevent unauthorized disclosure of protected customer data (PCD) and merchant secrets.

## Technical controls (implemented in product)

| Control | Evidence |
|---|---|
| No PII in GDPR webhook responses | `gdpr-compliance.server.ts` / `gdpr-data-request.server.ts` |
| No PII / download tokens in DSAR notification emails | `sendMerchantDsarNotice` |
| Access logs forbid email/phone/name/address metadata keys | `personal-data-access-log.server.ts` |
| Approval audit strips PII | `approval-audit.server.ts` |
| CSV formula injection neutralization | `escapeCsvCellSafe` |
| Authenticated file downloads only | `app/download-file.ts` |
| Private `storage://` refs + signed downloads | Phase 03C / storage helpers (legacy public URLs still downloadable via authenticated server path) |
| Secret encryption for SMTP | `crypto.server.ts` |
| Staging/prod DB separation for engineering | Isolated `approvefy_v2_staging` |

## Organizational controls

- Production database credentials restricted to named roles (**OPEN**)  
- No production PCD probes during engineering unless owner-authorized  
- Shared Shopify app client ID means Partner Dashboard PCD field grants are app-wide  
- Crisp chat: do not paste customer PCD unless policy allows (**OPEN** B5)

## Prohibited

- Emailing raw customer exports to personal inboxes without merchant action  
- Committing `.env` / credentials  
- Bypassing Shopify PCD ACCESS_DENIED with undocumented APIs  
- Public links to registration documents
