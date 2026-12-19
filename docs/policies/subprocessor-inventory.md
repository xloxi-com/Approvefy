# Approvefy — Subprocessor & Data Processing Inventory

**Publisher:** XLOXI PVT LTD  
**Product:** Approvefy  
**Last updated:** 2026-12-08  
**Version:** 2026-12-08.v1  
**Proposed public URL:** https://approvefy.xloxi.com/subprocessors  
**Contact:** approvefy@xloxi.com  

| Subprocessor | Purpose | Data categories | Region / notes | Verification |
|---|---|---|---|---|
| Shopify Inc. | App distribution, OAuth, Admin APIs, billing, mandatory privacy webhooks | Merchant + customer PCD per granted fields | Shopify platform | Configured in `shopify.app.toml` compliance webhooks → `https://approvefy.vercel.app/api/webhooks` |
| Vercel Inc. | App hosting / edge / Functions | Request logs, env config; app processes PCD in memory during requests | Functions region configured **`sin1`** (Singapore). Platform may process/replicate outside that region per Vercel docs | Repo `vercel.json`; live contracting entity **NOT VERIFIED** |
| Supabase (project host) | Primary Postgres database + object storage | Registration PII, files, settings | Evidence indicates **`ap-southeast-1`** | Hostnames from authorized local config; plan/PITR/private bucket live state **NOT VERIFIED** |
| Resend (when configured) | Transactional / DSAR merchant notice email | Merchant contact email; **DSAR notices contain no customer PII** | Per Resend account | Code path present; local env keys set; **production Vercel env NOT VERIFIED** |
| Merchant SMTP provider | Approval/rejection email when merchant configures SMTP | Recipient customer email + template content | Merchant’s provider | Credentials encrypted (`enc:v2`) in Approvefy |
| Crisp (if enabled) | Support chat widget in embedded Admin | Merchant support conversations | Crisp platform | Widget enabled by default website id; staff PCD paste policy **OPEN** |

## Processing activities (summary)

| Activity | System | Notes |
|---|---|---|
| Registration intake | App + DB + Storage | Merchant instructions |
| Approval / tags / B2B | App + Shopify Admin API | Merchant instructions; Email/Phone fields require Shopify Level 2 grant |
| Marketing consent sync | Shopify consent APIs | Customer opt-in on form |
| Analytics funnel | App DB sessions | Consent-gated |
| GDPR `data_request` | Encrypted package + Privacy admin | Staging-verified code; prod deploy gated |
| GDPR redact | DB + Storage deletes | Staging-verified code; prod live fire **NOT VERIFIED** |

## Change management

Material subprocessor additions require updating this inventory and notifying merchants per the Merchant DPA.  
**OWNER_CONFIRM (pending legal/owner):** unresolved items below remain open — do not treat as approved.`r`n`r`n**OPEN:** notice period (days) — counsel/owner.
