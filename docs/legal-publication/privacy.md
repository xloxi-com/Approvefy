# Privacy Policy — Approvefy

**XLOXI PVT LTD** · Product: **Approvefy**  
**Version:** 2026-12-08.v1 · **Effective date:** pending publication  
**Proposed URL:** https://approvefy.xloxi.com/privacy  
**Status:** Draft for counsel/owner approval — **not published**

**Contact:** approvefy@xloxi.com  
**Address:** Kanagarayankulam South, Kanagarayankulam, Sri Lanka  
**Company site:** https://xloxi.com · **App:** https://approvefy.vercel.app

---

## Table of contents

1. [Who we are](#1-who-we-are)  
2. [Roles](#2-roles)  
3. [Personal data we process](#3-personal-data-we-process)  
4. [Purposes](#4-purposes)  
5. [Consent and automated decisions](#5-consent-and-automated-decisions)  
6. [Retention](#6-retention)  
7. [Security](#7-security)  
8. [Subprocessors](#8-subprocessors)  
9. [Rights and requests](#9-rights-and-requests)  
10. [Contact](#10-contact)  
11. [Changes](#11-changes)  
12. [Counsel fields still open](#12-counsel-fields-still-open)

---

## 1. Who we are

**XLOXI PVT LTD** operates **Approvefy**, a Shopify application that helps merchants manage B2B/wholesale-style customer registration, approval workflows, storefront behaviour, and related notifications.

## 2. Roles

- **Merchant:** typically the controller of registration data collected through their forms.  
- **XLOXI PVT LTD:** processor / service provider delivering Approvefy features.  
- **Shopify:** platform provider; API access is limited to granted scopes and Protected Customer Data permissions.

## 3. Personal data we process

**Merchant/admin:** shop identifiers, OAuth session tokens, admin identity fields provided by Shopify as applicable.

**Customer registration (merchant-configured):** name, email, phone, company, address-related fields, custom fields, uploaded documents, status/notes/timestamps, linked Shopify Customer/Company IDs, workflow metadata (tags, approval state, checkout grants).

**Operational:** form and email settings; optional merchant SMTP credentials (AES-256-GCM encrypted); privacy-safe access logs (no raw PII); encrypted GDPR data-request packages for merchant download.

## 4. Purposes

Registration and approval; merchant authentication; transactional emails the merchant enables; Shopify mandatory privacy webhooks (`customers/data_request`, `customers/redact`, `shop/redact`); security and abuse prevention; legal compliance.

We do **not** sell personal information or use registration data for third-party advertising.

## 5. Consent and automated decisions

Marketing consent on the form syncs to Shopify when enabled; transactional approval emails are not marketing consent.

When automatic or conditional automatic approval is enabled, customers may **opt out of automated approval** and request manual review. That opt-out does not withdraw marketing consent.

## 6. Retention

Defaults (merchant-configurable in Admin → Privacy):

| Class | Default |
|---|---|
| Rejected/denied registrations | 365 days |
| Abandoned pending registrations | 730 days |
| Access logs | 90 days |
| GDPR DSAR packages | 30 days |
| Approved registrations | Retained while installed (not auto-deleted by retention jobs) |

Shopify redaction webhooks delete applicable tenant data. Production destructive retention remains operator-gated (dry-run by default).

## 7. Security

**Application controls:** HTTPS; shop-scoped queries; authenticated file/DSAR downloads; AES-GCM for SMTP secrets and DSAR packages; HMAC webhook verification; privacy-safe access logging.

**Infrastructure (configured / provider-documented):** Vercel hosting with Functions region `sin1`; Supabase Postgres/Storage with project region evidence `ap-southeast-1`; providers document AES-256 at rest and TLS in transit. Live project plan features and private-bucket attestation may require separate owner evidence.

Registration PII columns are not field-level encrypted.

## 8. Subprocessors

See https://approvefy.xloxi.com/subprocessors (proposed).

## 9. Rights and requests

Merchants export CSVs from authenticated Admin. Shopify data requests stage an encrypted package for merchant download (no PII in webhook bodies or notice emails). Redaction deletes matched app data for the shop.

## 10. Contact

**approvefy@xloxi.com**  
Kanagarayankulam South, Kanagarayankulam, Sri Lanka  
https://xloxi.com

## 11. Changes

Material changes will be reflected in an updated version on this URL. The Shopify App Store Privacy URL should point here once published.

## 12. Counsel fields still open

Governing law/venue and detailed international transfer mechanism wording are **not** asserted in this draft beyond naming configured hosting regions. Complete before publication.
