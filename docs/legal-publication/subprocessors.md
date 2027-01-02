# Subprocessors — Approvefy

**XLOXI PVT LTD** · Product: **Approvefy**  
**Version:** 2026-12-08.v1 · **Effective date:** pending publication  
**Proposed URL:** https://approvefy.xloxi.com/subprocessors  
**Status:** Draft — pending owner and qualified legal review — **not published**

**Contact:** approvefy@xloxi.com  
**Registered address:** Kanagarayankulam South, Kanagarayankulam, Sri Lanka

This draft is the canonical subprocessor inventory for in-app viewing and later publication. It does **not** treat unverified providers as authorized active subprocessors.

---

## Table of contents

1. [How to read this inventory](#1-how-to-read-this-inventory)  
2. [Provider inventory](#2-provider-inventory)  
3. [Processing activities](#3-processing-activities)  
4. [Changes](#4-changes)  
5. [Open items](#5-open-items)

---

## 1. How to read this inventory

- **Confirmed in product:** the application currently uses or supports this provider.  
- **Pending verification:** contractual entity, processing locations beyond evidenced configuration, vendor agreement on file, or production enablement is not confirmed.  
- **Not classified as an Approvefy subprocessor:** listed so merchants can see the actual role.  
- **Not an authorized active production subprocessor:** mentioned for accuracy, but not presented as a completed production arrangement.

Safeguards below are limited to confirmed application controls or provider-documented items. Vendor certifications and signed DPA-on-file status remain unconfirmed unless stated otherwise.

## 2. Provider inventory

| Provider | Role | Purpose | Relevant data categories | Processing locations | Safeguards / status |
|---|---|---|---|---|---|
| Vercel Inc. | Current production application hosting | Application hosting | Request metadata; customer data processed while serving requests | Singapore. The platform may process outside that location per Vercel documentation | Encrypted connections in transit. Provider documents encryption at rest. Contracting entity **not verified** |
| Supabase | Database and file storage | Database and stored files | Registration personal information, uploaded files, settings | Singapore | Access-controlled storage and authenticated downloads in Approvefy. Plan, backup features, storage access controls, and contracting entity **not verified** |
| Cloudflare | Preview infrastructure; proposed production host | Isolated Preview hosting and related platform services | Preview request metadata and Preview application data | Preview configuration | **Production migration is not completed.** Do not treat Cloudflare as the current production host |
| Resend | Email services, only if enabled | Transactional and privacy-request merchant notices | Merchant contact email; notices exclude customer personal information and download credentials | Per Resend account | An application email path exists. **Production enablement is not verified.** Not listed here as a confirmed authorized active production subprocessor |
| Crisp | Support communication | Admin support chat | Merchant support conversations | Crisp platform | Support chat may be enabled for merchant administrators. Staff handling of customer data **OPEN**. Vendor agreement on file **not verified** |
| Shopify | Platform integration | App distribution, authentication, Admin APIs, billing, mandatory privacy requests | Merchant and customer data according to granted fields | Shopify platform | Shopify is the merchant’s commerce platform. It is **not automatically classified as an Approvefy subprocessor**. |
| Merchant-configured SMTP | Merchant-selected email provider | Approval / rejection email when the merchant configures SMTP | Customer recipient email and template content | Merchant’s provider | Identified separately from Approvefy subprocessors. Merchant email credentials are stored in encrypted form |

## 3. Processing activities

Registration intake; approval, tags, and business-account updates through Shopify; marketing consent sync; consent-gated analytics; encrypted privacy-request packages; deletion handling.

## 4. Changes

Material additions will update this inventory and notify merchants per the Merchant DPA after publication.

**OPEN:** notice period (days), objection process, and confirmation of contractual safeguards for each provider.

## 5. Open items

Vendor DPA-on-file status; production email-provider enablement; staff handling of customer data in support chat; Cloudflare production cutover; contracting entities and transfer arrangements. Owner confirmation is required before treating this page as final. Keep this document marked Draft or pending review until that review is complete.
