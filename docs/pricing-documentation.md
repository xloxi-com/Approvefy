# Approvefy — Pricing documentation

**Last updated:** July 5, 2026  
**Support:** approvefy@xloxi.com  
**Website:** https://approvefy.xloxi.com/

This document describes Approvefy **plans**, **pricing**, and **included features**.  
Charges are billed through **Shopify** when you approve a subscription in admin.

For the full application feature list, see **`APPROVEFY-FEATURES-AND-PRICING.txt`** in the project root.

---

## Plans at a glance

| Plan | Monthly price (USD) | Trial | Best for |
|------|---------------------|-------|----------|
| **Basic** | $4.99 | 7 days | One form, 30 requests/month, auto approval |
| **Standard** | $14.99 | 7 days | Full builder, manual approval & email |
| **Premium** | $24.99 | 7 days | File uploads, webhooks, priority support |

Pricing is shown in-app at **`/app/pricing`**. If the App Store listing differs, the **Shopify checkout price** applies.

---

## Basic — $4.99 / month

- **1** wholesale registration form
- **Starter field types:** name, email, password, phone, company, tax ID, address fields, text, textarea, heading
- **30 customers & registration requests per month** (all form types)
- Theme app embed & storefront registration
- **Shopify B2B company form** (counts toward the 30/month cap)
- **Auto approval only**
- English-only storefront form
- Home setup guide & analytics
- Customers: search, filters, bulk actions, **CSV export**
- Guest checkout guard
- Customer support

**Not included:** unlimited customers/requests, multiple forms, multi-step forms, advanced fields, manual approval, multiple languages, SMTP/email templates, file uploads, custom CSS.

---

## Standard — $14.99 / month (Most popular)

Everything in **Basic**, plus:

- **Unlimited** customers & registration requests
- **Unlimited** registration forms
- **All field types** except file upload (number, date, dropdown, checkbox, newsletter, radio…)
- Wholesale, **multi-step**, and **Shopify B2B company** form types
- **Registration form templates**
- Form **appearance & custom CSS**
- **Manual + automatic** approval
- Custom **approved customer tag** (Shopify sync)
- English-only storefront form (multi-language is Premium)
- **SMTP** + editable approval/rejection email designs
- **Resend approval email** from customer detail
- Customer support

---

## Premium — $24.99 / month

Everything in **Standard**, plus:

- **Multiple storefront languages** & per-language form translations
- **File upload** field (unlimited storage)
- View & download customer uploads in admin
- **Webhooks** & Shopify **privacy/GDPR** compliance endpoints
- High-volume store support
- **Priority support** & onboarding
- Early access to new features (when offered)
- Customer support

---

## Feature comparison

| Feature | Basic | Standard | Premium |
|---------|:-----:|:--------:|:-------:|
| 7-day free trial | ✓ | ✓ | ✓ |
| Customers & requests / month | 30 | Unlimited | Unlimited |
| Theme embed & storefront registration | ✓ | ✓ | ✓ |
| Registration forms | 1 | Unlimited | Unlimited |
| Wholesale registration form | ✓ | ✓ | ✓ |
| Multi-step registration form | — | ✓ | ✓ |
| Shopify B2B company form type | ✓ | ✓ | ✓ |
| Starter field types (names, address, text) | ✓ | ✓ | ✓ |
| All field types (number, date, dropdown…) | — | ✓ | ✓ |
| File upload field | — | — | ✓ |
| Form appearance & custom CSS | — | ✓ | ✓ |
| Registration form templates | — | ✓ | ✓ |
| Auto approval | ✓ | ✓ | ✓ |
| Manual approval | — | ✓ | ✓ |
| Approved customer tag (Shopify) | — | ✓ | ✓ |
| Multiple storefront languages | — | — | ✓ |
| SMTP & custom email designs | — | ✓ | ✓ |
| Resend approval email | — | ✓ | ✓ |
| Home setup guide & analytics | ✓ | ✓ | ✓ |
| Customers: search, filters, bulk actions | ✓ | ✓ | ✓ |
| CSV export | ✓ | ✓ | ✓ |
| Guest checkout guard | ✓ | ✓ | ✓ |
| Webhooks & privacy (data) requests | — | — | ✓ |
| Priority support & onboarding | — | — | ✓ |
| Early access to new features | — | — | ✓ |
| Customer support (all plans) | ✓ | ✓ | ✓ |

---

## Billing

- **Trial:** 7-day free trial (confirm at Shopify subscribe screen).
- **Billing:** Recurring charge on your Shopify account.
- **Plan changes:** Use in-app Pricing; features follow the active Shopify subscription.
- **Taxes:** Per Shopify billing rules and your store location.

**Contact:** approvefy@xloxi.com (include your `.myshopify.com` domain).

---

## Plan enforcement (in-app)

- **Basic:** 30 registration submissions per UTC month (`POST /api/register` returns 403 when exceeded).
- **Languages:** Only **Premium** can enable multiple storefront languages; Basic and Standard are English-only.
- **File uploads:** Premium only.
- **Manual approval, SMTP, email templates, resend approval:** Standard and Premium (Basic is auto-approval only).
- **Form appearance, templates, advanced fields, multiple forms:** Standard and Premium.
- **CSV export & guest checkout guard:** All plans.

---

*Keep this file and `APPROVEFY-FEATURES-AND-PRICING.txt` in sync when prices or plan limits change.*
