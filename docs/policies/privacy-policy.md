# Approvefy — Privacy Policy (implementation-backed draft)

**Status:** Draft — replace remaining counsel fields before publishing at https://approvefy.xloxi.com/privacy  
**Publisher:** XLOXI PVT LTD  
**Product:** Approvefy  
**Last updated:** 2026-12-08  
**Version:** 2026-12-08.v1  
**Privacy contact:** approvefy@xloxi.com  
**Registered address:** Kanagarayankulam South, Kanagarayankulam, Sri Lanka  

**OWNER_CONFIRM (pending legal/owner):** remaining counsel fields below are unresolved — do not publish as final.`r`n`r`n**Remaining counsel fields (not inferred):** governing law / venue; international transfer mechanism wording beyond naming hosting regions.

This draft reflects **controls implemented in the Approvefy application**. It is not a substitute for counsel review. Do not publish until remaining OPEN items are resolved.

## Who we are

Approvefy is a Shopify app operated by **XLOXI PVT LTD** (Sri Lanka) that helps merchants manage B2B/wholesale-style customer registration, approval workflows, storefront behaviour, and related email/notifications. Company website: https://xloxi.com. Production application host: https://approvefy.vercel.app.

## Roles

- **Merchant (store owner):** typically the **controller** of customer registration data collected through their forms.
- **XLOXI PVT LTD (Approvefy publisher):** processes that data as a **processor / service provider** to deliver the app features the merchant configures.
- **Shopify:** platform provider; Approvefy accesses Customer APIs only within granted scopes and Protected Customer Data permissions.

## Personal data we process

### Merchant / admin context

- Shop identifiers (domain / shop id)
- OAuth session tokens needed to call Admin APIs
- Admin identity fields Shopify provides during authentication (as applicable)

### Customer registration data (merchant-configured)

- Name, email, phone, company, address-related fields
- Custom field values and uploaded documents (object storage)
- Registration status, review notes, timestamps
- Shopify Customer / Company identifiers when linked
- Internal workflow metadata (tags, approval state, checkout grants)

### Configuration and operational data

- Form definitions, translations, appearance settings
- Approval / checkout / email template settings
- Optional merchant SMTP credentials (encrypted at rest with AES-256-GCM `enc:v2`)
- Privacy access audit records (actor, action, resource id, outcome — **no raw PII**)
- Encrypted GDPR data-request packages staged for merchant download

## Purposes

- Provide registration, approval, tagging, B2B company, and checkout-grant features
- Authenticate merchants and authorize admin actions
- Send transactional approval/rejection emails the merchant enables
- Fulfil Shopify mandatory privacy webhooks (`customers/data_request`, `customers/redact`, `shop/redact`)
- Secure the service, prevent abuse, and comply with law

We do **not** sell personal information. We do **not** use registration data for third-party advertising.

## Consent and automated decisions

- **Marketing consent** on the form is synced to Shopify marketing consent APIs when enabled. Transactional approval emails are **not** marketing consent.
- When a merchant enables **automatic** or **conditional automatic** approval, customers can **opt out of automated approval** and request manual review (`_approvefyOptOutAutoApproval`). This does not withdraw marketing consent.

## Retention

Default retention (merchant-configurable in Admin → Privacy):

| Record class | Default |
|---|---|
| Rejected / denied registrations | 365 days (then eligible for cleanup) |
| Abandoned pending registrations | 730 days |
| Personal data access logs | 90 days |
| GDPR DSAR encrypted packages | 30 days |
| Approved registrations | Retained while installed (not auto-deleted by retention jobs) |

Shopify `customers/redact` and `shop/redact` delete applicable tenant data within the app’s handlers. Production destructive retention execute remains **owner-gated** (dry-run default).

## Security measures

### Implemented in the Approvefy application

- TLS in transit to the application host
- Tenant isolation on database queries (`shop` scoping) and RLS-enabled privacy tables (Phase 17/18 schema — **staging applied; production migrate owner-gated**)
- Authenticated admin download for registration files and DSAR packages (no public download tokens in email)
- AES-256-GCM for SMTP secrets and GDPR DSAR packages
- HMAC verification for Shopify webhooks
- Privacy-safe access logging for detail views, exports, file downloads, DSAR downloads, and retention jobs

### Infrastructure (provider documentation + project configuration)

- Application hosting: Vercel; configured Functions region **`sin1`** (Singapore) in repository `vercel.json`
- Database / storage: Supabase Postgres + Storage; connection evidence indicates **`ap-southeast-1`**
- Provider docs state AES-256 encryption at rest and TLS in transit for Vercel and Supabase platforms
- **Production project plan, PITR, and live private-bucket attestation:** see evidence pack — some items **NOT VERIFIED** in this preparation session

Registration name/email/phone/address columns are **not** field-level encrypted; protection relies on access control, TLS, and provider encryption at rest.

## Subprocessors

See https://approvefy.xloxi.com/subprocessors (proposed) and `docs/policies/subprocessor-inventory.md`.

## Customer / merchant rights

- Merchants can export registration CSVs from the authenticated admin.
- Shopify customer data requests are fulfilled by staging an encrypted package and notifying the merchant (PII is not placed in webhook responses or email bodies).
- Redaction requests delete matched registration rows, files, related audit rows, and (for `shop/redact`) shop-scoped configuration and sessions.

## Contact

Privacy inquiries: **approvefy@xloxi.com**  
Postal: Kanagarayankulam South, Kanagarayankulam, Sri Lanka  
Website: https://xloxi.com

## Changes

We will update this policy when processing practices change materially. The App Store listing Privacy URL should point to the published page on https://approvefy.xloxi.com/privacy once counsel-approved and live.
