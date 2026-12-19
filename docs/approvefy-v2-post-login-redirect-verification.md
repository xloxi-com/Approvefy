# Approvefy V2 — Post-login redirect verification report

**Date:** 2026-12-05  
**Store:** `test-kqnmlfaz.myshopify.com` (isolated local preview)  
**Scope:** Horizon OTP / Sign in with Shop → merchant `postLoginRedirectPath`  
**Constraints honored:** no push, deploy, release, or production data changes

## Exact root cause (browser failure after 194 green tests)

Staging CAS for `test-kqnmlfaz.myshopify.com` had:

| Setting | Value |
| --- | --- |
| `postLoginRedirectPath` | `/pages/customer-registration` |
| `redirectSignInLinksToFormPage` | **`false`** |
| `redirectGuestsFromCheckout` | `false` |

OTP / official `return_to` **did** send the customer to `/pages/customer-registration` (often as `/en/pages/customer-registration`). Immediately after load, both:

- `registration-form.js` (cached-config + config-promise gates)
- `guest-checkout-guard.js` → `maybeLeaveDisabledRegistrationPage()`

saw `redirectSignInLinksToFormPage === false` on the dedicated registration page and ran `window.location.replace(Shopify.routes.root)`, which is **`/en`** on this market.

That matches the observed chain: OTP succeeds → configured destination → actual `/en`.

Secondary gaps fixed in the same pass:

1. `resolvePostLoginReturnToPath()` previously fell back to `signInRedirectDestination()` (guest / account-icon settings). Post-login is now **only** Settings `postLoginRedirectPath`.
2. `return_to` is locale-prefixed (`/en/…`, `/fr/…`) so market routes stay consistent.
3. If Shopify returns the signed-in customer to locale home instead of `return_to`, a one-shot `sessionStorage` pending completion navigates to the merchant destination (same-origin relative path only; skips Orders/Profile; Theme Editor off).

## Official approach used

- [Customer sign-in links and redirects](https://shopify.dev/docs/storefronts/themes/sign-in) — `/customer_authentication/login?return_to=` (relative only)
- [`shopify-account` `sign-in-url`](https://shopify.dev/docs/api/storefront-web-components/components/shopify-account) — light DOM only

**Not used:** shadow DOM, click hijacking, Orders/Profile menu rewrites, unsupported auth endpoints.

## Files changed

| File | Change |
| --- | --- |
| `extensions-src/registration-form/registration-form.js` | Removed homepage bounce when account-icon redirect is off; locale-aware `return_to`; pending post-login marker on OTP handoff |
| `extensions-src/registration-form/guest-checkout-guard.js` | No-op `maybeLeaveDisabledRegistrationPage`; independent + locale-aware `resolvePostLoginReturnToPath`; pending completion from `/en` home; official `sign-in-url` unchanged |
| `extensions/registration-form/assets/*.js` | Rebuilt via `npm run build:storefront` |
| `tests/security/phase06-storefront-auth-and-grants.test.mjs` | Regression for exact `/en` bounce + locale `return_to` |
| `docs/approvefy-v2-post-login-redirect-verification.md` | This report |

## Automated results

- `npm run build:storefront` — PASS  
- `tests/security/phase06-storefront-auth-and-grants.test.mjs` — **24/24 PASS**  
- Full `npm test` — see terminal summary after this fix

## Browser verification (owner)

Prerequisite: isolated preview running for `test-kqnmlfaz.myshopify.com`; app embed on; storefront password if prompted.

1. Settings → confirm **After login, send customers to** = `/pages/customer-registration` (keep guest-checkout redirect and account-icon redirect **off** to match the failing config).
2. Hard-refresh storefront while signed out (preferably from `/en`).
3. DevTools → inspect `<shopify-account>` → `sign-in-url` must include  
   `return_to=` with a relative path to the registration page (optionally locale-prefixed, e.g. `%2Fen%2Fpages%2Fcustomer-registration`).
4. Complete **Shopify OTP** → final URL must be `/pages/customer-registration` or `/en/pages/customer-registration` — **not** `/en` alone.
5. Repeat with **Sign in with Shop** if available.
6. While signed in: Orders / Profile still open account pages; Native Checkout Validation unchanged.
7. Theme Editor: no auto bounce / no forced `sign-in-url` while `Shopify.designMode` is true.
8. Optional: with both guest + account-icon redirects still off, OTP again — destination must still work (independent of those toggles).

## Fallback

Approvefy registration Login tab / “Continue to Sign In” still uses the same official `/customer_authentication/login?return_to=…` (or Classic `/account/login?return_to=…`) handoff.
