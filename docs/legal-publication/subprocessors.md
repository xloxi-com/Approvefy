# Subprocessors — Approvefy

**XLOXI PVT LTD** · Product: **Approvefy**  
**Version:** 2026-12-08.v1 · **Effective date:** pending publication  
**Proposed URL:** https://approvefy.xloxi.com/subprocessors  
**Status:** Draft — **not published**

**Contact:** approvefy@xloxi.com

---

## Table of contents

1. [Inventory](#1-inventory)  
2. [Processing activities](#2-processing-activities)  
3. [Changes](#3-changes)  
4. [Open items](#4-open-items)

---

## 1. Inventory

| Subprocessor | Purpose | Typical data | Region / notes |
|---|---|---|---|
| Shopify Inc. | Distribution, OAuth, Admin APIs, billing, mandatory privacy webhooks | Merchant + customer data per granted fields | Shopify platform; compliance webhooks to `https://approvefy.vercel.app/api/webhooks` |
| Vercel Inc. | Application hosting / Functions | Request metadata; PCD processed in memory during requests | Functions region configured `sin1` (Singapore); platform may process outside that region per Vercel documentation |
| Supabase | Postgres database + object storage | Registration PII, files, settings | Project region evidence `ap-southeast-1` |
| Resend (when configured) | Transactional / DSAR merchant notices | Merchant contact email; notices exclude customer PII and download tokens | Optional; merchant SMTP alternative exists |
| Merchant SMTP provider | Merchant-configured approval/rejection email | Customer recipient email + template content | Merchant’s provider; SMTP secrets encrypted in Approvefy |
| Crisp (when enabled) | Admin support chat widget | Merchant support conversations | Staff must not paste customer PCD unless policy allows |

## 2. Processing activities

Registration intake; approval/tags/B2B via Shopify Admin API; marketing consent sync; consent-gated analytics; encrypted DSAR packages; redact/deletion handlers.

## 3. Changes

Material additions will update this page and notify merchants per the Merchant DPA.  
**OPEN:** notice period (days).

## 4. Open items

Vendor DPA-on-file status for each subprocessors; production Resend enablement; Crisp PCD paste rule — owner confirmation required before treating this page as final.
