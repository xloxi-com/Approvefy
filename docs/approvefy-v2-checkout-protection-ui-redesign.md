# Checkout Protection UI redesign — verification report

**Date:** 2026-12-05  
**Store:** `test-kqnmlfaz.myshopify.com` (isolated local preview)  
**Restrictions:** No push, deploy, release, production data, or schema changes

## Summary

Checkout Protection is now five Polaris section cards. Checkout experience moved here from Store. Customer login / account version / post-login destination moved to Store. Duplicates removed. Native validation, experience derivation, and emergency disable are preserved.

## Before → After

| Before | After |
| --- | --- |
| Mixed status + login + mode in overlapping cards | **1. Protection status** — badge, plan, verified native status, refresh, emergency disable |
| Mode + messages in one block | **2. Protection rules** — mode-relevant fields only |
| Checkout experience on Store tab | **3. Checkout experience** on Checkout Protection |
| Messages always expanded | **4. Native checkout messages** — collapsible |
| Capabilities mixed into status | **5. Advanced settings** — collapsible |
| Customer login on Checkout Protection | Moved to **Store → Customer login** |
| Turn off without confirm | **Emergency disable** confirmation modal |

## Store tab (after)

1. Customer login (account version badge + post-login path)  
2. Customer account (icon redirect + auth tabs)  
3. Registration page  

## Changed files

- `app/components/CheckoutProtectionSection.tsx` — rewritten  
- `app/components/StoreSettingsPanel.tsx` — slimmed; login/post-login added  
- `app/components/CheckoutExperienceFields.tsx` *(new)*  
- `app/components/SettingsCollapsibleSection.tsx` *(new)*  
- `app/routes/app.settings.tsx` — wiring; sync persists experience fields; `postLoginRedirectPath` on CAS  
- `app/lib/settings-ui-i18n.ts` — login/post-login strings  
- `tests/security/phase08-store-settings-layout.test.mjs`  
- `tests/security/phase08-checkout-experience-policy.test.mjs`  
- `docs/approvefy-v2-checkout-protection-ui-redesign.md` *(this report)*

## Security / compatibility preserved

- Native Cart & Checkout Validation authoritative  
- Experience mode still derives storefront intercept flags  
- Legacy storefront-only banner when native is off  
- Never silently disables protection  
- Registration destination validation unchanged for popup/redirect  
- Official Shopify auth unchanged  
- Theme Editor guard behavior unchanged  

## Tests

| Check | Result |
| --- | --- |
| `npm run typecheck` | Pass |
| `npm test` | **213/213 PASS** |

## Owner checklist

1. Settings → Checkout Protection: five sections; expand Messages + Advanced  
2. Change experience → Save (protection Save) → confirm storefront/metafield  
3. Emergency disable → confirm dialog → protection off, experience kept  
4. Settings → Store: login / account / registration only (no experience duplicate)  
5. Post-login path Save via main Save bar  

## Limitations

- Protection rules + experience share the Checkout Protection **Save** button (native sync + CAS). Other Store fields still use the App Bridge Save bar.  
- Screenshots: hard-refresh Settings after HMR.
