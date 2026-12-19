# Approvefy — Staff Access Control Policy (draft)

**Publisher:** XLOXI PVT LTD  
**Product:** Approvefy  
**Last updated:** 2026-12-08  
**Version:** 2026-12-08.v1  
**Contact:** approvefy@xloxi.com  

**OWNER_CONFIRM (pending legal/owner):** unresolved items below remain open — do not treat as approved.`r`n`r`n**OPEN (owner):** named production roles; MFA/SSO standard details; access-review cadence; offboarding owner; provider audit-log retention attestation.

## Scope

Publisher staff and contractors with access to production systems that may contain merchant or customer personal data for Approvefy.

## Principles

1. Least privilege  
2. Unique accounts — no shared passwords  
3. MFA on Shopify Partner, GitHub, Vercel, Supabase, email, and password managers (**owner must attest**)  
4. Access reviewed on a defined cadence (**OPEN**)  
5. Immediate revocation on role change / termination

## Application access model

- Merchants access customer data only via authenticated Shopify Admin session for their shop.  
- Approvefy has **no separate end-user staff login** into merchant tenants.  
- Publisher production access is via infrastructure consoles (Shopify Partner, GitHub, Vercel, Supabase, and related) — **exact role inventory OPEN**.

## Password / authenticator requirements

**OWNER_CONFIRM (pending legal/owner):** unresolved items below remain open — do not treat as approved.`r`n`r`n**OPEN:** org password length and MFA app/hardware-key policy — required for honest “Yes” on Shopify PCD questionnaire item 14.

## Monitoring

- **Implemented (product):** Privacy-safe `PersonalDataAccessLog` for merchant admin view/export/download/DSAR/retention (staging-verified; production after Phase 17/18 deploy).  
- **Planned / owner:** enable and retain provider audit logs for publisher console access.
