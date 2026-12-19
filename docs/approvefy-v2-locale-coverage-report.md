# Approvefy V2 — Locale Coverage Report (Phase 13G)

> **Date:** 2026-12-06  
> **Branch:** `feature/approvefy-v2`  
> **Verifier:** `npm run check:i18n` → `node scripts/verify-i18n-coverage.mjs`  
> **Claim:** Automated key completeness + interpolation parity only. **Not** native-speaker review.

## Officially supported languages

| Code | Name | Admin chrome | Storefront catalog |
|---|---|---|---|
| `en` | English | Source / default | Source / default |
| `fr` | French | Complete (verify PASS) | Complete (117 keys) |
| `de` | German | Complete (verify PASS) | Complete |
| `es` | Spanish | Complete (verify PASS) | Complete |
| `it` | Italian | Complete (verify PASS) | Complete |
| `nl` | Dutch | Complete (verify PASS) | Complete |
| `pl` | Polish | Complete (verify PASS) | Complete |
| `pt` | Portuguese | Complete (verify PASS) | Complete |

Unsupported Shopify locales (e.g. `ja-JP`, `zh-CN`) map to `en` via `mapShopLocaleToAppLanguage`.

**RTL:** Not officially supported. No RTL layout claim.

## Before → after (Form Builder chrome)

| Locale | Before (missing newer chrome keys vs EN) | After |
|---|---:|---:|
| fr/de/es/it/nl/pl/pt | 79 keys fell through EN merge (version history, health, test mode, device preview, etc.) | 0 missing; placeholders aligned |

## Admin pack verification (2026-12-06)

`npm run check:i18n` → **I18N VERIFY PASS**

Checked getters include Form Builder, Settings chrome/approval/checkout/nav, analytics, customers, email customizer, templates, home, pricing, SMTP, form config IO.

Identical cognates intentionally allowed for brand/technical tokens (`B2B`, `SMTP`, `DeepL`, short product labels) when natural across languages.

## Storefront catalog

| Locale | Keys | Missing vs EN | Extra vs EN |
|---|---:|---:|---:|
| EN | 117 | — | — |
| FR–PT | 117 | 0 | 0 |

Added Phase 13G keys: `continue_to_sign_in`, `login_classic_description`, `login_otp_description`.

## Isolation contract

| Surface | Authority |
|---|---|
| Admin UI | `resolveAdminUiLanguage` (query `locale` → merchant `adminUiLanguage` → Accept-Language → `en`) |
| Storefront | Markets / `request.locale` / snapshot packs / `defaultLanguage` via `translation-resolver` |
| Independence | Changing storefront `defaultLanguage` does not feed admin resolver; admin locale query does not rewrite merchant field labels |

## Remaining translation review

- Professional native-speaker QA for long legal/help copy.
- Theme Liquid recovery string still English when snapshot missing (exceptional path).
- Some date-format example patterns intentionally keep ISO-like tokens.
