# Approvefy V2 — Storefront + Appearance E2E Verification Report

> **Date:** 2026-12-06  
> **Branch:** `feature/approvefy-v2`  
> **Store:** `test-kqnmlfaz.myshopify.com` (isolated preview only)  
> **No production deploy / push / merge**

## Verdict

Appearance verification progressed on the isolated store. **Discard** was confirmed in authenticated Admin. **Custom ↔ Theme Inherit** storefront CSS flips, non-overwrite fingerprints, mobile storefront layout, baseline restore, builds, and suite all verified. **Admin Save bar click**, **Reload-after-Save via UI**, **Reset dialog click-through**, and **Admin Mobile preview toggle** were **not** completed in the authenticated Chrome session (desktop control aborted / App Bridge Save clicks did not register). Persistence of appearance values was verified via staging DB write → storefront/config path and labeled honestly below—not as Admin Save UI PASS.

## Environment

| Item | Value |
|---|---|
| Branch | `feature/approvefy-v2` |
| Isolated preview | `node scripts/staging/run-shopify-dev-isolated.cjs --store=test-kqnmlfaz.myshopify.com` |
| Form | `Shopify B2B Company` (`formId=cmx9cp2rt0000uxqc0vifgco0`) |
| Staging DB | `127.0.0.1:55433/approvefy_v2_staging` |
| Baseline restore | Custom / Soft / `700px` / `12px` radius / `32px` padding |
| Suite | **345/345 PASS, 0 skipped** |

## Checklist (requested manual items)

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Save modified appearance settings | **Not PASS (UI)** | Authenticated Admin had dirty Card radius `13`; App Bridge **Save** clicks via desktop automation repeatedly missed (no form POST in server logs). Discard targeting worked. |
| 2 | Reload and confirm saved settings persist | **Partial** | Staging DB `set-radius-13` → after appSettings cache TTL, storefront CSS showed `--approvefy-card-radius: 13px`. **Not** verified via Admin Save → browser reload of Form Builder. |
| 3 | Discard restores saved values | **PASS** | Prior authenticated session: unsaved edits restored Soft / `700` after Discard. |
| 4 | Reset confirmation / cancel / successful reset | **Not PASS (UI)** | Control + `window.confirm` copy covered by regression test only; confirm/cancel/success **not** clicked in Admin. |
| 5 | Custom → Theme Inherit save + storefront CSS | **PASS (storefront path)** | DB `set-inherit` → storefront `--approvefy-card-bg: var(--color-background…)` and `--approvefy-primary-button-bg: var(--color-button…)`. **Not** via Admin mode select + Save. |
| 6 | Switch back to Custom + expected settings | **PASS (storefront path)** | DB `set-custom-restore` → `#ffffff` card bg, `12px` radius, `700px` max-width, Soft shadow; `inheritBg: false`. |
| 7 | Mobile live preview vs mobile storefront | **Partial** | Storefront at `390×844` CDP mobile: form card + fields render; screenshot `docs/verification-screenshots/03-storefront-mobile-390-custom.png`. **Admin** Mobile preview toggle **not** exercised. |
| 8 | No overwrite Form / Language / Approval / Checkout | **PASS** | SHA-256 fingerprints unchanged across radius/inherit/custom writes: `formConfig`, `languageOptions`, `formTranslations`, `customerApprovalSettings` (`approvalMode: manual`), `b2bAccessSettings` (`checkoutProtectionMode: legacy_tag`, revision `8`). |
| 9 | Console errors + CSS conflicts | **Partial + bug fixed** | Storefront `pageErrors: null`. Admin DevTools showed ~19 errors / ~13 warnings (Shopify/Sidekick chrome; not fully triaged). Confirmed conflict: appearance template `extraCss` hardcoded `#custom-registration-container { border-radius: NNpx }`, fighting Card radius tokens — **fixed**. |
| 10 | Restore original development-store appearance | **PASS** | `set-custom-restore` → Custom Soft `700/12/32`; fingerprints match pre-test non-appearance baseline. |

## Verified earlier (still valid)

| Check | Result |
|---|---|
| Open Form Builder → Appearance | **PASS** |
| Custom appearance mode + controls + Desktop live preview | **PASS** |
| Storefront EN/FR headings prefer Form Builder API over theme `data-heading` | **PASS** (prior fix) |
| Admin UI language independent of storefront locale | **PASS** |

## Bug found and fixed (this pass)

### Appearance template `extraCss` overrode Card radius

**Symptom:** Generated token `--approvefy-card-radius` matched Admin (e.g. `12px` / `13px`), but template CSS also set hardcoded `border-radius: 20px` (etc.) on `#custom-registration-container`.

**Fix:** `app/lib/appearance-templates.ts` — container `border-radius` now `var(--approvefy-card-radius)`; each template theme sets the intended `cardRadius` preset value.

**Regression tests:** phase12 — templates must not hardcode container radius; card radius tokens; Reset confirm wiring; `persistShopAppearance` update payload excludes language/checkout/translations; legacy rows stay custom.

## Automated

| Check | Result |
|---|---|
| `npm run typecheck` | **PASS** |
| `npm run build:storefront` | **PASS** |
| `npm run build` | **PASS** |
| Isolated `node --test tests/**/*.test.mjs` | **345/345 PASS** |
| `tests/security/phase12-storefront-appearance.test.mjs` | **13/13 PASS** |

## Safety

- Branch only: `feature/approvefy-v2`
- Isolated staging / test store only
- No production Shopify / Supabase / env changes
- No git push / merge / deploy
