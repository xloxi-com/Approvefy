# Checkout experience simplification — verification report

**Date:** 2026-12-05  
**Store:** `test-kqnmlfaz.myshopify.com` (isolated local preview only)  
**Restrictions:** No push, deploy, release, production data, or schema migration

## Summary

Replaced the legacy Store Settings redirect checkboxes with a single **Checkout experience** control. Native Checkout Protection remains the policy source of truth for *who* is restricted; experience mode controls *how* the storefront responds. Legacy CAS intercept keys are still persisted (derived) for Theme App Extension / metafield compatibility.

## Before → After

| Before | After |
| --- | --- |
| Separate “Redirect guests…” + “Redirect without approved tag…” checkboxes | Removed from UI |
| Separate “Enable approval popup” checkbox | Replaced by experience mode |
| Independent redirect toggles vs native protection | Derived from protection mode + experience |
| — | **Show approval popup** (recommended) / **Redirect to registration** / **Shopify native message only** |

## Policy derivation

| Experience | Protection | Guests | Unapproved | Popup |
| --- | --- | --- | --- | --- |
| `native_only` | any | off | off | off |
| `popup` / `redirect` | `off` | on | on | popup only if `popup` (legacy storefront-only) |
| `popup` / `redirect` | `legacy_tag` | = require sign-in | on | popup only if `popup` |
| `popup` / `redirect` | `strict_b2b` | on | on | popup only if `popup` |

Popup copy fields stay mounted in CAS when switching modes (only hidden in UI).

## Backward compatibility

- Missing `checkoutExperienceMode` is **inferred** from legacy redirect + popup flags (never weaker than historical defaults).
- Native off + popup/redirect → **Storefront-only protection** warning banner; intercept stays on.
- Native configured but not remotely verified → info banner; never claim active without `remoteEnabled`.
- Saving/disabling Checkout Protection re-derives CAS + syncs checkout guard metafield.

## Changed files

- `app/lib/checkout-experience-policy.ts` *(new)*
- `app/components/StoreSettingsPanel.tsx`
- `app/lib/settings-ui-i18n.ts`
- `app/lib/customer-approval-settings.server.ts`
- `app/routes/app.settings.tsx`
- `tests/security/phase08-checkout-experience-policy.test.mjs` *(new)*
- `tests/security/phase08-store-settings-layout.test.mjs`
- `docs/approvefy-v2-checkout-experience-simplification.md` *(this report)*

## Tests

| Check | Result |
| --- | --- |
| `npm run typecheck` | Pass |
| `npm test` | **213/213 PASS** |

## Security preserved

- Native Cart & Checkout Validation authoritative
- No checkout bypass / Shadow DOM / wallet changes
- Theme Editor still gated in storefront guard
- Registration destination validated for popup/redirect modes
- Official Shopify auth for Sign in unchanged

## Owner checklist

1. Settings → Store: three cards (Checkout experience, Customer account, Registration page)
2. Select each experience mode → Save / Discard
3. Popup mode: edit labels → Preview → switch to Redirect → return to Popup (values kept)
4. Checkout Protection Tag mode on/off → Store banners and derived intercept
5. Guest / pending / approved storefront paths + accelerated checkout still blocked by native when experience is native_only

## Limitations

- Store tab React state may briefly lag until Settings revalidation after saving Checkout Protection in the sibling section (server metafield sync is immediate).
- Before/after screenshots: refresh Settings → Store after preview HMR.
