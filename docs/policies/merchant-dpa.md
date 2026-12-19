# Approvefy — Merchant Data Processing Agreement (draft)

**Status:** Draft for counsel review — do not treat as activated until owner publishes and confirms in-app acceptance of this text  

**OWNER_CONFIRM (pending legal/owner):** draft incomplete — counsel/owner decisions still required before publish.
**Agreement version:** **`2026-12-08.v1`** (must match `CURRENT_DPA_VERSION` in app code)  
**Publisher / Processor:** XLOXI PVT LTD  
**Product:** Approvefy  
**Last updated:** 2026-12-08  
**Proposed public URL:** https://approvefy.xloxi.com/dpa  
**Contact:** approvefy@xloxi.com  

In-app acceptance: Admin → Privacy → explicit Accept for this shop only. **Never silent / never auto-accept.**

## Parties

- **Controller:** the Shopify merchant installing Approvefy  
- **Processor:** **XLOXI PVT LTD**, Kanagarayankulam South, Kanagarayankulam, Sri Lanka

## Subject matter

Processor provides the Approvefy Shopify application. Processing is limited to registration, approval, tagging, B2B helpers, transactional email, analytics (when consented), privacy webhook fulfilment, and related security/operations.

## Duration

For the period the app is installed plus the time needed to complete `shop/redact` deletion (Shopify target window: within 30 days of uninstall webhook), unless law requires longer retention of specific records.

## Nature and purpose

Hosting, storage, transmission, display in merchant admin, export on merchant request, encryption of DSAR packages, deletion on redaction, logging of privacy-safe access events.

## Types of personal data

As configured by Controller’s forms: identity and contact data, company data, uploaded documents, custom fields, approval metadata. Special categories are not intentionally collected; Controllers must not configure forms to solicit them unless they have a lawful basis and instruct Processor in writing.

## Data subjects

Controller’s customers / applicants and Controller’s staff using Shopify Admin.

## Processor obligations

1. Process only on documented instructions (app configuration + Shopify platform events).  
2. Ensure confidentiality of persons authorized to access personal data (see Staff Access Control Policy — **org MFA/roles owner-attested**).  
3. Implement technical and organizational measures described in the Privacy Policy.  
4. Engage subprocessors listed at the Subprocessor inventory (proposed https://approvefy.xloxi.com/subprocessors) with notice of material changes.  
5. Assist with data subject requests via Shopify compliance webhooks and Admin Privacy tools.  
6. Delete or return data on termination per `shop/redact` handlers.  
7. Make available information necessary to demonstrate compliance (logs, policies, evidence packs) subject to confidentiality.

## Controller obligations

Lawful collection; minimization of form fields; responding to customer requests; securing Shopify admin accounts; configuring retention settings appropriately.

## Hosting locations (configuration evidence)

| System | Evidence | Status |
|---|---|---|
| Application (Vercel Functions) | Repository `vercel.json` → `regions: ["sin1"]` | Configured |
| Database / Storage (Supabase) | Pooler host region **`ap-southeast-1`** | Project region indicated |
| Transfer mechanism (SCCs / DPF / etc.) | — | **OPEN — counsel** |

## Security incidents

Processor will notify Controller without undue delay after becoming aware of a personal data breach affecting Controller data, per the Security Incident Response Policy. Incident Lead / regulator timelines remain **owner/counsel OPEN**.

## Versioning

Material changes to this agreement require a new version string and renewed explicit merchant acceptance. Placeholder-only drafts were never a finished agreement; filling publisher identity for first publication may remain **`2026-12-08.v1`** if counsel approves this text as v1 (owner decision).
