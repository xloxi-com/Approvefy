# Approvefy V2 — Checkout approval popup verification

**Date:** 2026-12-05  
**Store:** `test-kqnmlfaz.myshopify.com` (isolated local preview)  
**Constraints:** no push, deploy, release, or production data changes

## What shipped

Professional storefront **Account approval required** popup via the existing Theme App Extension (`guest-checkout-guard.js` + CSS + Settings):

| Element | Behavior |
| --- | --- |
| Title | Merchant-configurable (default: Account approval required) |
| Primary | **Register now** → configured registration page |
| Secondary | **Sign in** → official `/customer_authentication/login?return_to=` (or Classic `/account/login`) |
| Pending | Pending message; Sign in hidden (already authenticated) |
| Approved | No popup; checkout proceeds |
| Theme Editor | Guard exits early when `Shopify.designMode` is true |

## Shopify compliance

- **Native Cart & Checkout Validation** remains the authoritative server-side gate ([Cart and checkout validation](https://shopify.dev/docs/api/functions/latest/cart-and-checkout-validation)).
- Does **not** modify Shopify’s native transaction failure modal.
- Does **not** enter closed Shadow DOM, payment iframes, or wallet internals ([Accelerated checkout](https://shopify.dev/docs/storefronts/themes/pricing-payments/accelerated-checkout)).
- Accelerated / Buy it now: transparent host-level cover only where Theme App Extensions can intercept; otherwise native validation still blocks unauthorized checkout.
- Theme App Extension only — no merchant theme file edits ([TAE configuration](https://shopify.dev/docs/apps/build/online-store/theme-app-extensions/configuration)).
- Registration destination validated (exists + published) when guest/unauthorized intercept is enabled.

## Files changed

- `extensions-src/registration-form/guest-checkout-guard.js`
- `extensions/registration-form/assets/guest-checkout-guard.css` (+ rebuilt JS assets)
- `app/lib/checkout-approval-popup.ts` (new)
- `app/lib/checkout-guard-metafield.server.ts`
- `app/lib/settings-ui-i18n.ts`
- `app/lib/translations.server.ts`
- `app/routes/app.settings.tsx`
- `app/routes/api.config.tsx`
- `tests/security/phase06-storefront-auth-and-grants.test.mjs`
- `tests/security/checkout-guard-snippet.test.mjs`
- `docs/approvefy-v2-checkout-approval-popup-verification.md`

## Automated results

- `npm run build:storefront` — PASS  
- `npm test` — **200/200 PASS**

## Manual verification checklist

1. Settings → Store Setting → enable guest redirect (and block unapproved) → configure popup title/messages/labels → Save.  
2. Confirm registration URL is a **published** page.  
3. Signed-out storefront → Checkout / Buy it now → popup with Register now + Sign in.  
4. Register → registration page; Sign in → Shopify OTP / Shop (official auth).  
5. Pending tagged customer → pending message, no Sign in CTA.  
6. Approved tagged customer → no popup.  
7. Theme Editor → no popup / no redirects.  
8. Mobile viewport → stacked actions, 44px targets.  
9. French locale → translated defaults when no custom copy.  
10. Native Checkout Protection still blocks unauthorized checkout if the popup is skipped (accelerated wallet).
