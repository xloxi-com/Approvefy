# Approvefy V2 — Registration page 404 + homepage redirect fix

**Date:** 2026-12-05  
**Store:** `test-kqnmlfaz.myshopify.com` (isolated preview)  
**Constraints:** no push/deploy/release; only the Approvefy `customer-registration` page was republished on staging

## Exact root causes (two separate bugs)

### 1) Storefront 404

Shopify Online Store page `handle: customer-registration` existed with `templateSuffix: customer-registration` on Horizon, but **`isPublished: false`**.

Unpublishing was coupled to Settings → **account-icon / sign-in link redirect**:

- `app.settings.tsx` called `syncRegistrationPageStorefrontVisibility(admin, shop, false)` when `redirectSignInLinksToFormPage === false`
- `ensureRegistrationStorefrontPage` also unpublished when that toggle was off

Unpublished Online Store pages render Shopify’s **Page not found** at `/pages/customer-registration`.

### 2) ~2 second redirect to homepage

Independent of publish state: `extensions/registration-form/snippets/registration-form-embed.liquid` waited on `__approvefyConfigPromise`, then if `redirectSignInLinksToFormPage !== true` ran `window.location.replace(Shopify.routes.root)` (e.g. `/en`).

That matches “404 (or form) briefly, then homepage after ~2 seconds.”

### Locale note

On this store, `/en/pages/customer-registration` and bare `/pages/customer-registration` work; `/fr/pages/customer-registration` 404s (market web presence). Official Shopify `return_to` examples use bare relative paths — Approvefy now strips accidental locale prefixes from `return_to` while still locale-prefixing the login route itself.

## Fix

| Concern | Change |
| --- | --- |
| Page availability | Independent of account-icon / guest-checkout redirects; never auto-unpublish from those toggles |
| Heal unpublished | `ensureRegistrationStorefrontPage` republishes the Approvefy registration page only |
| Merchant warning | `inspectRegistrationPageDestination` + Settings banner when post-login path targets a missing/unpublished registration page |
| Liquid bounce | Removed `leaveIfDisabled` home replace from `registration-form-embed.liquid` |
| Staging | Republished `gid://shopify/Page/125838557231` (`isPublished: true`) |

Unrelated merchant pages/templates are not modified.

## Files changed

- `app/lib/registration-page.server.ts`
- `app/routes/app.settings.tsx`
- `app/components/CheckoutProtectionSection.tsx`
- `extensions/registration-form/snippets/registration-form-embed.liquid`
- `tests/onboarding/registration-page-setup.test.mjs`
- `tests/security/phase06-storefront-auth-and-grants.test.mjs`
- `docs/approvefy-v2-registration-page-404-fix.md`

## Automated results

- Targeted registration + phase06 suites: pass  
- Full `npm test`: **199/199 pass** (before liquid embed test addition; re-run after)

## Browser verification (done / remaining)

**Done on staging (password-unlocked browser):**

1. Admin API: page published + `templateSuffix: customer-registration`; Horizon has `templates/page.customer-registration.json` with Registration Form block.
2. Before liquid fix: `/en/pages/customer-registration` rendered the form, then bounced to `/en/` after config load.
3. After liquid fix: hard-refresh required so theme extension Liquid updates via `shopify app dev`.

**Owner remaining:**

1. Hard-refresh `/en/pages/customer-registration` and `/fr/pages/customer-registration` — must stay on the page (≥5s), no 404, form visible.
2. With account-icon redirect **and** guest-checkout redirect **off**, OTP login → registration page stays (no home bounce).
3. Settings → After login path shows no unpublished warning after heal.
4. Theme Editor: no automatic redirects.
5. Legacy / New Customer Accounts OTP + Sign in with Shop smoke; Native Checkout Validation unchanged.
