# Store Settings UI redesign — verification report

**Date:** 2026-12-05  
**Store:** `test-kqnmlfaz.myshopify.com` (isolated local preview)  
**Scope:** Admin Settings → Store — Polaris App Home section cards  
**Restrictions honored:** No push, deploy, release, production data, or schema changes

## Summary

Refactored the single Store Setting card into **four independent Polaris `s-section` cards**, added a working **Preview popup** via `s-modal`, kept the existing programmatic App Bridge save bar, and preserved all checkout / registration / validation behavior.

## Before → After

| Before | After |
| --- | --- |
| One large `s-section` with headings + dividers | Four cards: Guest checkout, Checkout approval popup, Customer account, Registration page |
| Popup fields unmounted when disabled | Fields stay mounted; `disabled` when popup off (values preserved) |
| No admin preview | `Preview popup` opens supported `s-modal` |
| Registration URL buried under account section | Dedicated Registration page card with publish badge, warning banner, View button |
| Button labels stacked only | Responsive `s-query-container` + `s-grid` (side-by-side ≥480px) |

## Changed files

- `app/components/StoreSettingsPanel.tsx` *(new)*
- `app/routes/app.settings.tsx` — wires panel; reuses registration destination inspect for guest redirect URL (cached `findRegistrationPage`)
- `app/lib/settings-ui-i18n.ts` — section/preview/status strings; `Partial<>` locale overlays
- `tests/security/phase08-store-settings-layout.test.mjs` *(new)*
- `docs/approvefy-v2-store-settings-ui-redesign.md` *(this report)*

## Behavior preserved

- Native Cart & Checkout Validation unchanged
- Guest checkout / Buy it now intercept settings keys unchanged
- Registration page publish / heal logic unchanged (still never unpublishes on account-icon off)
- Login / post-login redirects unchanged
- Programmatic `ui-save-bar` (`SETTINGS_SAVE_BAR_ID`) — not combined with `data-save-bar`
- Save / Discard / toast / duplicate-submit guards unchanged
- Sidebar navigation unchanged

## Tests

| Check | Result |
| --- | --- |
| `npm run typecheck` | Pass |
| `npm test` | **207/207 PASS** (includes 7 new Store Settings layout tests) |
| Polaris skill validator | Environment blocked (`preact/jsx-runtime` missing in skill package); components cross-checked against App Home docs (`s-section` heading/supplemental, `s-modal` commandFor, save bar API) |

## Visual verification

Verified on the running isolated preview (`admin.shopify.com/store/test-kqnmlfaz/apps/approvefy/app/settings`):

- Settings sidebar still present (Store / Checkout Protection / Language / Approval / Email)
- **Guest checkout** and **Checkout approval popup** render as separate cards
- Register / Sign in labels side-by-side on desktop width
- **Customer account** and **Registration page** cards present; Registration shows green **Published** badge and **View registration page**
- Preview uses supported `s-modal` (`commandFor` + imperative `showOverlay`, same pattern as Checkout Protection)

**Owner checklist**

1. Toggle **Enable approval popup** off → fields disable, values remain; Save bar appears; Discard restores
2. Click **Preview popup** → modal shows live title/message/buttons
3. Resize below ~480px → Register / Sign in labels stack
4. Confirm save/discard still updates unrelated sections only through the shared settings form

## Limitations

- Preview modal is Admin-only; storefront popup still comes from the Theme App Extension
- Publish badge reflects the guest checkout registration destination inspect (cached `findRegistrationPage`; no extra GraphQL when warm)
- Polaris skill CLI validator could not run fully in this environment (`preact/jsx-runtime` missing); props cross-checked against App Home docs instead
